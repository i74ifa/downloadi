/**
 * `yt-dlp --dump-json` probe (plan §4.2). Probes are cancellable and deduplicated:
 * navigating away mid-probe kills the child process instead of leaking it.
 */
import { spawn } from 'node:child_process'
import type {
  HttpContext,
  ProbeFailureReason,
  ProbeResponse,
  ProbeSuccess,
  Settings,
} from '../../shared/types'
import log from '../log'
import { buildQualityOptions, isPlayableFormat, normalizeFormat, type RawFormat } from './formats'
import { childEnv, jsRuntimeArgs, resolveBinary, resolveJsRuntime } from './binaries'

const PROBE_TIMEOUT_MS = 45_000

interface InFlight {
  kill: () => void
}

const inFlight = new Map<string, InFlight>()

/** Maps yt-dlp stderr onto the actionable states the UI distinguishes. */
export function classifyError(stderr: string): { reason: ProbeFailureReason; message: string } {
  const text = stderr.toLowerCase()

  if (/sign in to confirm your age|age.?restricted|confirm your age/.test(text)) {
    return {
      reason: 'age-gated',
      message: 'This video is age-restricted. Enable "Use cookies from browser" in Settings and sign in there first.',
    }
  }
  if (/private video|login required|sign in|requires authentication|members-only|account associated/.test(text)) {
    return {
      reason: 'login-required',
      message: 'This video requires you to be signed in. Enable "Use cookies from browser" in Settings.',
    }
  }
  if (/not available in your country|geo.?restricted|geo.?blocked|blocked it in your country/.test(text)) {
    return { reason: 'geo-restricted', message: 'This video is not available in your region.' }
  }
  if (/drm|protected by|widevine/.test(text)) {
    return { reason: 'drm', message: 'This video is DRM-protected and cannot be downloaded.' }
  }
  if (/unsupported url|no video formats found|unable to extract|is not a valid url/.test(text)) {
    return { reason: 'unsupported', message: 'No downloadable video was found on this page.' }
  }
  if (/video unavailable|has been removed|no longer available|this video is unavailable|404/.test(text)) {
    return { reason: 'unavailable', message: 'This video is no longer available.' }
  }
  if (/unable to download|network|timed out|connection|getaddrinfo|resolve host/.test(text)) {
    return { reason: 'network', message: 'Network error while reading this page.' }
  }

  const firstError = stderr
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.startsWith('ERROR:'))
  return {
    reason: 'unknown',
    message: firstError?.replace(/^ERROR:\s*/, '') || 'Could not read video information from this page.',
  }
}

/**
 * Sniffed URLs are naked CDN links. Without the page's Referer/Origin/cookies
 * most CDNs answer 403, so the request context travels with the probe.
 */
export function httpContextArgs(ctx: HttpContext | undefined): string[] {
  if (!ctx) return []
  const args: string[] = []
  if (ctx.referer) args.push('--referer', ctx.referer)
  if (ctx.userAgent) args.push('--user-agent', ctx.userAgent)
  for (const [name, value] of Object.entries(ctx.headers ?? {})) {
    args.push('--add-header', `${name}:${value}`)
  }
  if (ctx.cookieFile) args.push('--cookies', ctx.cookieFile)
  return args
}

function probeArgs(url: string, settings: Settings, ctx?: HttpContext): string[] {
  const args = [
    '--dump-single-json',
    '--no-warnings',
    '--skip-download',
    '--no-playlist',
    '--ignore-config',
    '--no-check-certificates',
    // Without this yt-dlp aborts the whole dump when its default format selector
    // cannot resolve, even though we only want the format list.
    '--ignore-no-formats-error',
    '--socket-timeout', '15',
    '--retries', '2',
    // YouTube's `n` challenge needs a JS runtime, else only storyboards come back.
    ...jsRuntimeArgs(),
  ]
  // A jar exported from the mini-browser wins over the external-profile setting:
  // it reflects the session the user actually logged into, in this app.
  if (ctx?.cookieFile) args.push(...httpContextArgs(ctx))
  else {
    args.push(...httpContextArgs(ctx))
    if (settings.cookiesFromBrowser) args.push('--cookies-from-browser', settings.cookiesFromBrowser)
  }
  if (settings.proxy) args.push('--proxy', settings.proxy)
  args.push(url)
  return args
}

export function cancelProbe(requestId: string): void {
  const running = inFlight.get(requestId)
  if (running) {
    running.kill()
    inFlight.delete(requestId)
  }
}

export function cancelAllProbes(): void {
  for (const id of [...inFlight.keys()]) cancelProbe(id)
}

export async function probe(
  url: string,
  requestId: string,
  settings: Settings,
  /** Present when probing a URL captured by the sniffer rather than a page. */
  ctx?: HttpContext,
): Promise<ProbeResponse> {
  const { path: bin } = resolveBinary('yt-dlp')
  if (!bin) {
    return {
      ok: false,
      url,
      reason: 'binary-missing',
      message: 'yt-dlp is not installed. Run `bun run binaries` to fetch it.',
    }
  }

  // A newer probe for the same request id supersedes the old one.
  cancelProbe(requestId)

  return new Promise<ProbeResponse>((resolve) => {
    const child = spawn(bin, probeArgs(url, settings, ctx), { env: childEnv() })
    let stdout = ''
    let stderr = ''
    let settled = false
    let canceled = false

    const finish = (response: ProbeResponse) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      inFlight.delete(requestId)
      resolve(response)
    }

    const timer = setTimeout(() => {
      canceled = true
      child.kill('SIGKILL')
      finish({ ok: false, url, reason: 'timeout', message: 'Timed out reading this page.' })
    }, PROBE_TIMEOUT_MS)

    inFlight.set(requestId, {
      kill: () => {
        canceled = true
        child.kill('SIGKILL')
        finish({ ok: false, url, reason: 'canceled', message: 'Probe canceled.' })
      },
    })

    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })

    child.on('error', (err) => {
      finish({ ok: false, url, reason: 'unknown', message: err.message })
    })

    child.on('close', (code) => {
      if (canceled) return
      if (code !== 0 || !stdout.trim()) {
        const { reason, message } = classifyError(stderr)
        log.info(`[probe] ${url} → ${reason}`)
        finish({ ok: false, url, reason, message })
        return
      }
      try {
        finish(parseProbeJson(url, stdout, settings))
      } catch (err) {
        log.warn('[probe] parse failed:', err)
        finish({
          ok: false,
          url,
          reason: 'unknown',
          message: 'yt-dlp returned data this app could not read.',
        })
      }
    })
  })
}

interface RawInfo {
  id?: string
  title?: string
  thumbnail?: string | null
  duration?: number | null
  uploader?: string | null
  channel?: string | null
  extractor_key?: string
  extractor?: string
  is_live?: boolean
  formats?: RawFormat[]
  entries?: RawInfo[]
  webpage_url?: string
}

export function parseProbeJson(url: string, stdout: string, settings: Settings): ProbeResponse {
  const raw = JSON.parse(stdout) as RawInfo

  // `--no-playlist` usually collapses to a single entry, but some extractors still
  // return a playlist envelope; take the first playable entry.
  const info: RawInfo = raw.formats?.length ? raw : raw.entries?.find((e) => e.formats?.length) ?? raw

  if (!info.formats?.length) {
    return {
      ok: false,
      url,
      reason: 'unsupported',
      message: 'No downloadable video was found on this page.',
    }
  }

  const playable = info.formats.filter(isPlayableFormat)

  // Everything was a storyboard: on YouTube this is the signature of a failed
  // `n` challenge rather than a genuinely undownloadable page.
  if (playable.length === 0 && info.formats.length > 0) {
    return {
      ok: false,
      url,
      reason: resolveJsRuntime() ? 'unsupported' : 'binary-missing',
      message: resolveJsRuntime()
        ? 'Only preview images are available for this video.'
        : 'This site needs a JavaScript runtime (Deno, Node or Bun) installed for yt-dlp to read its video streams.',
    }
  }

  const formats = playable.map(normalizeFormat).filter((f) => f.formatId)
  const qualities = buildQualityOptions(formats, { container: settings.container })

  if (qualities.length === 0) {
    return { ok: false, url, reason: 'unsupported', message: 'No usable formats on this page.' }
  }

  const result: ProbeSuccess = {
    ok: true,
    url: info.webpage_url ?? url,
    videoId: info.id ?? null,
    title: info.title?.trim() || 'Untitled',
    thumbnail: info.thumbnail ?? null,
    duration: info.duration ?? null,
    uploader: info.uploader ?? info.channel ?? null,
    extractor: info.extractor_key ?? info.extractor ?? 'generic',
    isLive: Boolean(info.is_live),
    formats,
    qualities,
  }
  return result
}

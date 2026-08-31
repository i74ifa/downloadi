/**
 * Turns one sniffed URL into the same `ProbeSuccess` the rest of the app already
 * knows how to render, so `QualityMenu`, the queue and the downloads popover all
 * work unchanged — they read `qualities[]` and treat `selector` as opaque.
 *
 * Two paths, because yt-dlp's generic extractor is only useful for one of them:
 *
 * - **HLS/DASH manifests** carry a real variant ladder with heights and codecs,
 *   so the normal probe produces proper quality rows.
 * - **A direct `.mp4`** comes back from the generic extractor as a single format
 *   with no `vcodec`/`acodec` keys. `normalizeFormat` maps those to null, so
 *   `hasVideo`/`hasAudio` are both false, `buildQualityOptions` emits nothing and
 *   the probe reports `unsupported`. For those the row is synthesized instead.
 */
import type {
  HttpContext,
  ProbeResponse,
  ProbeSuccess,
  QualityOption,
  Settings,
  SniffedMedia,
} from '../../shared/types'
import { discardCookieJar, writeCookieJar } from '../browser/cookieJar'
import log from '../log'
import { probe } from './probe'

/** Rebuilds the request context the page used, so the CDN answers us too. */
export async function contextFor(media: SniffedMedia, cookieFile?: string | null): Promise<HttpContext> {
  const headers: Record<string, string> = {}
  if (media.origin) headers.Origin = media.origin
  return {
    referer: media.referer ?? media.pageUrl ?? undefined,
    userAgent: media.userAgent ?? undefined,
    headers: Object.keys(headers).length ? headers : undefined,
    cookieFile: cookieFile ?? undefined,
  }
}

function fileNameOf(url: string): string | null {
  try {
    const last = new URL(url).pathname.split('/').pop() ?? ''
    return decodeURIComponent(last) || null
  } catch {
    return null
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

function extOf(url: string, fallback: string): string {
  const name = fileNameOf(url) ?? ''
  const dot = name.lastIndexOf('.')
  return dot === -1 ? fallback : name.slice(dot + 1).toLowerCase()
}

function humanSize(bytes: number | null): string | null {
  if (bytes === null) return null
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/**
 * The fallback for a direct media file: one row, described from what the
 * network told us rather than from an extractor that has nothing to say.
 */
function synthesize(media: SniffedMedia): ProbeSuccess {
  const audio = media.kind === 'audio'
  const ext = extOf(media.url, audio ? 'mp3' : 'mp4')
  const detail = [media.contentType, humanSize(media.contentLength)].filter(Boolean).join(' · ')

  const option: QualityOption = {
    id: 'sniffed-original',
    label: 'Original',
    detail: detail || null,
    height: null,
    fps: null,
    kind: audio ? 'audio' : 'video',
    // The generic extractor exposes the file as a single format, so `best` is
    // unambiguous here.
    selector: 'best',
    ext,
    filesize: media.contentLength,
    approximate: false,
  }

  return {
    ok: true,
    url: media.url,
    videoId: null,
    title: media.pageTitle || fileNameOf(media.url) || media.url,
    thumbnail: null,
    duration: null,
    uploader: hostOf(media.pageUrl) ?? hostOf(media.url),
    extractor: 'sniffed',
    isLive: false,
    formats: [],
    qualities: [option],
  }
}

/**
 * Probes a sniffed URL. Always tries yt-dlp first — even a direct file often
 * yields a real title and duration — and falls back to the synthesized row only
 * when that produces nothing usable.
 */
export async function probeSniffed(
  media: SniffedMedia,
  requestId: string,
  settings: Settings,
): Promise<ProbeResponse> {
  // Written fresh per probe and discarded straight after: only the jar attached
  // to a running download needs to outlive the call that created it.
  const cookieFile = await writeCookieJar([media.pageUrl, media.url])
  try {
    const ctx = await contextFor(media, cookieFile)
    const result = await probe(media.url, requestId, settings, ctx)

    if (result.ok && result.qualities.length > 0) {
      // Keep the page's title when the generic extractor only knew the filename.
      return media.pageTitle && result.extractor.toLowerCase() === 'generic'
        ? { ...result, title: media.pageTitle }
        : result
    }
    if (!result.ok && result.reason === 'canceled') return result

    if (media.kind === 'progressive' || media.kind === 'audio') {
      log.info(`[sniffed] falling back to a synthesized row for ${media.url.slice(0, 100)}`)
      return synthesize(media)
    }
    return result
  } finally {
    await discardCookieJar(cookieFile)
  }
}

/**
 * Cheap pre-check (plan §4.2 step 1): decide whether a URL is even worth spawning
 * a yt-dlp probe for. The real list comes from `yt-dlp --list-extractors`, which we
 * snapshot to userData and refresh in the background rather than shipping stale.
 */
import { execFile } from 'node:child_process'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import log from '../log'
import { childEnv, resolveBinary } from './binaries'

const execFileAsync = promisify(execFile)

/** Hosts that never carry extractable media — skipped before anything else. */
const NEVER_MEDIA = new Set([
  'google.com',
  'www.google.com',
  'duckduckgo.com',
  'bing.com',
  'github.com',
  'stackoverflow.com',
  'mail.google.com',
  'localhost',
])

/**
 * Domains worth probing even when the extractor snapshot is unavailable. yt-dlp
 * has a generic extractor that can find media almost anywhere, so this is a
 * fast path, never a whitelist.
 */
const ALWAYS_PROBE = [
  'youtube.com', 'youtu.be', 'vimeo.com', 'dailymotion.com', 'twitter.com', 'x.com',
  'tiktok.com', 'instagram.com', 'facebook.com', 'reddit.com', 'twitch.tv',
  'soundcloud.com', 'bandcamp.com', 'bilibili.com', 'nicovideo.jp', 'rumble.com',
  'odysee.com', 'streamable.com', 'vk.com', 'ok.ru', 'archive.org', 'ted.com',
]

let extractorHosts: Set<string> | null = null

function cacheFile(): string {
  return path.join(app.getPath('userData'), 'extractors.json')
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

function registrableSuffixes(host: string): string[] {
  const parts = host.split('.')
  const out: string[] = [host]
  for (let i = 1; i < parts.length - 1; i += 1) out.push(parts.slice(i).join('.'))
  return out
}

/**
 * `--list-extractors` prints extractor *names* (e.g. "YoutubeTab"), not domains,
 * so names are only a coarse hint. We lowercase them and match against the host's
 * labels, which catches the overwhelming majority of real sites.
 */
async function loadSnapshot(): Promise<Set<string> | null> {
  try {
    const text = await fsp.readFile(cacheFile(), 'utf8')
    const parsed = JSON.parse(text) as { names?: string[] }
    if (!parsed.names?.length) return null
    return new Set(parsed.names)
  } catch {
    return null
  }
}

async function refreshSnapshot(): Promise<void> {
  const { path: bin } = resolveBinary('yt-dlp')
  if (!bin) return
  try {
    const { stdout } = await execFileAsync(bin, ['--list-extractors'], {
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
      env: childEnv(),
    })
    const names = stdout
      .split('\n')
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean)
    if (names.length === 0) return
    extractorHosts = new Set(names)
    await fsp.writeFile(cacheFile(), JSON.stringify({ names, fetchedAt: Date.now() }), 'utf8')
    log.info(`[extractors] snapshot refreshed: ${names.length} extractors`)
  } catch (err) {
    log.warn('[extractors] refresh failed:', err)
  }
}

/** Called once at startup; never blocks the UI. */
export async function initExtractorList(): Promise<void> {
  extractorHosts = await loadSnapshot()
  if (!extractorHosts) await refreshSnapshot()
  else void refreshSnapshot()
}

export function isProbablyMediaPage(url: string): boolean {
  const host = hostOf(url)
  if (!host) return false
  if (!/^https?:$/.test(new URL(url).protocol)) return false

  const suffixes = registrableSuffixes(host)
  if (suffixes.some((s) => NEVER_MEDIA.has(s))) return false
  if (suffixes.some((s) => ALWAYS_PROBE.includes(s))) return true

  if (extractorHosts) {
    // Compare the host's own labels against extractor names ("vimeo" ⊂ "vimeo.com").
    const labels = host.split('.').filter((l) => l !== 'www' && l.length > 2)
    for (const label of labels) {
      if (extractorHosts.has(label)) return true
      for (const name of extractorHosts) {
        if (name.startsWith(label) || label.startsWith(name)) return true
      }
    }
  }

  // Unknown host: yt-dlp's generic extractor may still find something, and a URL
  // that looks like a media page is worth the spawn.
  return /\.(mp4|m3u8|webm|mp3|m4a)(\?|$)/i.test(url) || /\/(watch|video|embed|v|player|episode|clip)\b/i.test(url)
}

/**
 * Decides whether one observed HTTP response is downloadable media.
 *
 * Pure and electron-free on purpose, like `ytdlp/formats.ts` and
 * `ytdlp/aria2Progress.ts` — this is the piece most worth unit-testing, since
 * its whole value is the *rejection* rules. A sniffer that reports every
 * `video/*` response reports thousands of HLS segments and is useless.
 */
import type { MediaKind } from '../../shared/types'

export interface MediaCandidate {
  url: string
  contentType: string | null
  contentLength: number | null
}

/**
 * Progressive files below this are ad bumpers, sprite/preview loops and
 * autoplay stingers, not the video the user came for.
 */
export const MIN_PROGRESSIVE_BYTES = 300_000

const HLS_TYPES = ['application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mpegurl']
const DASH_TYPES = ['application/dash+xml']

const VIDEO_EXT = new Set(['mp4', 'webm', 'mkv', 'mov', 'm4v', 'ogv'])
const AUDIO_EXT = new Set(['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'wav'])
/** Fragment containers. Never the thing to download — the manifest is. */
const SEGMENT_EXT = new Set(['ts', 'm4s', 'cmfv', 'cmfa', 'aac2', 'vtt'])

/** `video/mp2t` is the MPEG-TS segment type, never a standalone download. */
const SEGMENT_TYPES = ['video/mp2t', 'video/iso.segment', 'application/vnd.apple.mpegts']

export function normalizeContentType(raw: string | null): string | null {
  if (!raw) return null
  return raw.split(';')[0]?.trim().toLowerCase() || null
}

/** Extension of the URL path, ignoring the query — CDNs append tokens freely. */
export function extensionOf(url: string): string | null {
  try {
    const { pathname } = new URL(url)
    const last = pathname.split('/').pop() ?? ''
    const dot = last.lastIndexOf('.')
    if (dot === -1 || dot === last.length - 1) return null
    return last.slice(dot + 1).toLowerCase()
  } catch {
    return null
  }
}

/**
 * Fragmented-MP4 segments carry `.mp4`/`.m4s` and can be several MB, so size
 * alone will not exclude them. They are, however, almost always named by
 * sequence — `seg-12.mp4`, `chunk_0042.m4s`, `video_1080p_00007.mp4`.
 */
export function looksLikeSegment(url: string): boolean {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    return false
  }
  const last = (pathname.split('/').pop() ?? '').toLowerCase()
  if (/(^|[-_./])(seg|segment|chunk|frag|fragment|media|part)[-_]?\d{1,6}\b/.test(last)) return true
  // A bare run of digits as the whole filename, e.g. `/hls/720/00013.mp4`.
  if (/^\d{2,8}\.[a-z0-9]+$/.test(last)) return true
  // Byte-range / init segments.
  if (/\binit\b/.test(last) && /\.(mp4|m4s)$/.test(last)) return true
  return false
}

/**
 * Returns the kind of media this response is, or null when it should be ignored.
 * `contentType` is the authority; the URL extension is the fallback for CDNs
 * that serve `application/octet-stream`.
 */
export function classifyMedia({ url, contentType, contentLength }: MediaCandidate): MediaKind | null {
  // blob: and data: cannot be re-fetched by an external process, so capturing
  // them would only produce download rows that always fail.
  if (!/^https?:/i.test(url)) return null

  const type = normalizeContentType(contentType)
  const ext = extensionOf(url)

  // Manifests first: an HLS master is the thing we want even though its own
  // segments will look like media a moment later.
  if ((type && HLS_TYPES.includes(type)) || ext === 'm3u8') return 'hls'
  if ((type && DASH_TYPES.includes(type)) || ext === 'mpd') return 'dash'

  if (type && SEGMENT_TYPES.includes(type)) return null
  if (ext && SEGMENT_EXT.has(ext)) return null
  if (looksLikeSegment(url)) return null

  const isVideo = (type?.startsWith('video/') ?? false) || (ext !== null && VIDEO_EXT.has(ext))
  const isAudio = (type?.startsWith('audio/') ?? false) || (ext !== null && AUDIO_EXT.has(ext))
  if (!isVideo && !isAudio) return null

  // An unknown length is not a reason to reject — chunked streaming responses
  // legitimately omit it — but a known small one is.
  if (contentLength !== null && contentLength < MIN_PROGRESSIVE_BYTES) return null

  return isVideo ? 'progressive' : 'audio'
}

/**
 * Ranks candidates so the picker leads with the most useful one: manifests
 * first (they expand into a whole quality ladder), then the largest file.
 */
export function mediaRank(kind: MediaKind, contentLength: number | null): number {
  const base = kind === 'hls' ? 4000 : kind === 'dash' ? 3000 : kind === 'progressive' ? 2000 : 1000
  return base + Math.min(999, Math.round((contentLength ?? 0) / 1_000_000))
}

/**
 * Turns yt-dlp's raw `formats[]` array into the small, friendly list the picker
 * shows, and builds the `-f` selector each row expands to (plan §4.3).
 *
 * Pure functions only — no electron, no child processes — so this stays unit-testable.
 */
import type { QualityOption, VideoFormat } from '../../shared/types'

/** Shape of one entry in yt-dlp's `--dump-json` `formats[]`. Fields are best-effort. */
export interface RawFormat {
  format_id?: string
  ext?: string
  height?: number | null
  width?: number | null
  fps?: number | null
  vcodec?: string | null
  acodec?: string | null
  filesize?: number | null
  filesize_approx?: number | null
  tbr?: number | null
  abr?: number | null
  format_note?: string | null
  protocol?: string | null
}

const NONE = (codec: string | null | undefined): boolean =>
  !codec || codec === 'none' || codec === 'null'

/**
 * yt-dlp lists storyboards (mhtml sprite sheets) alongside real media. They carry
 * a `height`, so without this filter they surface in the picker as bogus low-res
 * rows — YouTube returns them at 180/90/45/27px.
 */
export function isPlayableFormat(raw: RawFormat): boolean {
  if (raw.ext === 'mhtml' || raw.protocol === 'mhtml') return false
  if (raw.vcodec === 'images') return false
  if (String(raw.format_id ?? '').startsWith('sb')) return false
  return true
}

/** Standard ladder rungs; a source height snaps down to the nearest rung. */
const HEIGHT_BUCKETS = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144]

const BUCKET_SUFFIX: Record<number, string> = {
  4320: '8K',
  2160: '4K',
  1440: '2K',
}

export function normalizeFormat(raw: RawFormat): VideoFormat {
  const hasVideo = !NONE(raw.vcodec)
  const hasAudio = !NONE(raw.acodec)
  return {
    formatId: String(raw.format_id ?? ''),
    ext: raw.ext ?? 'mp4',
    height: raw.height ?? null,
    width: raw.width ?? null,
    fps: raw.fps ?? null,
    vcodec: NONE(raw.vcodec) ? null : (raw.vcodec as string),
    acodec: NONE(raw.acodec) ? null : (raw.acodec as string),
    filesize: raw.filesize ?? raw.filesize_approx ?? null,
    tbr: raw.tbr ?? null,
    note: raw.format_note ?? null,
    hasVideo,
    hasAudio,
  }
}

function bucketFor(height: number): number | null {
  for (const bucket of HEIGHT_BUCKETS) {
    if (height >= bucket) return bucket
  }
  return null
}

function labelFor(bucket: number, fps: number | null): string {
  const suffix = BUCKET_SUFFIX[bucket]
  const base = fps && fps >= 50 ? `${bucket}p${Math.round(fps)}` : `${bucket}p`
  return suffix ? `${base} (${suffix})` : base
}

/**
 * Picks the stream that represents a bucket in the UI. Container preference comes
 * first so the codec/ext shown in the row matches what the selector will actually
 * pull — otherwise a row reads "VP9 · WEBM" while downloading H.264/MP4.
 */
function betterVideo(a: VideoFormat, b: VideoFormat, container: 'mp4' | 'mkv'): VideoFormat {
  if (container === 'mp4') {
    const aMp4 = a.ext === 'mp4'
    const bMp4 = b.ext === 'mp4'
    if (aMp4 !== bMp4) return aMp4 ? a : b
  }
  if ((a.height ?? 0) !== (b.height ?? 0)) return (a.height ?? 0) > (b.height ?? 0) ? a : b
  if ((a.fps ?? 0) !== (b.fps ?? 0)) return (a.fps ?? 0) > (b.fps ?? 0) ? a : b
  return (a.tbr ?? 0) >= (b.tbr ?? 0) ? a : b
}

function bestAudio(formats: VideoFormat[]): VideoFormat | null {
  const audioOnly = formats.filter((f) => f.hasAudio && !f.hasVideo)
  if (audioOnly.length === 0) return null
  return audioOnly.reduce((best, f) => ((f.tbr ?? 0) > (best.tbr ?? 0) ? f : best))
}

function codecLabel(vcodec: string | null): string | null {
  if (!vcodec) return null
  if (vcodec.startsWith('av01')) return 'AV1'
  if (vcodec.startsWith('vp9') || vcodec.startsWith('vp09')) return 'VP9'
  if (vcodec.startsWith('avc') || vcodec.startsWith('h264')) return 'H.264'
  if (vcodec.startsWith('hev') || vcodec.startsWith('hvc')) return 'HEVC'
  return vcodec.split('.')[0].toUpperCase()
}

export interface BuildOptions {
  /** Muxed output container, used to bias the selector toward compatible streams. */
  container?: 'mp4' | 'mkv'
}

/**
 * Builds the picker rows. Always emits a "Best available" row first, then one row
 * per resolution bucket the source actually offers, then an audio-only row.
 */
export function buildQualityOptions(
  formats: VideoFormat[],
  options: BuildOptions = {},
): QualityOption[] {
  const container = options.container ?? 'mp4'
  const audio = bestAudio(formats)
  const rows: QualityOption[] = []

  const anyVideo = formats.some((f) => f.hasVideo)

  if (anyVideo) {
    rows.push({
      id: 'best',
      label: 'Best available',
      detail: 'Highest resolution yt-dlp can find',
      height: null,
      fps: null,
      kind: 'video',
      selector: 'bestvideo*+bestaudio/best',
      ext: container,
      filesize: null,
      approximate: true,
    })
  }

  // Collapse every video stream into its resolution bucket, keeping the best per bucket.
  const byBucket = new Map<number, VideoFormat>()
  for (const format of formats) {
    if (!format.hasVideo || !format.height) continue
    const bucket = bucketFor(format.height)
    if (bucket === null) continue
    const current = byBucket.get(bucket)
    byBucket.set(bucket, current ? betterVideo(current, format, container) : format)
  }

  for (const bucket of HEIGHT_BUCKETS) {
    const format = byBucket.get(bucket)
    if (!format) continue

    // A progressive stream already carries audio, so no merge size to add.
    const needsMerge = !format.hasAudio
    const videoSize = format.filesize
    const audioSize = needsMerge ? audio?.filesize ?? null : 0
    const total = videoSize === null ? null : videoSize + (audioSize ?? 0)

    const detailParts = [codecLabel(format.vcodec), format.ext.toUpperCase()].filter(Boolean)

    rows.push({
      id: String(bucket),
      label: labelFor(bucket, format.fps),
      detail: detailParts.join(' · ') || null,
      height: bucket,
      fps: format.fps,
      kind: 'video',
      // Bound on the format's *real* height, not the display bucket. A source
      // whose resolution sits between rungs — 320x184 snaps to a "144p" label —
      // would otherwise get `height<=144`, which excludes the very stream the
      // row stands for, fall through to the trailing `/best` and download the
      // highest quality available. Non-standard heights are common in HLS.
      selector: videoSelector(format.height ?? bucket, container),
      ext: container,
      filesize: total,
      approximate: videoSize === null || (needsMerge && audioSize === null),
    })
  }

  if (audio) {
    rows.push({
      id: 'audio',
      label: 'Audio only',
      detail: audio.tbr ? `${Math.round(audio.tbr)} kbps · ${audio.ext.toUpperCase()}` : audio.ext.toUpperCase(),
      height: null,
      fps: null,
      kind: 'audio',
      selector: 'bestaudio/best',
      ext: audio.ext,
      filesize: audio.filesize,
      approximate: audio.filesize === null,
    })
  }

  return rows
}

/**
 * `bestvideo[height<=H]+bestaudio` with progressive and last-resort fallbacks, so
 * a site that only serves muxed streams still resolves.
 *
 * `height` must be the exact height of the stream the row represents, not the
 * bucket it is labelled with — see the call site in `buildQualityOptions`.
 */
export function videoSelector(height: number, container: 'mp4' | 'mkv' = 'mp4'): string {
  // mp4 output cannot hold every codec; bias toward mp4-compatible streams first
  // but never let that be the only branch.
  const preferred =
    container === 'mp4'
      ? `bestvideo[height<=${height}][ext=mp4]+bestaudio[ext=m4a]/`
      : ''
  return (
    `${preferred}bestvideo[height<=${height}]+bestaudio/` +
    `best[height<=${height}]/best`
  )
}

/** Maps the persisted `defaultQuality` preset onto a row from a live probe. */
export function resolvePreset(
  options: QualityOption[],
  preset: string,
): QualityOption | null {
  if (options.length === 0) return null
  const exact = options.find((o) => o.id === preset)
  if (exact) return exact
  if (preset === 'audio') return options.find((o) => o.kind === 'audio') ?? null

  // Requested resolution is unavailable — step down to the best one that fits.
  const wanted = Number(preset)
  if (Number.isFinite(wanted)) {
    const fitting = options
      .filter((o) => o.kind === 'video' && o.height !== null && o.height <= wanted)
      .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
    if (fitting[0]) return fitting[0]
  }
  return options.find((o) => o.id === 'best') ?? options[0]
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

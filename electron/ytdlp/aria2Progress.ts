/**
 * Parser for aria2c's console output — pure, no electron, so it stays unit-testable.
 *
 * Needed because yt-dlp does NOT forward an external downloader's progress through
 * `--progress-template`: on the aria2c path it emits a single `status: "finished"`
 * dict per stream and nothing in between, while aria2c's own `--summary-interval`
 * text goes straight to stdout. (Verified against yt-dlp 2026.07.04 / aria2 1.37.0
 * — this is the risk flagged in plan §10.) Parsing that text is what keeps the
 * progress bar alive when aria2c is doing the fetching.
 */
import type { ProgressSnapshot } from './download'

/** Shape: `[#GID 12MiB/29MiB(41%) CN:16 DL:0.9MiB ETA:18s]`, ETA absent when stalled. */
const ARIA2_PROGRESS =
  /^\[#[0-9a-f]+ ([\d.]+[KMGT]?i?B)\/([\d.]+[KMGT]?i?B)\((\d+)%\) CN:\d+ DL:([\d.]+[KMGT]?i?B)(?: ETA:(\S+?))?\]$/

export function parseAria2Line(line: string): ProgressSnapshot | null {
  const match = ARIA2_PROGRESS.exec(line.trim())
  if (!match) return null
  const [, done, total, percent, speed, eta] = match
  const totalBytes = parseAria2Size(total)
  return {
    percent: Math.max(0, Math.min(100, Number(percent))),
    speedBps: parseAria2Size(speed),
    etaSec: eta ? parseAria2Eta(eta) : null,
    downloadedBytes: parseAria2Size(done),
    totalBytes: totalBytes && totalBytes > 0 ? totalBytes : null,
  }
}

/** aria2 prints binary units: `1.3MiB`, `733KiB`, `0B`. */
export function parseAria2Size(text: string): number | null {
  const match = /^([\d.]+)([KMGT]?)i?B$/.exec(text)
  if (!match) return null
  const value = Number(match[1])
  if (!Number.isFinite(value)) return null
  const scale = { '': 0, K: 1, M: 2, G: 3, T: 4 }[match[2]] ?? 0
  return Math.round(value * 1024 ** scale)
}

/** `18s`, `1m30s`, `1h2m3s`, `2d1h`. */
export function parseAria2Eta(text: string): number | null {
  const match = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text)
  if (!match || match.slice(1).every((v) => v === undefined)) return null
  const [, d, h, m, sec] = match
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(sec ?? 0)
}

/** aria2c's periodic summary block — pure noise once we parse the compact lines. */
export function isAria2Noise(line: string): boolean {
  const trimmed = line.trim()
  return (
    trimmed.startsWith('*** Download Progress Summary') ||
    /^=+$/.test(trimmed) ||
    /^-+$/.test(trimmed) ||
    trimmed.startsWith('FILE: ') ||
    trimmed === ''
  )
}

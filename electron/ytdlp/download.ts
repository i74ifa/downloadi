/**
 * One yt-dlp download process (plan §4.4, Option A). yt-dlp performs extraction,
 * merging and post-processing; aria2c fetches the bytes when it is available.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import path from 'node:path'
import type { Settings, StartDownloadRequest } from '../../shared/types'
import log from '../log'
import { childEnv, jsRuntimeArgs, resolveBinary } from './binaries'
import { isAria2Noise, parseAria2Line } from './aria2Progress'
import { extensionOf } from '../browser/mediaMatch'
import { httpContextArgs } from './probe'

export interface ProgressSnapshot {
  percent: number
  speedBps: number | null
  etaSec: number | null
  downloadedBytes: number | null
  totalBytes: number | null
  /**
   * Where this stream is being written. Carried on the snapshot because it is the
   * ONLY place yt-dlp reveals it mid-download: `--print` implies `--quiet`, so the
   * usual `[download] Destination:` line is never emitted, and `FINALPATH` only
   * arrives on success. Cancel cleanup depends on this.
   */
  filename?: string | null
  tmpfilename?: string | null
}

export interface DownloadCallbacks {
  onProgress(p: ProgressSnapshot): void
  /** Fired when yt-dlp moves from fetching bytes to muxing/post-processing. */
  onProcessing(): void
  onFilePath(filePath: string): void
  /** Any path this download is writing to, including `.part` temporaries. */
  onPartialPath(filePath: string): void
  onLog(line: string): void
  onDone(result: { code: number | null; canceled: boolean; stderr: string }): void
}

/** The JSON dict yt-dlp emits via `--progress-template "download:%(progress)j"`. */
interface ProgressDict {
  status?: string
  filename?: string | null
  tmpfilename?: string | null
  downloaded_bytes?: number | null
  total_bytes?: number | null
  total_bytes_estimate?: number | null
  speed?: number | null
  eta?: number | null
  fragment_index?: number | null
  fragment_count?: number | null
}

/**
 * In `--progress-template [TYPES:]TEMPLATE` the leading `download:` is consumed by
 * yt-dlp as the *type selector*, so it never reaches stdout. The literal marker we
 * actually match on has to live inside the template body — hence
 * `download:PROGRESS:%(progress)j`, which emits `PROGRESS:{...}`.
 * (Plan §4.4 describes stripping a `download:` prefix; that is incorrect.)
 */
const PROGRESS_TEMPLATE = 'download:PROGRESS:%(progress)j'
const PROGRESS_PREFIX = 'PROGRESS:'
const FINAL_PATH_PREFIX = 'FINALPATH:'

/** A manifest URL: aria2c cannot follow one, so it must go to yt-dlp's native path. */
function isFragmentedUrl(url: string): boolean {
  const ext = extensionOf(url)
  return ext === 'm3u8' || ext === 'mpd'
}

export function buildDownloadArgs(
  req: StartDownloadRequest,
  settings: Settings,
  destination: string,
): { args: string[]; engine: 'aria2c' | 'native' } {
  const aria2 = resolveBinary('aria2c')
  // A sniffed manifest never reaches aria2c, so say so rather than reporting an
  // engine that will not run — `handleStdoutLine` branches on this.
  const fragmented = isFragmentedUrl(req.url)
  const useAria2 = settings.useAria2 && Boolean(aria2.path) && req.kind === 'video' && !fragmented
  const engine: 'aria2c' | 'native' = useAria2 ? 'aria2c' : 'native'

  const args: string[] = [
    '-f', req.selector,
    '--no-playlist',
    '--ignore-config',
    '--no-warnings',
    '--newline',
    // Machine-readable progress: one JSON dict per line (plan §4.4).
    '--progress-template', PROGRESS_TEMPLATE,
    // `--print` implies BOTH --simulate and --quiet. --no-simulate restores the
    // download; --progress restores the progress lines that --quiet suppresses.
    // Without --progress, stdout carries the final path and nothing else.
    '--print', `after_move:${FINAL_PATH_PREFIX}%(filepath)s`,
    '--no-simulate',
    '--progress',
    '--retries', '5',
    '--fragment-retries', '10',
    '-o', path.join(destination, '%(title).100s.%(ext)s'),
    ...jsRuntimeArgs(),
  ]

  if (req.kind === 'audio') {
    args.push('-x', '--audio-format', settings.audioFormat, '--audio-quality', '0')
  } else {
    args.push('--merge-output-format', settings.container)
  }

  if (settings.downloadSubtitles) {
    args.push('--write-subs', '--write-auto-subs', '--sub-langs', settings.subtitleLanguages, '--embed-subs')
  }
  if (settings.embedThumbnail) args.push('--embed-thumbnail')
  // A jar exported from the mini-browser reflects the session the user actually
  // logged into here, so it wins over the external-browser-profile setting.
  args.push(...httpContextArgs(req.http))
  if (!req.http?.cookieFile && settings.cookiesFromBrowser) {
    args.push('--cookies-from-browser', settings.cookiesFromBrowser)
  }
  if (settings.proxy) args.push('--proxy', settings.proxy)

  const ffmpeg = resolveBinary('ffmpeg')
  if (ffmpeg.path) args.push('--ffmpeg-location', ffmpeg.path)

  const connections = String(settings.connectionsPerDownload)

  // The IDM-style parallelism for fragmented streams. yt-dlp fetches this many
  // fragments at once; aria2c has no equivalent here because it cannot read a
  // manifest at all.
  args.push('--concurrent-fragments', connections)

  if (useAria2 && aria2.path) {
    args.push(
      // Scoped by protocol rather than applied globally. aria2c is excellent at
      // multi-connection fetching of one big file, but handing it an HLS stream
      // one fragment at a time spawns a process per fragment and is slower than
      // yt-dlp's own downloader.
      //
      // This is the exact shape `--downloader`'s own help documents. Only
      // `http, ftp, m3u8, dash, rtmp` are valid protocol keys — an unrecognised
      // one (`m3u8_native`, `rtsp`, …) makes yt-dlp read the whole string as a
      // downloader *name* and abort with "No such external downloader".
      '--downloader', aria2.path,
      '--downloader', 'dash,m3u8:native',
      // `--summary-interval=1` is mandatory: aria2c's default is 60s, which makes
      // the progress bar look frozen (plan §1, Option A gotcha).
      '--external-downloader-args',
      `aria2c:-x ${connections} -s ${connections} -k 1M --summary-interval=1 --console-log-level=warn`,
    )
  }

  args.push(req.url)
  return { args, engine }
}

export interface RunningDownload {
  child: ChildProcessWithoutNullStreams
  cancel(): void
}

export function startDownload(
  req: StartDownloadRequest,
  settings: Settings,
  destination: string,
  callbacks: DownloadCallbacks,
): { running: RunningDownload; engine: 'aria2c' | 'native' } {
  const { path: bin } = resolveBinary('yt-dlp')
  if (!bin) throw new Error('yt-dlp is not installed. Run `bun run binaries` to fetch it.')

  const { args, engine } = buildDownloadArgs(req, settings, destination)
  log.info(`[download] spawn (${engine}) ${req.title}`)

  const child = spawn(bin, args, { env: childEnv() })
  let stderr = ''
  let canceled = false
  let stdoutTail = ''
  let stderrTail = ''

  const handleStdoutLine = (line: string) => {
    if (line.startsWith(PROGRESS_PREFIX)) {
      const snapshot = parseProgressLine(line)
      if (snapshot) {
        if (snapshot.filename) callbacks.onPartialPath(snapshot.filename)
        if (snapshot.tmpfilename) callbacks.onPartialPath(snapshot.tmpfilename)
        callbacks.onProgress(snapshot)
      }
      return
    }

    // aria2c writes its own progress straight to stdout (see parseAria2Line).
    if (engine === 'aria2c') {
      const aria = parseAria2Line(line)
      if (aria) {
        callbacks.onProgress(aria)
        return
      }
      // The summary block's FILE: line is the only place the aria2c path reveals
      // which `.part` it is writing, so capture it before discarding the noise.
      const ariaFile = /^FILE: (.+)$/.exec(line.trim())
      if (ariaFile) {
        callbacks.onPartialPath(ariaFile[1].trim())
        return
      }
      if (isAria2Noise(line)) return
    }
    if (line.startsWith(FINAL_PATH_PREFIX)) {
      callbacks.onFilePath(line.slice(FINAL_PATH_PREFIX.length).trim())
      return
    }
    const destMatch = /^\[download\] Destination: (.+)$/.exec(line)
    if (destMatch) {
      callbacks.onFilePath(destMatch[1].trim())
      return
    }
    const mergeMatch = /^\[Merger\] Merging formats into "(.+)"$/.exec(line)
    if (mergeMatch) {
      callbacks.onProcessing()
      callbacks.onFilePath(mergeMatch[1].trim())
      return
    }
    const alreadyMatch = /^\[download\] (.+) has already been downloaded$/.exec(line)
    if (alreadyMatch) {
      callbacks.onFilePath(alreadyMatch[1].trim())
      return
    }
    if (/^\[(ExtractAudio|Merger|VideoConvertor|EmbedSubtitle|ThumbnailsConvertor|Metadata)\]/.test(line)) {
      callbacks.onProcessing()
    }
    if (line.trim()) callbacks.onLog(line)
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    stdoutTail += chunk
    const lines = stdoutTail.split(/\r?\n/)
    stdoutTail = lines.pop() ?? ''
    for (const line of lines) handleStdoutLine(line)
  })

  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk
    // Cap retained stderr so a pathological run cannot grow unbounded.
    if (stderr.length > 64_000) stderr = stderr.slice(-32_000)
    stderrTail += chunk
    const lines = stderrTail.split(/\r?\n/)
    stderrTail = lines.pop() ?? ''
    for (const line of lines) {
      if (line.trim()) callbacks.onLog(line)
    }
  })

  child.on('error', (err) => {
    stderr += `\n${err.message}`
  })

  child.on('close', (code) => {
    if (stdoutTail.trim()) handleStdoutLine(stdoutTail)
    callbacks.onDone({ code, canceled, stderr })
  })

  const running: RunningDownload = {
    child,
    cancel() {
      canceled = true
      // SIGTERM lets yt-dlp clean up .part files and stop aria2c; the timer is the
      // backstop for a child that ignores it.
      child.kill('SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      }, 4000)
    },
  }

  return { running, engine }
}

export function parseProgressLine(line: string): ProgressSnapshot | null {
  const payload = line.slice(PROGRESS_PREFIX.length).trim()
  if (!payload.startsWith('{')) return null
  let dict: ProgressDict
  try {
    dict = JSON.parse(payload) as ProgressDict
  } catch {
    return null
  }

  const downloaded = numberOrNull(dict.downloaded_bytes)
  const total = numberOrNull(dict.total_bytes) ?? numberOrNull(dict.total_bytes_estimate)

  let percent = 0
  if (total && downloaded !== null && total > 0) {
    percent = (downloaded / total) * 100
  } else if (dict.fragment_count && dict.fragment_index) {
    // Fragmented (HLS/DASH) downloads often report no byte total.
    percent = (dict.fragment_index / dict.fragment_count) * 100
  }
  if (dict.status === 'finished') percent = 100

  return {
    percent: Math.max(0, Math.min(100, percent)),
    speedBps: numberOrNull(dict.speed),
    etaSec: numberOrNull(dict.eta),
    downloadedBytes: downloaded,
    totalBytes: total,
    filename: dict.filename ?? null,
    tmpfilename: dict.tmpfilename ?? null,
  }
}

/** yt-dlp emits `NA` and `null` for unknown numeric fields. */
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === 'NA') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function describeFailure(stderr: string): string {
  const errorLine = stderr
    .split('\n')
    .map((l) => l.trim())
    .reverse()
    .find((l) => l.startsWith('ERROR:'))
  if (errorLine) return errorLine.replace(/^ERROR:\s*/, '')
  const lastLine = stderr.split('\n').map((l) => l.trim()).filter(Boolean).pop()
  return lastLine || 'Download failed.'
}

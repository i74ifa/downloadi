/**
 * Download queue and state machine (plan §4.4).
 *
 * `maxConcurrent` limits how many yt-dlp processes run at once; it is deliberately
 * separate from aria2c's per-download connection count.
 *
 * Note on `paused`: Option A (yt-dlp driving aria2c) has no true pause, so pausing
 * cancels the process and keeps the item resumable — yt-dlp's `.part` files let a
 * resumed run continue where it stopped rather than restarting.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Notification, shell } from 'electron'
import type {
  DownloadItem,
  DownloadStatus,
  Settings,
  StartDownloadRequest,
} from '../../shared/types'
import { IPC } from '../../shared/types'
import log from '../log'
import { sendToRenderer } from '../windows/mainWindow'
import { getSettings } from '../settings/store'
import { describeFailure, startDownload, type RunningDownload } from '../ytdlp/download'
import { updateBadge } from '../badge'
import { discardCookieJar } from '../browser/cookieJar'

const items = new Map<string, DownloadItem>()
const running = new Map<string, RunningDownload>()
const waiting: string[] = []

/**
 * Every output path yt-dlp reported for a download, so a cancel can clean up the
 * `.part`/`.ytdl` files it leaves behind. A merged download writes one per stream,
 * which is why this is a set rather than a single path on the item.
 */
const partialPaths = new Map<string, Set<string>>()

const ACTIVE: DownloadStatus[] = ['queued', 'downloading', 'processing']

function emitUpdate(item: DownloadItem): void {
  sendToRenderer(IPC.downloadUpdated, item)
}

export function listDownloads(): DownloadItem[] {
  return [...items.values()].sort((a, b) => b.createdAt - a.createdAt)
}

export function activeCount(): number {
  return [...items.values()].filter((i) => ACTIVE.includes(i.status)).length
}

function refreshBadge(): void {
  updateBadge(activeCount())
}

async function ensureDir(dir: string): Promise<void> {
  await fsp.mkdir(dir, { recursive: true })
}

export async function enqueue(req: StartDownloadRequest): Promise<string> {
  const settings = getSettings()
  const destination = req.destination || settings.downloadDir
  await ensureDir(destination)

  const id = randomUUID()
  const item: DownloadItem = {
    id,
    url: req.url,
    title: req.title || req.url,
    thumbnail: req.thumbnail ?? null,
    qualityLabel: req.qualityLabel,
    selector: req.selector,
    status: 'queued',
    percent: 0,
    speedBps: null,
    etaSec: null,
    downloadedBytes: null,
    totalBytes: null,
    filePath: null,
    destination,
    error: null,
    engine: 'native',
    kind: req.kind,
    source: req.source ?? 'extractor',
    http: req.http ?? null,
    createdAt: Date.now(),
    startedAt: null,
    completedAt: null,
  }
  items.set(id, item)
  sendToRenderer(IPC.downloadAdded, item)
  refreshBadge()

  waiting.push(id)
  pump()
  return id
}

/** Starts queued items until the concurrency limit is reached. */
function pump(): void {
  const { maxConcurrent } = getSettings()
  while (running.size < maxConcurrent && waiting.length > 0) {
    const id = waiting.shift()
    if (!id) break
    const item = items.get(id)
    if (!item || item.status !== 'queued') continue
    launch(item)
  }
}

function launch(item: DownloadItem): void {
  const settings = getSettings()
  const req: StartDownloadRequest = {
    url: item.url,
    selector: item.selector,
    qualityLabel: item.qualityLabel,
    // Read off the item rather than re-derived from the label: the old code
    // tested whether the English `qualityLabel` contained "audio", which is
    // wrong under the Arabic UI and broke on retry.
    kind: item.kind,
    title: item.title,
    thumbnail: item.thumbnail,
    destination: item.destination,
    source: item.source,
    http: item.http ?? undefined,
  }

  let result: ReturnType<typeof startDownload>
  try {
    result = startDownload(req, settings, item.destination, {
      onProgress(p) {
        const current = items.get(item.id)
        if (!current || current.status === 'canceled') return
        current.status = current.status === 'processing' ? 'processing' : 'downloading'
        current.percent = p.percent
        current.speedBps = p.speedBps
        current.etaSec = p.etaSec
        current.downloadedBytes = p.downloadedBytes
        current.totalBytes = p.totalBytes
        sendToRenderer(IPC.downloadProgress, {
          id: current.id,
          percent: current.percent,
          speedBps: current.speedBps,
          etaSec: current.etaSec,
          downloadedBytes: current.downloadedBytes,
          totalBytes: current.totalBytes,
          status: current.status,
        })
      },
      onProcessing() {
        const current = items.get(item.id)
        if (!current || current.status === 'canceled') return
        current.status = 'processing'
        current.speedBps = null
        current.etaSec = null
        emitUpdate(current)
      },
      onFilePath(filePath) {
        const current = items.get(item.id)
        if (!current) return
        // Only emitted on success (`--print after_move:`), so this is the merged
        // output — the path worth revealing in Finder.
        current.filePath = filePath
      },
      onPartialPath(filePath) {
        const seen = partialPaths.get(item.id) ?? new Set<string>()
        seen.add(filePath)
        partialPaths.set(item.id, seen)
      },
      onLog(line) {
        log.debug(`[yt-dlp:${item.id.slice(0, 8)}] ${line}`)
      },
      onDone({ code, canceled, stderr }) {
        running.delete(item.id)
        const current = items.get(item.id)
        if (current) finalize(current, code, canceled, stderr)
        pump()
        refreshBadge()
      },
    })
  } catch (err) {
    item.status = 'error'
    item.error = err instanceof Error ? err.message : String(err)
    emitUpdate(item)
    sendToRenderer(IPC.downloadError, { id: item.id, message: item.error })
    refreshBadge()
    return
  }

  item.status = 'downloading'
  item.engine = result.engine
  item.startedAt = Date.now()
  item.error = null
  running.set(item.id, result.running)
  emitUpdate(item)
  refreshBadge()
}

/** Drops the temporary cookie jar a sniffed download was given, once for good. */
async function releaseCookieJar(item: DownloadItem): Promise<void> {
  const file = item.http?.cookieFile
  if (!file) return
  item.http = { ...item.http, cookieFile: undefined }
  await discardCookieJar(file)
}

function finalize(item: DownloadItem, code: number | null, canceled: boolean, stderr: string): void {
  if (canceled) {
    // A pause request already moved the item to `paused`; don't stomp it.
    if (item.status !== 'paused') {
      item.status = 'canceled'
      item.speedBps = null
      item.etaSec = null
      // Paused downloads keep their .part files — that is what lets them resume.
      // A cancelled one would otherwise orphan them in the user's folder forever.
      void discardPartials(item.id)
      void releaseCookieJar(item)
    }
    emitUpdate(item)
    return
  }

  if (code === 0) {
    partialPaths.delete(item.id)
    void releaseCookieJar(item)
    item.status = 'completed'
    item.percent = 100
    item.speedBps = null
    item.etaSec = null
    item.completedAt = Date.now()
    emitUpdate(item)
    sendToRenderer(IPC.downloadCompleted, { id: item.id, filePath: item.filePath })
    notifyCompleted(item)
    log.info(`[queue] completed ${item.title}`)
    return
  }

  // The jar is deliberately kept on error: retry re-uses this same request
  // context, and a login-gated source would fail again without it. The startup
  // sweep bounds how long it can survive.
  item.status = 'error'
  item.error = describeFailure(stderr)
  item.speedBps = null
  item.etaSec = null
  emitUpdate(item)
  sendToRenderer(IPC.downloadError, { id: item.id, message: item.error })
  log.warn(`[queue] failed ${item.title}: ${item.error}`)
}

/**
 * Removes only the unambiguously-incomplete artefacts, never a finished file — a
 * cancel can race a just-completed merge.
 *
 * Four suffixes matter: yt-dlp writes `<file>.part` plus a `.ytdl` resume record,
 * and aria2c adds its own `.aria2` control file *alongside the .part* — so
 * `<file>.part.aria2` has to be swept too or a stale control file is left behind.
 */
/**
 * Anything yt-dlp or aria2c appends to the output name while a download is in
 * flight: `.part`, `.part-Frag7.part`, `.part.aria2`, `.ytdl`, `.aria2`.
 * Enumerating exact suffixes proved too brittle (fragmented downloads invent
 * `-FragN` names), so we match on the remainder after the base filename instead.
 */
const PARTIAL_REMAINDER = /^\.(part|ytdl|aria2)/

/** `video.mp4.part` → `video.mp4`; a path with no partial remainder is unchanged. */
function basePathOf(recorded: string): string {
  const dir = path.dirname(recorded)
  const name = path.basename(recorded)
  for (let i = 1; i < name.length; i += 1) {
    if (name[i] === '.' && PARTIAL_REMAINDER.test(name.slice(i))) {
      return path.join(dir, name.slice(0, i))
    }
  }
  return recorded
}

/**
 * Deletes every in-flight artefact belonging to the recorded outputs by scanning
 * their directory, rather than guessing suffixes. The base file itself is never
 * matched (its remainder is empty), so a download that completed in the moment
 * before a cancel landed keeps its result.
 */
async function discardPartials(id: string): Promise<void> {
  const paths = partialPaths.get(id)
  partialPaths.delete(id)
  if (!paths) return
  for (const candidate of await findPartials(paths)) {
    try {
      await fsp.rm(candidate, { force: true })
    } catch (err) {
      log.warn(`[queue] could not remove ${candidate}:`, err)
    }
  }
}

async function findPartials(paths: Set<string>): Promise<string[]> {
  const bases = new Set([...paths].map(basePathOf))
  const found = new Set<string>()
  const byDir = new Map<string, string[]>()
  for (const base of bases) {
    const dir = path.dirname(base)
    byDir.set(dir, [...(byDir.get(dir) ?? []), path.basename(base)])
  }
  for (const [dir, names] of byDir) {
    let entries: string[]
    try {
      entries = await fsp.readdir(dir)
    } catch {
      continue
    }
    for (const entry of entries) {
      for (const name of names) {
        if (entry.startsWith(name) && PARTIAL_REMAINDER.test(entry.slice(name.length))) {
          found.add(path.join(dir, entry))
        }
      }
    }
  }
  return [...found]
}

function notifyCompleted(item: DownloadItem): void {
  const settings: Settings = getSettings()
  if (!settings.notifications || !Notification.isSupported()) return
  const notification = new Notification({
    title: 'Download complete',
    body: item.title,
  })
  notification.on('click', () => {
    if (item.filePath) shell.showItemInFolder(item.filePath)
  })
  notification.show()
}

function removeFromWaiting(id: string): void {
  const index = waiting.indexOf(id)
  if (index !== -1) waiting.splice(index, 1)
}

export function cancel(id: string): boolean {
  const item = items.get(id)
  if (!item) return false
  removeFromWaiting(id)
  const proc = running.get(id)
  item.status = 'canceled'
  item.speedBps = null
  item.etaSec = null
  if (proc) {
    proc.cancel()
  } else {
    emitUpdate(item)
    refreshBadge()
  }
  return true
}

export function pause(id: string): boolean {
  const item = items.get(id)
  if (!item || !ACTIVE.includes(item.status)) return false
  removeFromWaiting(id)
  const proc = running.get(id)
  item.status = 'paused'
  item.speedBps = null
  item.etaSec = null
  if (proc) proc.cancel()
  else emitUpdate(item)
  refreshBadge()
  return true
}

export function resume(id: string): boolean {
  const item = items.get(id)
  if (!item || (item.status !== 'paused' && item.status !== 'error' && item.status !== 'canceled')) {
    return false
  }
  item.status = 'queued'
  item.error = null
  emitUpdate(item)
  waiting.push(id)
  refreshBadge()
  pump()
  return true
}

export function retry(id: string): boolean {
  const item = items.get(id)
  if (!item) return false
  item.percent = 0
  item.downloadedBytes = null
  return resume(id)
}

export function remove(id: string): boolean {
  const item = items.get(id)
  if (!item) return false
  if (ACTIVE.includes(item.status)) cancel(id)
  removeFromWaiting(id)
  items.delete(id)
  partialPaths.delete(id)
  void releaseCookieJar(item)
  refreshBadge()
  return true
}

export function clearFinished(): void {
  for (const [id, item] of [...items.entries()]) {
    if (ACTIVE.includes(item.status)) continue
    items.delete(id)
    void releaseCookieJar(item)
  }
  refreshBadge()
}

export async function reveal(id: string): Promise<boolean> {
  const item = items.get(id)
  if (!item?.filePath) return false
  try {
    await fsp.access(item.filePath)
    shell.showItemInFolder(item.filePath)
    return true
  } catch {
    // File moved or deleted since it completed — fall back to the folder.
    shell.openPath(item.destination)
    return false
  }
}

export async function openFile(id: string): Promise<boolean> {
  const item = items.get(id)
  if (!item?.filePath) return false
  const error = await shell.openPath(item.filePath)
  return error === ''
}

/**
 * Kills every child process on app quit.
 *
 * The sweep is synchronous on purpose: `before-quit` does not await promises, so
 * an async unlink never lands and the partial files survive forever. The queue is
 * not persisted across restarts, so anything still in flight is unresumable and
 * would otherwise sit in the user's folder as dead weight.
 */
export function shutdown(): void {
  for (const proc of running.values()) proc.cancel()
  for (const id of running.keys()) discardPartialsSync(id)
  running.clear()
  waiting.length = 0
}

function discardPartialsSync(id: string): void {
  const paths = partialPaths.get(id)
  partialPaths.delete(id)
  if (!paths) return
  const bases = new Set([...paths].map(basePathOf))
  for (const base of bases) {
    const dir = path.dirname(base)
    const name = path.basename(base)
    try {
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith(name) && PARTIAL_REMAINDER.test(entry.slice(name.length))) {
          fs.rmSync(path.join(dir, entry), { force: true })
        }
      }
    } catch {
      /* quitting; nothing useful to do */
    }
  }
}

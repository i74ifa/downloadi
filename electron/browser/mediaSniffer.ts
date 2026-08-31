/**
 * Watches the embedded browser's real network traffic and collects the media it
 * fetches (plan Phase 2). This is what lets the app download from sites yt-dlp
 * has no extractor for: the page itself tells us the URL, we just have to listen.
 *
 * It hooks `session.webRequest` in **main**, deliberately not a content script.
 * The embedded pages get no preload and no IPC surface (see `tabs.ts`), and this
 * keeps that true — nothing is injected into untrusted content.
 *
 * The filter is installed once on the browser partition, never on the default
 * session, which would also see the app's own traffic (in dev, the Vite server).
 */
import { session } from 'electron'
import { randomUUID } from 'node:crypto'
import type { SniffedMedia } from '../../shared/types'
import log from '../log'
import { classifyMedia, normalizeContentType } from './mediaMatch'
import * as tabs from './tabs'
import { BROWSER_PARTITION } from './tabs'

/** Coalesces bursts — a page loading a ladder of variants fires many at once. */
const FLUSH_DELAY_MS = 300

/** Request headers worth replaying; a naked CDN URL 403s without them. */
const KEEP_HEADERS = ['referer', 'user-agent', 'origin', 'cookie', 'authorization']

interface PendingHeaders {
  headers: Record<string, string>
}

/**
 * Request headers are only visible on the way out, but classification needs the
 * response, so they are parked here between the two callbacks. Bounded, because
 * a request that never completes would otherwise leak an entry.
 */
const pending = new Map<string, PendingHeaders>()
const MAX_PENDING = 500

const flushTimers = new Map<string, NodeJS.Timeout>()

function scheduleFlush(tabId: string): void {
  if (flushTimers.has(tabId)) return
  flushTimers.set(
    tabId,
    setTimeout(() => {
      flushTimers.delete(tabId)
      tabs.flushMedia(tabId)
    }, FLUSH_DELAY_MS),
  )
}

function headerValue(headers: Record<string, string | string[]>, name: string): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue
    return Array.isArray(value) ? (value[0] ?? null) : value
  }
  return null
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * Once a page has produced an HLS/DASH manifest, further progressive-looking
 * media from that same origin is that stream's own fragments. `mediaMatch`
 * catches the conventionally-named ones; this catches the rest, and needs the
 * per-tab context the pure classifier deliberately does not have.
 */
function isFragmentOfKnownStream(tabId: string, url: string, kind: string): boolean {
  if (kind !== 'progressive' && kind !== 'audio') return false
  const origin = originOf(url)
  if (!origin) return false
  return tabs
    .getMedia(tabId)
    .some((m) => (m.kind === 'hls' || m.kind === 'dash') && originOf(m.url) === origin)
}

export function installMediaSniffer(): void {
  const browserSession = session.fromPartition(BROWSER_PARTITION)
  const { webRequest } = browserSession

  webRequest.onBeforeSendHeaders((details, callback) => {
    const kept: Record<string, string> = {}
    for (const name of KEEP_HEADERS) {
      const value = headerValue(details.requestHeaders, name)
      if (value) kept[name] = value
    }
    if (pending.size >= MAX_PENDING) {
      // Oldest first — Map preserves insertion order.
      const oldest = pending.keys().next().value
      if (oldest !== undefined) pending.delete(oldest)
    }
    pending.set(String(details.id), { headers: kept })
    callback({ requestHeaders: details.requestHeaders })
  })

  webRequest.onHeadersReceived((details, callback) => {
    try {
      collect(details)
    } catch (err) {
      // Never let a sniffer bug break page loading.
      log.warn('[sniffer] collect failed:', err)
    }
    callback({ responseHeaders: details.responseHeaders })
  })

  const forget = (details: { id: number }) => pending.delete(String(details.id))
  webRequest.onCompleted(forget)
  webRequest.onErrorOccurred(forget)

  log.info('[sniffer] installed on', BROWSER_PARTITION)
}

function collect(details: Electron.OnHeadersReceivedListenerDetails): void {
  const responseHeaders = (details.responseHeaders ?? {}) as Record<string, string[]>
  const contentType = normalizeContentType(headerValue(responseHeaders, 'content-type'))
  const rawLength = headerValue(responseHeaders, 'content-length')
  const contentLength = rawLength && /^\d+$/.test(rawLength) ? Number(rawLength) : null

  const kind = classifyMedia({ url: details.url, contentType, contentLength })
  if (!kind) return

  const webContentsId = details.webContentsId
  if (webContentsId === undefined) return
  const tabId = tabs.tabIdForWebContents(webContentsId)
  if (!tabId) return

  if (isFragmentOfKnownStream(tabId, details.url, kind)) return

  const captured = pending.get(String(details.id))?.headers ?? {}
  const pageUrl = tabs.getTabUrl(tabId)

  const item: SniffedMedia = {
    id: randomUUID(),
    url: details.url,
    kind,
    contentType,
    contentLength,
    pageUrl,
    pageTitle: tabs.getTabTitle(tabId),
    // Fall back to the page URL: many players omit an explicit Referer, but the
    // CDN still expects one, and the page is what it would have been.
    referer: captured.referer ?? pageUrl ?? null,
    userAgent: captured['user-agent'] ?? null,
    origin: captured.origin ?? originOf(pageUrl) ?? null,
    createdAt: Date.now(),
  }

  if (!tabs.addMedia(tabId, item)) return
  log.info(`[sniffer] ${kind} ${contentLength ?? '?'}B ${details.url.slice(0, 110)}`)
  scheduleFlush(tabId)
}

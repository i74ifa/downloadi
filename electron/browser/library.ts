/**
 * Favorites and browsing history for the mini-browser.
 *
 * Both live in main for the same reason the queue does: they touch the disk, and
 * the renderer must not be able to reach the file. They share one `electron-store`
 * file (`library.json`) and one change-push path, but are otherwise independent.
 *
 * History is keyed by URL, not by visit: revisiting a page bumps `visitCount` and
 * `lastVisitedAt` on the existing row rather than stacking a duplicate. That keeps
 * the list readable without a "group by site" pass in the renderer, and it makes
 * "forget this page" a single removal.
 */
import Store from 'electron-store'
import type { Favorite, HistoryEntry } from '../../shared/types'
import { IPC } from '../../shared/types'
import log from '../log'
import { getSettings, onSettingsChanged } from '../settings/store'
import { sendToRenderer } from '../windows/mainWindow'

interface LibraryFile {
  favorites: Favorite[]
  history: HistoryEntry[]
}

const store = new Store<LibraryFile>({
  name: 'library',
  defaults: { favorites: [], history: [] },
  clearInvalidConfig: true,
})

/**
 * A ceiling on top of the age-based prune: retention set to "keep forever" must
 * not let the file grow without bound.
 */
const MAX_HISTORY = 3000
const MAX_FAVORITES = 200

const DAY_MS = 86_400_000

/* -------------------------------------------------------------------- shared */

function readFavorites(): Favorite[] {
  const list = store.get('favorites')
  return Array.isArray(list) ? list : []
}

function readHistory(): HistoryEntry[] {
  const list = store.get('history')
  return Array.isArray(list) ? list : []
}

/** Stable per-URL id, so a revisit and a removal both address the same row. */
function keyFor(url: string): string {
  let hash = 0
  for (let i = 0; i < url.length; i += 1) hash = (Math.imul(hash, 31) + url.charCodeAt(i)) | 0
  return `h${(hash >>> 0).toString(36)}${url.length.toString(36)}`
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Only real web pages are worth pinning or remembering. */
function isRecordable(url: string): boolean {
  return /^https?:\/\//i.test(url) && hostOf(url) !== ''
}

/**
 * Query strings are kept (a YouTube watch URL is nothing without `?v=`), but the
 * fragment is dropped so `#t=30` doesn't fork a second row for the same page.
 */
function canonical(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return url.trim()
  }
}

/* ----------------------------------------------------------------- favorites */

export function listFavorites(): Favorite[] {
  return readFavorites()
}

export function isFavorite(url: string): boolean {
  const target = canonical(url)
  return readFavorites().some((f) => f.url === target)
}

/**
 * Newest first, matching the way the homepage grid reads. Adding a URL that is
 * already pinned is a no-op so callers can treat this as a set.
 */
export function addFavorite(url: string, title?: string): Favorite[] {
  if (!isRecordable(url)) return readFavorites()
  const target = canonical(url)
  const current = readFavorites()
  if (current.some((f) => f.url === target)) return current

  const host = hostOf(target)
  const entry: Favorite = {
    id: keyFor(target),
    url: target,
    title: (title ?? '').trim() || host,
    host,
    createdAt: Date.now(),
  }
  const next = [entry, ...current].slice(0, MAX_FAVORITES)
  store.set('favorites', next)
  pushFavorites(next)
  return next
}

export function removeFavorite(id: string): Favorite[] {
  const next = readFavorites().filter((f) => f.id !== id)
  store.set('favorites', next)
  pushFavorites(next)
  return next
}

/* ------------------------------------------------------------------- history */

/** Newest visit first; `limit` guards against pushing thousands of rows. */
export function listHistory(limit = 200): HistoryEntry[] {
  return readHistory().slice(0, Math.max(0, limit))
}

export function recordVisit(url: string, title: string): void {
  const settings = getSettings()
  if (!settings.historyEnabled || !isRecordable(url)) return

  const target = canonical(url)
  const id = keyFor(target)
  const current = readHistory()
  const existing = current.find((e) => e.id === id)

  const entry: HistoryEntry = existing
    ? {
        ...existing,
        // A navigation often fires before the title lands, so an empty title here
        // must not blank out the one already recorded.
        title: title.trim() || existing.title,
        visitCount: existing.visitCount + 1,
        lastVisitedAt: Date.now(),
      }
    : {
        id,
        url: target,
        title: title.trim() || hostOf(target),
        host: hostOf(target),
        visitCount: 1,
        lastVisitedAt: Date.now(),
      }

  const next = [entry, ...current.filter((e) => e.id !== id)].slice(0, MAX_HISTORY)
  store.set('history', next)
  pushHistory(next)
}

/**
 * Titles arrive after the navigation that recorded the visit, so the row is
 * patched in place rather than counted as a second visit.
 */
export function updateVisitTitle(url: string, title: string): void {
  const trimmed = title.trim()
  if (!trimmed || !isRecordable(url)) return
  const id = keyFor(canonical(url))
  const current = readHistory()
  const index = current.findIndex((e) => e.id === id)
  if (index === -1 || current[index].title === trimmed) return

  const next = [...current]
  next[index] = { ...next[index], title: trimmed }
  store.set('history', next)
  pushHistory(next)
}

export function removeHistory(id: string): HistoryEntry[] {
  const next = readHistory().filter((e) => e.id !== id)
  store.set('history', next)
  pushHistory(next)
  return next
}

export function clearHistory(): HistoryEntry[] {
  store.set('history', [])
  pushHistory([])
  return []
}

/**
 * Age-based expiry — the "history forgets by itself" half of the feature. Runs at
 * startup and whenever the retention setting changes; a session long enough for
 * entries to age out mid-run gets them on the next launch, which is enough.
 */
export function pruneHistory(): number {
  const days = getSettings().historyRetentionDays
  if (!Number.isFinite(days) || days <= 0) return 0

  const cutoff = Date.now() - days * DAY_MS
  const current = readHistory()
  const next = current.filter((e) => e.lastVisitedAt >= cutoff)
  if (next.length === current.length) return 0

  store.set('history', next)
  pushHistory(next)
  log.info(`[library] pruned ${current.length - next.length} history entries older than ${days}d`)
  return current.length - next.length
}

/* ------------------------------------------------------------------- pushes */

function pushFavorites(list: Favorite[]): void {
  sendToRenderer(IPC.favoritesChanged, list)
}

function pushHistory(list: HistoryEntry[]): void {
  sendToRenderer(IPC.historyChanged, list.slice(0, 200))
}

/** Called once at startup, after settings are available. */
export function initLibrary(): void {
  pruneHistory()
  onSettingsChanged(() => pruneHistory())
}

export const libraryFilePath = store.path

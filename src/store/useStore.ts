/**
 * Renderer-side mirror of main-process state. The tabs, the queue and the probe
 * results all live in main; this store only reflects what IPC pushes, plus
 * purely visual state (which popover is open, the page snapshot behind it).
 */
import { create } from 'zustand'
import type {
  DownloadItem,
  Favorite,
  HistoryEntry,
  ProbeFailure,
  ProbeState,
  ProbeSuccess,
  Settings,
  TabSummary,
  TabsState,
} from '../../shared/types'

export type OverlayKind = 'none' | 'downloads' | 'formats' | 'settings'

/** Which surface fills the area below the toolbar. Derived from the active tab. */
export type ViewMode = 'home' | 'browser'

/**
 * Probe of a URL the user pasted on the homepage. Kept separate from the per-tab
 * probes so the two can never overwrite each other — pasting a link must not
 * disturb whatever the mini-browser has found.
 */
export interface PasteProbe {
  url: string
  status: 'idle' | 'probing' | 'found' | 'error'
  result: ProbeSuccess | null
  error: ProbeFailure | null
}

interface AppState {
  ready: boolean
  settings: Settings | null
  tabs: TabSummary[]
  activeTabId: string
  /** Per-tab probe state, keyed by tab id — a background tab probes too. */
  probes: Record<string, ProbeState>
  downloads: DownloadItem[]
  favorites: Favorite[]
  /** Newest visit first, capped by main — never the whole file. */
  history: HistoryEntry[]
  paste: PasteProbe
  overlay: OverlayKind
  /** Bitmap of the page, shown while the native view is detached. */
  snapshot: string | null
  isDark: boolean

  setSettings(settings: Settings): void
  patchSettings(patch: Partial<Settings>): Promise<void>
  setTabs(state: TabsState): void
  setProbe(tabId: string, probe: ProbeState): void
  upsertDownload(item: DownloadItem): void
  patchDownload(id: string, patch: Partial<DownloadItem>): void
  setDownloads(items: DownloadItem[]): void
  setFavorites(items: Favorite[]): void
  setHistory(items: HistoryEntry[]): void
  addFavorite(url: string, title?: string): Promise<void>
  removeFavorite(id: string): Promise<void>
  /** Pins the page if it isn't pinned, unpins it if it is. */
  toggleFavorite(url: string, title?: string): Promise<void>
  removeHistory(id: string): Promise<void>
  clearHistory(): Promise<void>
  openOverlay(kind: Exclude<OverlayKind, 'none'>): Promise<void>
  closeOverlay(): Promise<void>
  goHome(): Promise<void>
  openSite(url: string): Promise<void>
  newTab(): Promise<void>
  closeTab(tabId: string): Promise<void>
  activateTab(tabId: string): Promise<void>
  runPasteProbe(url: string): Promise<void>
  clearPaste(): void
  setDark(dark: boolean): void
  init(): Promise<void>
}

export const EMPTY_PROBE: ProbeState = {
  url: '',
  status: 'idle',
  result: null,
  error: null,
  media: [],
}

const EMPTY_PASTE: PasteProbe = { url: '', status: 'idle', result: null, error: null }

/**
 * Mirrors the canonicalisation main applies before storing a favorite — without
 * it a URL carrying a `#fragment` would never match its own pinned entry.
 */
function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return url.trim()
  }
}

/** Stable id so a second paste supersedes the first probe in the main process. */
const PASTE_REQUEST_ID = 'paste'

export const useStore = create<AppState>((set, get) => ({
  ready: false,
  settings: null,
  tabs: [],
  activeTabId: '',
  probes: {},
  downloads: [],
  favorites: [],
  history: [],
  paste: EMPTY_PASTE,
  overlay: 'none',
  snapshot: null,
  isDark: window.matchMedia('(prefers-color-scheme: dark)').matches,

  setSettings: (settings) => set({ settings }),

  patchSettings: async (patch) => {
    const next = await window.downloadi.settings.set(patch)
    set({ settings: next })
  },

  setTabs: ({ tabs, activeTabId }) =>
    set((state) => {
      // Drop probe state for tabs that no longer exist, so the map cannot grow
      // for the lifetime of the session.
      const live = new Set(tabs.map((t) => t.id))
      const probes: Record<string, ProbeState> = {}
      for (const [id, probe] of Object.entries(state.probes)) {
        if (live.has(id)) probes[id] = probe
      }
      return { tabs, activeTabId, probes }
    }),

  setProbe: (tabId, probe) => set((state) => ({ probes: { ...state.probes, [tabId]: probe } })),

  upsertDownload: (item) =>
    set((state) => {
      const index = state.downloads.findIndex((d) => d.id === item.id)
      if (index === -1) return { downloads: [item, ...state.downloads] }
      const downloads = [...state.downloads]
      downloads[index] = item
      return { downloads }
    }),

  patchDownload: (id, patch) =>
    set((state) => ({
      downloads: state.downloads.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    })),

  setDownloads: (downloads) => set({ downloads }),

  setFavorites: (favorites) => set({ favorites }),

  setHistory: (history) => set({ history }),

  addFavorite: async (url, title) => {
    set({ favorites: await window.downloadi.favorites.add(url, title) })
  },

  removeFavorite: async (id) => {
    set({ favorites: await window.downloadi.favorites.remove(id) })
  },

  toggleFavorite: async (url, title) => {
    const existing = get().favorites.find((f) => f.url === normalizeUrl(url))
    if (existing) await get().removeFavorite(existing.id)
    else await get().addFavorite(url, title)
  },

  removeHistory: async (id) => {
    set({ history: await window.downloadi.history.remove(id) })
  },

  clearHistory: async () => {
    set({ history: await window.downloadi.history.clear() })
  },

  /**
   * Opening a popover detaches the native browser view (it would otherwise paint
   * on top) and swaps in the snapshot main just captured.
   */
  openOverlay: async (kind) => {
    if (get().overlay === kind) return
    if (get().overlay === 'none') {
      const snapshot = await window.downloadi.browser.setVisible(false)
      set({ snapshot })
    }
    set({ overlay: kind })
  },

  closeOverlay: async () => {
    if (get().overlay === 'none') return
    set({ overlay: 'none' })
    await window.downloadi.browser.setVisible(true)
    set({ snapshot: null })
  },

  setDark: (isDark) => set({ isDark }),

  /**
   * Home is per-tab, Safari-style. Main flips the tab's `home` flag, detaches the
   * native view and clears that tab's probe, then pushes both back.
   */
  goHome: async () => {
    const { activeTabId } = get()
    if (!activeTabId) return
    set({ snapshot: null })
    await window.downloadi.tabs.goHome(activeTabId)
  },

  openSite: async (url) => {
    const { activeTabId } = get()
    if (!activeTabId) return
    set({ paste: EMPTY_PASTE })
    await window.downloadi.browser.navigate(activeTabId, url)
  },

  newTab: async () => {
    await window.downloadi.tabs.create()
  },

  closeTab: async (tabId) => {
    await window.downloadi.tabs.close(tabId)
  },

  activateTab: async (tabId) => {
    await window.downloadi.tabs.activate(tabId)
  },

  runPasteProbe: async (url) => {
    const trimmed = url.trim()
    if (!trimmed) return
    set({ paste: { url: trimmed, status: 'probing', result: null, error: null } })
    const response = await window.downloadi.probe.run(trimmed, PASTE_REQUEST_ID)
    // A newer paste already replaced this one; drop the stale answer.
    if (get().paste.url !== trimmed) return
    if (response.ok) {
      set({ paste: { url: trimmed, status: 'found', result: response, error: null } })
    } else if (response.reason !== 'canceled') {
      set({ paste: { url: trimmed, status: 'error', result: null, error: response } })
    }
  },

  clearPaste: () => set({ paste: EMPTY_PASTE }),

  init: async () => {
    const [settings, downloads, tabs, favorites, history] = await Promise.all([
      window.downloadi.settings.get(),
      window.downloadi.downloads.list(),
      window.downloadi.tabs.list(),
      window.downloadi.favorites.list(),
      window.downloadi.history.list(),
    ])
    set({
      settings,
      downloads,
      favorites,
      history,
      tabs: tabs.tabs,
      activeTabId: tabs.activeTabId,
      ready: true,
    })
  },
}))

/** Subscribes the store to every main-process push. Called once from App. */
export function bindIpc(): () => void {
  const api = window.downloadi
  const store = useStore.getState

  const unsubscribers = [
    api.on.tabsState((state) => store().setTabs(state)),
    api.on.probeState((e) => store().setProbe(e.tabId, e.probe)),
    api.on.settingsChanged((settings) => store().setSettings(settings)),
    api.on.favoritesChanged((favorites) => store().setFavorites(favorites)),
    api.on.historyChanged((history) => store().setHistory(history)),
    api.on.themeChanged((dark) => store().setDark(dark)),
    api.on.downloadAdded((item) => store().upsertDownload(item)),
    api.on.downloadUpdated((item) => store().upsertDownload(item)),
    api.on.downloadProgress((e) =>
      store().patchDownload(e.id, {
        percent: e.percent,
        speedBps: e.speedBps,
        etaSec: e.etaSec,
        downloadedBytes: e.downloadedBytes,
        totalBytes: e.totalBytes,
        status: e.status,
      }),
    ),
    api.on.downloadCompleted((e) =>
      store().patchDownload(e.id, { status: 'completed', percent: 100, filePath: e.filePath }),
    ),
    api.on.downloadError((e) => store().patchDownload(e.id, { status: 'error', error: e.message })),
  ]

  return () => unsubscribers.forEach((off) => off())
}

/* -------------------------------------------------------------- selectors */

export function selectActiveTab(state: AppState): TabSummary | null {
  return state.tabs.find((t) => t.id === state.activeTabId) ?? null
}

export function selectActiveProbe(state: AppState): ProbeState {
  return state.probes[state.activeTabId] ?? EMPTY_PROBE
}

/** The homepage is per-tab, so which surface shows follows the active tab. */
export function selectView(state: AppState): ViewMode {
  return selectActiveTab(state)?.home === false ? 'browser' : 'home'
}

/** The favorite matching the active tab's URL, or null — drives the star button. */
export function selectActiveFavorite(state: AppState): Favorite | null {
  const url = selectActiveTab(state)?.url
  if (!url) return null
  const normalized = normalizeUrl(url)
  return state.favorites.find((f) => f.url === normalized) ?? null
}

/** Queue-level activity, used for the toolbar and OS badges. */
export function selectActiveCount(state: AppState): number {
  return state.downloads.filter(
    (d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing',
  ).length
}

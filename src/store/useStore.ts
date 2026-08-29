/**
 * Renderer-side mirror of main-process state. The queue itself lives in main;
 * this store only reflects what IPC pushes, plus purely visual state (which
 * popover is open, the page snapshot behind it).
 */
import { create } from 'zustand'
import type {
  BrowserState,
  DownloadItem,
  ProbeFailure,
  ProbeState,
  ProbeSuccess,
  Settings,
} from '../../shared/types'

export type OverlayKind = 'none' | 'downloads' | 'formats' | 'settings'

/** Which surface fills the area below the toolbar. */
export type ViewMode = 'home' | 'browser'

/**
 * Probe of a URL the user pasted on the homepage. Kept separate from `probe`
 * (the automatic probe of the open page) so the two can never overwrite each
 * other — pasting a link must not disturb whatever the mini-browser has found.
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
  browser: BrowserState
  probe: ProbeState
  downloads: DownloadItem[]
  view: ViewMode
  paste: PasteProbe
  overlay: OverlayKind
  /** Bitmap of the page, shown while the native view is detached. */
  snapshot: string | null
  isDark: boolean

  setSettings(settings: Settings): void
  patchSettings(patch: Partial<Settings>): Promise<void>
  setBrowser(state: BrowserState): void
  setProbe(state: ProbeState): void
  upsertDownload(item: DownloadItem): void
  patchDownload(id: string, patch: Partial<DownloadItem>): void
  setDownloads(items: DownloadItem[]): void
  openOverlay(kind: Exclude<OverlayKind, 'none'>): Promise<void>
  closeOverlay(): Promise<void>
  goHome(): Promise<void>
  openSite(url: string): Promise<void>
  runPasteProbe(url: string): Promise<void>
  clearPaste(): void
  setDark(dark: boolean): void
  init(): Promise<void>
}

const EMPTY_BROWSER: BrowserState = {
  url: '',
  title: '',
  canGoBack: false,
  canGoForward: false,
  isLoading: false,
  favicon: null,
}

const EMPTY_PROBE: ProbeState = { url: '', status: 'idle', result: null, error: null }
const EMPTY_PASTE: PasteProbe = { url: '', status: 'idle', result: null, error: null }

/** Stable id so a second paste supersedes the first probe in the main process. */
const PASTE_REQUEST_ID = 'paste'

export const useStore = create<AppState>((set, get) => ({
  ready: false,
  settings: null,
  browser: EMPTY_BROWSER,
  probe: EMPTY_PROBE,
  downloads: [],
  view: 'home',
  paste: EMPTY_PASTE,
  overlay: 'none',
  snapshot: null,
  isDark: window.matchMedia('(prefers-color-scheme: dark)').matches,

  setSettings: (settings) => set({ settings }),

  patchSettings: async (patch) => {
    const next = await window.downloadi.settings.set(patch)
    set({ settings: next })
  },

  setBrowser: (browser) => set({ browser }),
  setProbe: (probe) => set({ probe }),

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

  /**
   * Opening a popover detaches the native browser view (it would otherwise paint
   * on top) and swaps in the snapshot main just captured.
   */
  openOverlay: async (kind) => {
    if (get().overlay === kind) return
    if (get().overlay === 'none') {
      const snapshot = (await window.downloadi.browser.setVisible(false)) as unknown as string | null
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
   * Returning home detaches the native view — it would otherwise paint over the
   * homepage — and clears the page probe so the toolbar's Download button does
   * not linger for a page that is no longer on screen.
   */
  goHome: async () => {
    if (get().view === 'home') return
    set({ view: 'home', probe: EMPTY_PROBE, snapshot: null })
    await window.downloadi.browser.setVisible(false)
  },

  openSite: async (url) => {
    set({ view: 'browser', paste: EMPTY_PASTE })
    await window.downloadi.browser.setVisible(true)
    await window.downloadi.browser.navigate(url)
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
    const [settings, downloads] = await Promise.all([
      window.downloadi.settings.get(),
      window.downloadi.downloads.list(),
    ])
    set({ settings, downloads, ready: true })
  },
}))

/** Subscribes the store to every main-process push. Called once from App. */
export function bindIpc(): () => void {
  const api = window.downloadi
  const store = useStore.getState

  const unsubscribers = [
    api.on.browserState((state) => store().setBrowser(state)),
    api.on.probeState((state) => store().setProbe(state)),
    api.on.settingsChanged((settings) => store().setSettings(settings)),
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

/** Queue-level activity, used for the toolbar and OS badges. */
export function selectActiveCount(state: AppState): number {
  return state.downloads.filter(
    (d) => d.status === 'queued' || d.status === 'downloading' || d.status === 'processing',
  ).length
}

/**
 * Shared contract between the main process, the preload bridge and the renderer.
 * This is the single source of truth for the IPC surface described in
 * `ytdlp-electron-app-plan.md` §5. Nothing here may import from `electron`.
 */
import type { SearchEngineId } from './searchEngines'

export type { SearchEngineId }

/* ------------------------------------------------------------------ settings */

export type QualityPreset = 'best' | '2160' | '1440' | '1080' | '720' | '480' | 'audio'
export type Container = 'mp4' | 'mkv'
export type AudioFormat = 'mp3' | 'm4a' | 'opus'
export type Language = 'en' | 'ar'
export type ThemeSource = 'system' | 'light' | 'dark'
export type CookieBrowser = '' | 'chrome' | 'safari' | 'firefox' | 'edge' | 'brave' | 'chromium' | 'vivaldi'

export interface Settings {
  downloadDir: string
  defaultQuality: QualityPreset
  /** When true the format picker always opens instead of using `defaultQuality`. */
  alwaysAsk: boolean
  container: Container
  audioFormat: AudioFormat
  /** Queue-level parallelism — distinct from `connectionsPerDownload`. */
  maxConcurrent: number
  /** aria2c `-x`/`-s`: connections per download. Ignored when aria2c is unavailable. */
  connectionsPerDownload: number
  useAria2: boolean
  downloadSubtitles: boolean
  subtitleLanguages: string
  embedThumbnail: boolean
  notifications: boolean
  language: Language
  theme: ThemeSource
  /** Reuse cookies from a real browser profile for login-gated content. '' disables. */
  cookiesFromBrowser: CookieBrowser
  proxy: string
  /** Engine the address bar uses when the text typed isn't a URL. */
  searchEngine: SearchEngineId
  /** Only consulted when `searchEngine` is `'custom'`; must contain `%s`. */
  searchEngineCustom: string
  /** When false the mini-browser records nothing it visits. */
  historyEnabled: boolean
  /** Entries older than this are pruned. 0 keeps them until cleared by hand. */
  historyRetentionDays: number
}

/* --------------------------------------------------------------------- probe */

export interface VideoFormat {
  formatId: string
  ext: string
  height: number | null
  width: number | null
  fps: number | null
  vcodec: string | null
  acodec: string | null
  filesize: number | null
  tbr: number | null
  note: string | null
  hasVideo: boolean
  hasAudio: boolean
}

/** A user-facing row in the format picker, already resolved to a yt-dlp selector. */
export interface QualityOption {
  id: string
  label: string
  detail: string | null
  height: number | null
  fps: number | null
  kind: 'video' | 'audio'
  /** The `-f` argument this option expands to. */
  selector: string
  ext: string
  filesize: number | null
  approximate: boolean
}

export interface ProbeSuccess {
  ok: true
  url: string
  videoId: string | null
  title: string
  thumbnail: string | null
  duration: number | null
  uploader: string | null
  extractor: string
  isLive: boolean
  formats: VideoFormat[]
  qualities: QualityOption[]
}

export type ProbeFailureReason =
  | 'unsupported'
  | 'login-required'
  | 'geo-restricted'
  | 'age-gated'
  | 'unavailable'
  | 'drm'
  | 'network'
  | 'canceled'
  | 'timeout'
  | 'binary-missing'
  | 'unknown'

export interface ProbeFailure {
  ok: false
  url: string
  reason: ProbeFailureReason
  message: string
}

export type ProbeResponse = ProbeSuccess | ProbeFailure

/** Pushed to the renderer so the toolbar can show a spinner without blocking. */
export interface ProbeState {
  url: string
  status: 'idle' | 'probing' | 'found' | 'none' | 'error'
  result: ProbeSuccess | null
  error: ProbeFailure | null
  /**
   * Media captured from the page's own network traffic. Populated even when the
   * extractor probe reports `none`/`error` — that is the whole point: it is what
   * lets the app download from sites yt-dlp has no extractor for.
   */
  media: SniffedMedia[]
}

/** `probeState` is per-tab, so the push has to say which tab it belongs to. */
export interface ProbeStatePush {
  tabId: string
  probe: ProbeState
}

/* ------------------------------------------------------------ sniffed media */

export type MediaKind = 'hls' | 'dash' | 'progressive' | 'audio'

/** One media response observed by the network sniffer on a page. */
export interface SniffedMedia {
  id: string
  url: string
  kind: MediaKind
  contentType: string | null
  contentLength: number | null
  pageUrl: string
  pageTitle: string
  /** Captured from the real request; without these many CDNs answer 403. */
  referer: string | null
  userAgent: string | null
  origin: string | null
  createdAt: number
}

/**
 * Everything yt-dlp needs to re-fetch a URL the embedded page fetched. Sniffed
 * URLs are naked CDN links: without the page's Referer/Origin/cookies they 403.
 */
export interface HttpContext {
  referer?: string
  userAgent?: string
  headers?: Record<string, string>
  /** Path to a temporary Netscape cookie jar exported from the browser session. */
  cookieFile?: string
}

/* --------------------------------------------------- favorites and history */

/** A site the user pinned to the homepage. */
export interface Favorite {
  id: string
  url: string
  title: string
  /** Stored rather than re-parsed: the renderer picks the tile mark from it. */
  host: string
  createdAt: number
}

/**
 * One visited page. Keyed by URL rather than by visit, so revisiting a page bumps
 * an existing row instead of stacking duplicates the way a raw visit log would.
 */
export interface HistoryEntry {
  id: string
  url: string
  title: string
  host: string
  visitCount: number
  lastVisitedAt: number
}

/* ----------------------------------------------------------------- downloads */

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  /** yt-dlp has the bytes and is muxing / post-processing via ffmpeg. */
  | 'processing'
  | 'completed'
  | 'error'
  | 'canceled'
  | 'paused'

export interface DownloadItem {
  id: string
  url: string
  title: string
  thumbnail: string | null
  qualityLabel: string
  selector: string
  status: DownloadStatus
  percent: number
  speedBps: number | null
  etaSec: number | null
  downloadedBytes: number | null
  totalBytes: number | null
  filePath: string | null
  destination: string
  error: string | null
  /** Which engine actually fetched the bytes — surfaced in the UI for debugging. */
  engine: 'aria2c' | 'native'
  /**
   * Stored rather than re-derived: the queue used to recover this by testing
   * whether the English `qualityLabel` contained "audio", which is wrong under
   * the Arabic UI and broke on retry.
   */
  kind: 'video' | 'audio'
  source: DownloadSource
  /** Request context for a sniffed source; null for ordinary extractor pulls. */
  http: HttpContext | null
  createdAt: number
  startedAt: number | null
  completedAt: number | null
}

export type DownloadSource = 'extractor' | 'sniffed'

export interface StartDownloadRequest {
  url: string
  selector: string
  qualityLabel: string
  kind: 'video' | 'audio'
  title: string
  thumbnail: string | null
  /** Overrides `settings.downloadDir` when set. */
  destination?: string
  /** `sniffed` means the URL came from the network sniffer, not an extractor. */
  source?: DownloadSource
  http?: HttpContext
}

export interface DownloadProgressEvent {
  id: string
  percent: number
  speedBps: number | null
  etaSec: number | null
  downloadedBytes: number | null
  totalBytes: number | null
  status: DownloadStatus
}

export interface DownloadCompletedEvent {
  id: string
  filePath: string | null
}

export interface DownloadErrorEvent {
  id: string
  message: string
}

/* -------------------------------------------------------------- browser tabs */

/**
 * One tab as the renderer sees it. Main owns the real `WebContentsView`; this is
 * the flattened projection pushed over `IPC.tabsState`.
 */
export interface TabSummary {
  id: string
  url: string
  title: string
  /** Data URL from `page-favicon-updated`; the renderer must tolerate failure. */
  favicon: string | null
  isLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** true while this tab shows the renderer homepage rather than a loaded page. */
  home: boolean
  /** Mirrored onto the tab so the strip can flag a tab that has media. */
  probeStatus: ProbeState['status']
  mediaCount: number
}

export interface TabsState {
  tabs: TabSummary[]
  activeTabId: string
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/* --------------------------------------------------------------- app / binaries */

export interface BinaryStatus {
  name: 'yt-dlp' | 'aria2c' | 'ffmpeg'
  path: string | null
  version: string | null
  /** true when resolved from PATH rather than the bundled `resources/bin` tree. */
  fromSystem: boolean
  available: boolean
}

export interface AppInfo {
  version: string
  electron: string
  platform: NodeJS.Platform
  arch: string
  binaries: BinaryStatus[]
}

export interface YtdlpUpdateStatus {
  updateAvailable: boolean
  current: string | null
  latest: string | null
  message?: string
}

/* -------------------------------------------------------------------- channels */

export const IPC = {
  probeRun: 'video:probe',
  probeCancel: 'video:probe-cancel',
  probeState: 'video:probe-state',

  downloadStart: 'download:start',
  downloadCancel: 'download:cancel',
  downloadPause: 'download:pause',
  downloadResume: 'download:resume',
  downloadRetry: 'download:retry',
  downloadRemove: 'download:remove',
  downloadClearFinished: 'download:clear-finished',
  downloadReveal: 'download:reveal',
  downloadOpen: 'download:open',
  downloadList: 'download:list',
  downloadProgress: 'download:progress',
  downloadCompleted: 'download:completed',
  downloadError: 'download:error',
  downloadAdded: 'download:added',
  downloadUpdated: 'download:updated',

  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsPickDir: 'settings:pick-dir',
  settingsChanged: 'settings:changed',

  browserNavigate: 'browser:navigate',
  browserBack: 'browser:back',
  browserForward: 'browser:forward',
  browserReload: 'browser:reload',
  browserStop: 'browser:stop',
  // Bounds and visibility stay app-level: every tab shares one surface, and
  // "a popover is open" is not a per-tab fact.
  browserSetBounds: 'browser:set-bounds',
  browserSetVisible: 'browser:set-visible',

  tabsCreate: 'tabs:create',
  tabsClose: 'tabs:close',
  tabsActivate: 'tabs:activate',
  tabsList: 'tabs:list',
  tabsGoHome: 'tabs:go-home',
  tabsState: 'tabs:state',

  favoritesList: 'favorites:list',
  favoritesAdd: 'favorites:add',
  favoritesRemove: 'favorites:remove',
  favoritesChanged: 'favorites:changed',

  historyList: 'history:list',
  historyRemove: 'history:remove',
  historyClear: 'history:clear',
  historyChanged: 'history:changed',

  mediaProbe: 'media:probe',
  mediaDownload: 'media:download',

  appInfo: 'app:info',
  appOpenExternal: 'app:open-external',
  themeChanged: 'app:theme-changed',

  ytdlpUpdateCheck: 'ytdlp-update:check',
  ytdlpUpdateApply: 'ytdlp-update:apply',
} as const

/** The object exposed on `window.downloadi` by the preload script. */
export interface DownloadiApi {
  probe: {
    run(url: string, requestId: string): Promise<ProbeResponse>
    cancel(requestId: string): Promise<void>
  }
  downloads: {
    start(req: StartDownloadRequest): Promise<{ id: string }>
    cancel(id: string): Promise<{ ok: boolean }>
    pause(id: string): Promise<{ ok: boolean }>
    resume(id: string): Promise<{ ok: boolean }>
    retry(id: string): Promise<{ ok: boolean }>
    remove(id: string): Promise<{ ok: boolean }>
    clearFinished(): Promise<{ ok: boolean }>
    reveal(id: string): Promise<{ ok: boolean }>
    open(id: string): Promise<{ ok: boolean }>
    list(): Promise<DownloadItem[]>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    pickDownloadDir(): Promise<string | null>
  }
  browser: {
    navigate(tabId: string, url: string): Promise<void>
    back(tabId: string): Promise<void>
    forward(tabId: string): Promise<void>
    reload(tabId: string): Promise<void>
    stop(tabId: string): Promise<void>
    setBounds(rect: Rect): Promise<void>
    /** Resolves to a snapshot of the page, shown while the native view is detached. */
    setVisible(visible: boolean): Promise<string | null>
  }
  tabs: {
    create(url?: string, background?: boolean): Promise<string>
    close(tabId: string): Promise<void>
    activate(tabId: string): Promise<void>
    goHome(tabId: string): Promise<void>
    list(): Promise<TabsState>
  }
  favorites: {
    list(): Promise<Favorite[]>
    /** Adding a URL already pinned is a no-op, so callers can treat it as a set. */
    add(url: string, title?: string): Promise<Favorite[]>
    remove(id: string): Promise<Favorite[]>
  }
  history: {
    list(limit?: number): Promise<HistoryEntry[]>
    remove(id: string): Promise<HistoryEntry[]>
    clear(): Promise<HistoryEntry[]>
  }
  media: {
    /** Probes one sniffed URL, with the page's headers and cookies attached. */
    probe(tabId: string, mediaId: string): Promise<ProbeResponse>
    /** Starts a download straight from a sniffed source + chosen quality. */
    download(tabId: string, mediaId: string, option: QualityOption): Promise<{ id: string }>
  }
  app: {
    info(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
  }
  ytdlp: {
    checkUpdate(): Promise<YtdlpUpdateStatus>
    applyUpdate(): Promise<{ ok: boolean; newVersion?: string; message?: string }>
  }
  on: {
    probeState(cb: (e: ProbeStatePush) => void): () => void
    downloadAdded(cb: (item: DownloadItem) => void): () => void
    downloadUpdated(cb: (item: DownloadItem) => void): () => void
    downloadProgress(cb: (e: DownloadProgressEvent) => void): () => void
    downloadCompleted(cb: (e: DownloadCompletedEvent) => void): () => void
    downloadError(cb: (e: DownloadErrorEvent) => void): () => void
    tabsState(cb: (state: TabsState) => void): () => void
    settingsChanged(cb: (s: Settings) => void): () => void
    favoritesChanged(cb: (favorites: Favorite[]) => void): () => void
    historyChanged(cb: (history: HistoryEntry[]) => void): () => void
    themeChanged(cb: (dark: boolean) => void): () => void
  }
}

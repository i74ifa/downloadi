/**
 * Shared contract between the main process, the preload bridge and the renderer.
 * This is the single source of truth for the IPC surface described in
 * `ytdlp-electron-app-plan.md` §5. Nothing here may import from `electron`.
 */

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
  createdAt: number
  startedAt: number | null
  completedAt: number | null
}

export interface StartDownloadRequest {
  url: string
  selector: string
  qualityLabel: string
  kind: 'video' | 'audio'
  title: string
  thumbnail: string | null
  /** Overrides `settings.downloadDir` when set. */
  destination?: string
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

/* ------------------------------------------------------------------- browser */

export interface BrowserState {
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
  favicon: string | null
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
  browserSetBounds: 'browser:set-bounds',
  browserSetVisible: 'browser:set-visible',
  browserState: 'browser:state',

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
    navigate(url: string): Promise<void>
    back(): Promise<void>
    forward(): Promise<void>
    reload(): Promise<void>
    stop(): Promise<void>
    setBounds(rect: Rect): Promise<void>
    setVisible(visible: boolean): Promise<void>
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
    probeState(cb: (state: ProbeState) => void): () => void
    downloadAdded(cb: (item: DownloadItem) => void): () => void
    downloadUpdated(cb: (item: DownloadItem) => void): () => void
    downloadProgress(cb: (e: DownloadProgressEvent) => void): () => void
    downloadCompleted(cb: (e: DownloadCompletedEvent) => void): () => void
    downloadError(cb: (e: DownloadErrorEvent) => void): () => void
    browserState(cb: (state: BrowserState) => void): () => void
    settingsChanged(cb: (s: Settings) => void): () => void
    themeChanged(cb: (dark: boolean) => void): () => void
  }
}

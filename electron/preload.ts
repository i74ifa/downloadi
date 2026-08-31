/**
 * The only bridge between the renderer and the main process.
 *
 * Deliberately a narrow, explicit surface rather than a generic `ipcRenderer`
 * passthrough: the renderer hosts arbitrary page titles/URLs, so it must not be
 * able to invoke channels this file does not name.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  DownloadCompletedEvent,
  DownloadErrorEvent,
  DownloadItem,
  DownloadiApi,
  DownloadProgressEvent,
  Favorite,
  HistoryEntry,
  ProbeStatePush,
  QualityOption,
  Rect,
  Settings,
  StartDownloadRequest,
  TabsState,
} from '../shared/types'
import { IPC } from '../shared/types'

/** Wraps a channel subscription so the renderer always gets an unsubscribe fn. */
function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.off(channel, listener)
  }
}

const api: DownloadiApi = {
  probe: {
    run: (url, requestId) => ipcRenderer.invoke(IPC.probeRun, url, requestId),
    cancel: (requestId) => ipcRenderer.invoke(IPC.probeCancel, requestId),
  },
  downloads: {
    start: (req: StartDownloadRequest) => ipcRenderer.invoke(IPC.downloadStart, req),
    cancel: (id) => ipcRenderer.invoke(IPC.downloadCancel, id),
    pause: (id) => ipcRenderer.invoke(IPC.downloadPause, id),
    resume: (id) => ipcRenderer.invoke(IPC.downloadResume, id),
    retry: (id) => ipcRenderer.invoke(IPC.downloadRetry, id),
    remove: (id) => ipcRenderer.invoke(IPC.downloadRemove, id),
    clearFinished: () => ipcRenderer.invoke(IPC.downloadClearFinished),
    reveal: (id) => ipcRenderer.invoke(IPC.downloadReveal, id),
    open: (id) => ipcRenderer.invoke(IPC.downloadOpen, id),
    list: () => ipcRenderer.invoke(IPC.downloadList),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    set: (patch: Partial<Settings>) => ipcRenderer.invoke(IPC.settingsSet, patch),
    pickDownloadDir: () => ipcRenderer.invoke(IPC.settingsPickDir),
  },
  browser: {
    navigate: (tabId, url) => ipcRenderer.invoke(IPC.browserNavigate, tabId, url),
    back: (tabId) => ipcRenderer.invoke(IPC.browserBack, tabId),
    forward: (tabId) => ipcRenderer.invoke(IPC.browserForward, tabId),
    reload: (tabId) => ipcRenderer.invoke(IPC.browserReload, tabId),
    stop: (tabId) => ipcRenderer.invoke(IPC.browserStop, tabId),
    setBounds: (rect: Rect) => ipcRenderer.invoke(IPC.browserSetBounds, rect),
    setVisible: (visible) => ipcRenderer.invoke(IPC.browserSetVisible, visible),
  },
  tabs: {
    create: (url, background) => ipcRenderer.invoke(IPC.tabsCreate, url, background),
    close: (tabId) => ipcRenderer.invoke(IPC.tabsClose, tabId),
    activate: (tabId) => ipcRenderer.invoke(IPC.tabsActivate, tabId),
    goHome: (tabId) => ipcRenderer.invoke(IPC.tabsGoHome, tabId),
    list: () => ipcRenderer.invoke(IPC.tabsList),
  },
  favorites: {
    list: () => ipcRenderer.invoke(IPC.favoritesList),
    add: (url, title) => ipcRenderer.invoke(IPC.favoritesAdd, url, title),
    remove: (id) => ipcRenderer.invoke(IPC.favoritesRemove, id),
  },
  history: {
    list: (limit) => ipcRenderer.invoke(IPC.historyList, limit),
    remove: (id) => ipcRenderer.invoke(IPC.historyRemove, id),
    clear: () => ipcRenderer.invoke(IPC.historyClear),
  },
  media: {
    probe: (tabId, mediaId) => ipcRenderer.invoke(IPC.mediaProbe, tabId, mediaId),
    download: (tabId, mediaId, option: QualityOption) =>
      ipcRenderer.invoke(IPC.mediaDownload, tabId, mediaId, option),
  },
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo),
    openExternal: (url) => ipcRenderer.invoke(IPC.appOpenExternal, url),
  },
  ytdlp: {
    checkUpdate: () => ipcRenderer.invoke(IPC.ytdlpUpdateCheck),
    applyUpdate: () => ipcRenderer.invoke(IPC.ytdlpUpdateApply),
  },
  on: {
    probeState: (cb) => subscribe<ProbeStatePush>(IPC.probeState, cb),
    downloadAdded: (cb) => subscribe<DownloadItem>(IPC.downloadAdded, cb),
    downloadUpdated: (cb) => subscribe<DownloadItem>(IPC.downloadUpdated, cb),
    downloadProgress: (cb) => subscribe<DownloadProgressEvent>(IPC.downloadProgress, cb),
    downloadCompleted: (cb) => subscribe<DownloadCompletedEvent>(IPC.downloadCompleted, cb),
    downloadError: (cb) => subscribe<DownloadErrorEvent>(IPC.downloadError, cb),
    tabsState: (cb) => subscribe<TabsState>(IPC.tabsState, cb),
    settingsChanged: (cb) => subscribe<Settings>(IPC.settingsChanged, cb),
    favoritesChanged: (cb) => subscribe<Favorite[]>(IPC.favoritesChanged, cb),
    historyChanged: (cb) => subscribe<HistoryEntry[]>(IPC.historyChanged, cb),
    themeChanged: (cb) => subscribe<boolean>(IPC.themeChanged, cb),
  },
}

contextBridge.exposeInMainWorld('downloadi', api)

import { app, dialog, ipcMain, nativeTheme, shell } from 'electron'
import type {
  AppInfo,
  ProbeResponse,
  QualityOption,
  ProbeState,
  Rect,
  Settings,
  StartDownloadRequest,
} from '../../shared/types'
import { IPC } from '../../shared/types'
import log from '../log'
import { binaryStatuses } from '../ytdlp/binaries'
import { cancelProbe, probe } from '../ytdlp/probe'
import { contextFor, probeSniffed } from '../ytdlp/sniffedProbe'
import { writeCookieJar } from '../browser/cookieJar'
import { isProbablyMediaPage } from '../ytdlp/extractors'
import * as tabs from '../browser/tabs'
import * as library from '../browser/library'
import * as queue from '../queue/queueManager'
import { getSettings, onSettingsChanged, setSettings } from '../settings/store'
import { getMainWindow, sendToRenderer } from '../windows/mainWindow'
import { checkYtdlpUpdate, applyYtdlpUpdate } from '../ytdlp/updateCheck'

/** Debounce window for auto-probing after a navigation settles (plan §4.1). */
const AUTO_PROBE_DELAY_MS = 700

/**
 * Per-tab, not global: background tabs navigate too, and a single timer/token
 * pair would let them fight over one probe slot.
 */
interface AutoProbe {
  timer: NodeJS.Timeout | null
  token: number
}
const autoProbes = new Map<string, AutoProbe>()

function autoProbeFor(tabId: string): AutoProbe {
  let entry = autoProbes.get(tabId)
  if (!entry) {
    entry = { timer: null, token: 0 }
    autoProbes.set(tabId, entry)
  }
  return entry
}

function forgetTab(tabId: string): void {
  const entry = autoProbes.get(tabId)
  if (entry?.timer) clearTimeout(entry.timer)
  autoProbes.delete(tabId)
  cancelProbe(`auto:${tabId}`)
}

function pushProbeState(tabId: string, state: Omit<ProbeState, 'media'>): void {
  // `tabs.setProbe` stores it, re-attaches the tab's sniffed media and pushes.
  tabs.setProbe(tabId, state)
}

/**
 * Runs on completed navigation only. A newer navigation invalidates the in-flight
 * probe via the token, so a stale result can never overwrite a newer page's state.
 */
function scheduleAutoProbe(tabId: string, url: string): void {
  const entry = autoProbeFor(tabId)
  if (entry.timer) clearTimeout(entry.timer)
  const token = ++entry.token
  const requestId = `auto:${tabId}`
  cancelProbe(requestId)

  if (!url || !/^https?:/.test(url)) {
    pushProbeState(tabId, { url, status: 'idle', result: null, error: null })
    return
  }

  if (!isProbablyMediaPage(url)) {
    // Not an error: the sniffer may still find media the extractor list can't
    // predict, and that arrives separately on the same channel.
    pushProbeState(tabId, { url, status: 'none', result: null, error: null })
    return
  }

  pushProbeState(tabId, { url, status: 'probing', result: null, error: null })

  entry.timer = setTimeout(() => {
    void (async () => {
      const result = await probe(url, requestId, getSettings())
      if (token !== entry.token || !tabs.hasTab(tabId)) return // navigated away / closed
      if (result.ok) {
        pushProbeState(tabId, { url, status: 'found', result, error: null })
      } else if (result.reason === 'canceled') {
        // Superseded; the newer probe owns the state now.
      } else if (result.reason === 'unsupported') {
        pushProbeState(tabId, { url, status: 'none', result: null, error: result })
      } else {
        pushProbeState(tabId, { url, status: 'error', result: null, error: result })
      }
    })()
  }, AUTO_PROBE_DELAY_MS)
}

export function registerIpcHandlers(): void {
  tabs.setNavigationListener((tabId, url) => {
    library.recordVisit(url, tabs.getTabTitle(tabId))
    scheduleAutoProbe(tabId, url)
  })
  tabs.setTitleListener((_tabId, url, title) => library.updateVisitTitle(url, title))
  tabs.setTabClosedListener(forgetTab)

  onSettingsChanged((settings) => sendToRenderer(IPC.settingsChanged, settings))

  /* ----------------------------------------------------------------- probe */

  ipcMain.handle(IPC.probeRun, async (_e, url: string, requestId: string): Promise<ProbeResponse> => {
    return probe(url, requestId, getSettings())
  })

  ipcMain.handle(IPC.probeCancel, (_e, requestId: string) => {
    cancelProbe(requestId)
  })

  /* ------------------------------------------------------------- downloads */

  ipcMain.handle(IPC.downloadStart, async (_e, req: StartDownloadRequest) => {
    const id = await queue.enqueue(req)
    return { id }
  })

  ipcMain.handle(IPC.downloadCancel, (_e, id: string) => ({ ok: queue.cancel(id) }))
  ipcMain.handle(IPC.downloadPause, (_e, id: string) => ({ ok: queue.pause(id) }))
  ipcMain.handle(IPC.downloadResume, (_e, id: string) => ({ ok: queue.resume(id) }))
  ipcMain.handle(IPC.downloadRetry, (_e, id: string) => ({ ok: queue.retry(id) }))
  ipcMain.handle(IPC.downloadRemove, (_e, id: string) => ({ ok: queue.remove(id) }))
  ipcMain.handle(IPC.downloadClearFinished, () => {
    queue.clearFinished()
    return { ok: true }
  })
  ipcMain.handle(IPC.downloadReveal, async (_e, id: string) => ({ ok: await queue.reveal(id) }))
  ipcMain.handle(IPC.downloadOpen, async (_e, id: string) => ({ ok: await queue.openFile(id) }))
  ipcMain.handle(IPC.downloadList, () => queue.listDownloads())

  /* -------------------------------------------------------------- settings */

  ipcMain.handle(IPC.settingsGet, (): Settings => getSettings())
  ipcMain.handle(IPC.settingsSet, (_e, patch: Partial<Settings>): Settings => setSettings(patch))

  ipcMain.handle(IPC.settingsPickDir, async (): Promise<string | null> => {
    const win = getMainWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      title: 'Choose download folder',
      defaultPath: getSettings().downloadDir,
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    setSettings({ downloadDir: result.filePaths[0] })
    return result.filePaths[0]
  })

  /* --------------------------------------------------------------- browser */

  ipcMain.handle(IPC.browserNavigate, (_e, tabId: string, url: string) => tabs.navigate(tabId, url))
  ipcMain.handle(IPC.browserBack, (_e, tabId: string) => tabs.goBack(tabId))
  ipcMain.handle(IPC.browserForward, (_e, tabId: string) => tabs.goForward(tabId))
  ipcMain.handle(IPC.browserReload, (_e, tabId: string) => tabs.reload(tabId))
  ipcMain.handle(IPC.browserStop, (_e, tabId: string) => tabs.stop(tabId))
  ipcMain.handle(IPC.browserSetBounds, (_e, rect: Rect) => tabs.setBounds(rect))

  /**
   * Native views paint above HTML, so hiding the view is what makes the popovers
   * visible at all. The snapshot keeps the page on screen behind the glass.
   * Capture must happen *before* the detach — `capturePage()` on a detached view
   * comes back empty.
   */
  ipcMain.handle(IPC.browserSetVisible, async (_e, visible: boolean) => {
    if (!visible) {
      const snapshot = await tabs.captureSnapshot()
      tabs.setVisible(false)
      return snapshot
    }
    tabs.setVisible(true)
    return null
  })

  /* ------------------------------------------------------------------ tabs */

  ipcMain.handle(IPC.tabsCreate, (_e, url?: string, background?: boolean) =>
    tabs.createTab(url, background ?? false),
  )
  ipcMain.handle(IPC.tabsClose, (_e, tabId: string) => tabs.closeTab(tabId))
  ipcMain.handle(IPC.tabsActivate, (_e, tabId: string) => tabs.activateTab(tabId))
  ipcMain.handle(IPC.tabsGoHome, (_e, tabId: string) => tabs.goHome(tabId))
  ipcMain.handle(IPC.tabsList, () => tabs.tabsState())

  /* ------------------------------------------------------ favorites & history */

  ipcMain.handle(IPC.favoritesList, () => library.listFavorites())
  ipcMain.handle(IPC.favoritesAdd, (_e, url: string, title?: string) =>
    library.addFavorite(url, title),
  )
  ipcMain.handle(IPC.favoritesRemove, (_e, id: string) => library.removeFavorite(id))

  ipcMain.handle(IPC.historyList, (_e, limit?: number) => library.listHistory(limit ?? 200))
  ipcMain.handle(IPC.historyRemove, (_e, id: string) => library.removeHistory(id))
  ipcMain.handle(IPC.historyClear, () => library.clearHistory())

  /* ----------------------------------------------------------- sniffed media */

  ipcMain.handle(
    IPC.mediaProbe,
    async (_e, tabId: string, mediaId: string): Promise<ProbeResponse> => {
      const media = tabs.findMedia(tabId, mediaId)
      if (!media) {
        return { ok: false, url: '', reason: 'unavailable', message: 'That media is no longer available.' }
      }
      return probeSniffed(media, `media:${mediaId}`, getSettings())
    },
  )

  ipcMain.handle(
    IPC.mediaDownload,
    async (_e, tabId: string, mediaId: string, option: QualityOption) => {
      const media = tabs.findMedia(tabId, mediaId)
      if (!media) throw new Error('That media is no longer available.')
      // A jar of its own, discarded by the queue when the download finishes —
      // the one written during the probe has already been cleaned up.
      const cookieFile = await writeCookieJar([media.pageUrl, media.url])
      const id = await queue.enqueue({
        url: media.url,
        selector: option.selector,
        qualityLabel: option.label,
        kind: option.kind,
        title: media.pageTitle || media.url,
        thumbnail: null,
        source: 'sniffed',
        http: await contextFor(media, cookieFile),
      })
      return { id }
    },
  )

  /* ------------------------------------------------------------------- app */

  ipcMain.handle(IPC.appInfo, async (): Promise<AppInfo> => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
    binaries: await binaryStatuses(),
  }))

  ipcMain.handle(IPC.appOpenExternal, async (_e, url: string) => {
    if (/^https?:/.test(url)) await shell.openExternal(url)
  })

  ipcMain.handle(IPC.ytdlpUpdateCheck, () => checkYtdlpUpdate())
  ipcMain.handle(IPC.ytdlpUpdateApply, () => applyYtdlpUpdate())

  nativeTheme.on('updated', () => {
    sendToRenderer(IPC.themeChanged, nativeTheme.shouldUseDarkColors)
  })

  log.info('[ipc] handlers registered')
}

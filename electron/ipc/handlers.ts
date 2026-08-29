import { app, dialog, ipcMain, nativeTheme, shell } from 'electron'
import type {
  AppInfo,
  ProbeResponse,
  ProbeState,
  Rect,
  Settings,
  StartDownloadRequest,
} from '../../shared/types'
import { IPC } from '../../shared/types'
import log from '../log'
import { binaryStatuses } from '../ytdlp/binaries'
import { cancelProbe, probe } from '../ytdlp/probe'
import { isProbablyMediaPage } from '../ytdlp/extractors'
import * as browser from '../browser/browserView'
import * as queue from '../queue/queueManager'
import { getSettings, onSettingsChanged, setSettings } from '../settings/store'
import { getMainWindow, sendToRenderer } from '../windows/mainWindow'
import { checkYtdlpUpdate, applyYtdlpUpdate } from '../ytdlp/updateCheck'

/** Debounce window for auto-probing after a navigation settles (plan §4.1). */
const AUTO_PROBE_DELAY_MS = 700

let autoProbeTimer: NodeJS.Timeout | null = null
let autoProbeToken = 0

function pushProbeState(state: ProbeState): void {
  sendToRenderer(IPC.probeState, state)
}

/**
 * Runs on completed navigation only. A newer navigation invalidates the in-flight
 * probe via the token, so a stale result can never overwrite a newer page's state.
 */
function scheduleAutoProbe(url: string): void {
  if (autoProbeTimer) clearTimeout(autoProbeTimer)
  const token = ++autoProbeToken
  cancelProbe('auto')

  if (!url || !/^https?:/.test(url)) {
    pushProbeState({ url, status: 'idle', result: null, error: null })
    return
  }

  if (!isProbablyMediaPage(url)) {
    pushProbeState({ url, status: 'none', result: null, error: null })
    return
  }

  pushProbeState({ url, status: 'probing', result: null, error: null })

  autoProbeTimer = setTimeout(() => {
    void (async () => {
      const result = await probe(url, 'auto', getSettings())
      if (token !== autoProbeToken) return // navigated away mid-probe
      if (result.ok) {
        pushProbeState({ url, status: 'found', result, error: null })
      } else if (result.reason === 'canceled') {
        // Superseded; the newer probe owns the state now.
      } else if (result.reason === 'unsupported') {
        pushProbeState({ url, status: 'none', result: null, error: result })
      } else {
        pushProbeState({ url, status: 'error', result: null, error: result })
      }
    })()
  }, AUTO_PROBE_DELAY_MS)
}

export function registerIpcHandlers(): void {
  browser.setNavigationListener(scheduleAutoProbe)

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

  ipcMain.handle(IPC.browserNavigate, (_e, url: string) => browser.navigate(url))
  ipcMain.handle(IPC.browserBack, () => browser.goBack())
  ipcMain.handle(IPC.browserForward, () => browser.goForward())
  ipcMain.handle(IPC.browserReload, () => browser.reload())
  ipcMain.handle(IPC.browserStop, () => browser.stop())
  ipcMain.handle(IPC.browserSetBounds, (_e, rect: Rect) => browser.setBounds(rect))

  /**
   * Native views paint above HTML, so hiding the view is what makes the popovers
   * visible at all. The snapshot keeps the page on screen behind the glass.
   */
  ipcMain.handle(IPC.browserSetVisible, async (_e, visible: boolean) => {
    if (!visible) {
      const snapshot = await browser.captureSnapshot()
      browser.setVisible(false)
      return snapshot
    }
    browser.setVisible(true)
    return null
  })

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

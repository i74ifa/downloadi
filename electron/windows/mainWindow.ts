import path from 'node:path'
import { BrowserWindow, nativeTheme, shell } from 'electron'
import { IPC } from '../../shared/types'
import log from '../log'

/** Height of the custom React toolbar; the browser view starts below it. */
export const CHROME_HEIGHT = 88

let mainWindow: BrowserWindow | null = null

function devServerUrl(): string | undefined {
  return process.env.VITE_DEV_SERVER_URL
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export function createMainWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 720,
    minHeight: 520,
    show: false,
    title: 'Downloadi',
    // Frameless with inset traffic lights so the React toolbar owns the titlebar.
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 18, y: 22 } : undefined,
    // Vibrancy needs a transparent background to show through.
    vibrancy: isMac ? 'under-window' : undefined,
    visualEffectState: isMac ? 'active' : undefined,
    backgroundColor: isMac ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#16161a' : '#f5f5f7',
    backgroundMaterial: process.platform === 'win32' ? 'mica' : undefined,
    webPreferences: {
      preload: path.join(process.env.MAIN_DIST!, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The preload uses only contextBridge/ipcRenderer, so it can be sandboxed.
      // Sandboxed preloads must be CJS — see the output format pinned in vite.config.ts.
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())

  // Renderer console lands in the same log file as main, so a UI crash is visible
  // without attaching devtools.
  if (devServerUrl()) {
    mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      const tag = ['debug', 'info', 'warn', 'error'][level] ?? 'info'
      const where = sourceId ? ` (${sourceId.split('/').pop()}:${line})` : ''
      log.info(`[renderer:${tag}] ${message}${where}`)
    })
    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      log.error('[renderer] gone:', details.reason, details.exitCode)
    })
    mainWindow.webContents.on('preload-error', (_e, preloadPath, error) => {
      log.error('[preload] failed:', preloadPath, error)
    })
  }

  // Anything the app itself tries to open in a new window goes to the real browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devServer = devServerUrl()
  if (devServer) {
    void mainWindow.loadURL(devServer)
  } else {
    void mainWindow.loadFile(path.join(process.env.RENDERER_DIST!, 'index.html'))
  }

  nativeTheme.on('updated', () => {
    mainWindow?.webContents.send(IPC.themeChanged, nativeTheme.shouldUseDarkColors)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  log.info('[window] main window created')
  return mainWindow
}

/** Safe fire-and-forget push to the renderer. */
export function sendToRenderer(channel: string, payload: unknown): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send(channel, payload)
  }
}

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow } from 'electron'
import log from './log'
import { createMainWindow, getMainWindow } from './windows/mainWindow'
import { buildAppMenu } from './windows/appMenu'
import { destroyTabs, initTabs } from './browser/tabs'
import { initLibrary } from './browser/library'
import { installMediaSniffer } from './browser/mediaSniffer'
import { sweepCookieJars } from './browser/cookieJar'
import { registerIpcHandlers } from './ipc/handlers'
import { applyStartupSettings } from './settings/store'
import { initExtractorList } from './ytdlp/extractors'
import { cancelAllProbes } from './ytdlp/probe'
import { shutdown as shutdownQueue } from './queue/queueManager'
import { resolveBinary, resolveJsRuntime } from './ytdlp/binaries'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Build layout:
//   dist/            renderer
//   dist-electron/   main.js + preload.mjs
//   resources/bin/   external binaries (never inside app.asar)
process.env.APP_ROOT = path.join(__dirname, '..')
process.env.MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
process.env.RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')
process.env.VITE_PUBLIC = process.env.VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : process.env.RENDERER_DIST

/*
 * Opt-in CDP endpoint for driving the UI from scripts/tests. Off unless the env
 * var is set, so a normal run never exposes a debugging port.
 */
if (process.env.DOWNLOADI_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.DOWNLOADI_DEBUG_PORT)
}

// A second instance would fight over the settings file and the download queue.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = getMainWindow()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(bootstrap)
}

async function bootstrap(): Promise<void> {
  applyStartupSettings()

  createMainWindow()
  // The sniffer attaches to the browser partition, so it must be installed
  // before any tab can start loading.
  installMediaSniffer()
  initTabs()
  buildAppMenu()
  registerIpcHandlers()
  // Expires history entries past their retention window, and re-runs that prune
  // whenever the retention setting changes.
  initLibrary()

  // A crash between writing a cookie jar and finishing its download must not
  // leave live session cookies on disk.
  void sweepCookieJars()

  // Non-blocking: the UI is usable before these resolve.
  void initExtractorList()
  logBinaryReport()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
      // `initTabs` destroys any previous tabs first — the old single-view code
      // reassigned its view here and leaked the one it replaced.
      initTabs()
    }
  })
}

function logBinaryReport(): void {
  const ytdlp = resolveBinary('yt-dlp')
  const aria2c = resolveBinary('aria2c')
  const ffmpeg = resolveBinary('ffmpeg')
  const js = resolveJsRuntime()

  if (!ytdlp.path) log.error('[startup] yt-dlp missing — run `bun run binaries`')
  if (!ffmpeg.path) log.warn('[startup] ffmpeg missing — merged video+audio downloads will fail')
  if (!aria2c.path) log.info('[startup] aria2c missing — falling back to yt-dlp\'s native downloader')
  if (!js) log.warn('[startup] no JS runtime — YouTube extraction will return images only')
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  cancelAllProbes()
  shutdownQueue()
  destroyTabs()
})

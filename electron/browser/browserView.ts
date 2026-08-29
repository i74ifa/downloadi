/**
 * The embedded mini-browser (plan §4.1). Uses `WebContentsView` — the `<webview>`
 * tag is discouraged and `BrowserView` is deprecated.
 *
 * Native views always paint above the renderer's HTML, so an HTML popover would be
 * hidden behind the page. To keep the Safari-style popovers usable (and to let the
 * glass blur have something to blur), entering "overlay mode" snapshots the page,
 * hands the bitmap to the renderer and detaches the native view until the popover
 * closes.
 */
import { WebContentsView, shell } from 'electron'
import type { BrowserState, Rect } from '../../shared/types'
import { IPC } from '../../shared/types'
import log from '../log'
import { getMainWindow, sendToRenderer } from '../windows/mainWindow'

let view: WebContentsView | null = null
let attached = false
let lastBounds: Rect = { x: 0, y: 0, width: 0, height: 0 }
let onNavigated: ((url: string) => void) | null = null

export function setNavigationListener(listener: (url: string) => void): void {
  onNavigated = listener
}

function currentState(): BrowserState {
  const wc = view?.webContents
  if (!wc || wc.isDestroyed()) {
    return { url: '', title: '', canGoBack: false, canGoForward: false, isLoading: false, favicon: null }
  }
  return {
    url: wc.getURL(),
    title: wc.getTitle(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    isLoading: wc.isLoading(),
    favicon: null,
  }
}

function pushState(): void {
  sendToRenderer(IPC.browserState, currentState())
}

/**
 * Created eagerly but left **detached**: the app opens on its own homepage, which
 * is renderer HTML, and an attached native view would paint straight over it.
 * The first `navigate()` attaches it.
 */
export function createBrowserView(): WebContentsView {
  const win = getMainWindow()
  if (!win) throw new Error('main window must exist before the browser view')

  view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The embedded page is untrusted third-party content; it gets no preload
      // and no access to any part of the app's IPC surface.
      preload: undefined,
      webSecurity: true,
    },
  })

  const wc = view.webContents

  wc.setWindowOpenHandler(({ url }) => {
    // Popups from the page navigate the single tab instead of opening OS windows.
    if (/^https?:/.test(url)) void wc.loadURL(url)
    return { action: 'deny' }
  })

  // Listed individually rather than looped: the overloads on `webContents.on`
  // are per-event, so a union of names does not typecheck.
  wc.on('did-start-loading', () => pushState())
  wc.on('did-stop-loading', () => pushState())
  wc.on('page-title-updated', () => pushState())

  // Probe only on completed navigation, never per keystroke (plan §4.1).
  wc.on('did-navigate', (_e, url) => {
    pushState()
    onNavigated?.(url)
  })
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (isMainFrame) onNavigated?.(url)
  })

  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) log.warn(`[browser] load failed ${code} ${desc} ${url}`)
    pushState()
  })

  return view
}

function ensureAttached(): void {
  const win = getMainWindow()
  if (!view || !win || attached) return
  win.contentView.addChildView(view)
  attached = true
  setBounds(lastBounds)
}

export function setBounds(rect: Rect): void {
  lastBounds = rect
  if (view && attached) {
    view.setBounds({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height)),
    })
  }
}

/**
 * Detaches (rather than resizing to zero) so the page keeps playing audio and
 * retains scroll position while a popover is open.
 */
export function setVisible(visible: boolean): void {
  const win = getMainWindow()
  if (!view || !win) return
  if (visible) {
    ensureAttached()
  } else if (attached) {
    win.contentView.removeChildView(view)
    attached = false
  }
}

export async function captureSnapshot(): Promise<string | null> {
  if (!view || view.webContents.isDestroyed()) return null
  try {
    const image = await view.webContents.capturePage()
    if (image.isEmpty()) return null
    return image.toDataURL()
  } catch (err) {
    log.warn('[browser] snapshot failed:', err)
    return null
  }
}

export function navigate(input: string): void {
  if (!view) return
  ensureAttached()
  void view.webContents.loadURL(toUrl(input))
}

/** Treats bare words as a search and bare hosts as https. */
export function toUrl(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return 'about:blank'
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(trimmed)) return `https://${trimmed}`
  if (/^localhost(:\d+)?([/?#].*)?$/.test(trimmed)) return `http://${trimmed}`
  return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`
}

export function goBack(): void {
  const wc = view?.webContents
  if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
}

export function goForward(): void {
  const wc = view?.webContents
  if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
}

export function reload(): void {
  view?.webContents.reload()
}

export function stop(): void {
  view?.webContents.stop()
}

export function getCurrentUrl(): string {
  return view?.webContents.getURL() ?? ''
}

export function openCurrentExternally(): void {
  const url = getCurrentUrl()
  if (url) void shell.openExternal(url)
}

export function destroyBrowserView(): void {
  if (!view) return
  const win = getMainWindow()
  if (win && attached) win.contentView.removeChildView(view)
  view.webContents.close()
  view = null
  attached = false
}

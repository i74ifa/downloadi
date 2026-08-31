/**
 * The embedded mini-browser, as a set of tabs (plan §4.1 — the plan deferred
 * multi-tab to "a later enhancement"; this is it). Uses `WebContentsView` —
 * the `<webview>` tag is discouraged and `BrowserView` is deprecated.
 *
 * Two invariants make the rest of the app work:
 *
 * 1. **At most one view is attached at a time.** Native views always paint above
 *    the renderer's HTML, so an HTML popover would be hidden behind the page, and
 *    two attached views would paint over each other. Attachment is therefore
 *    *derived* from state by `syncAttachment()` rather than commanded — the old
 *    single-view code had a `setVisible(boolean)` that meant both "went home" and
 *    "a popover is open", and tabs add a third meaning ("background tab").
 * 2. **Background tabs are detached, never destroyed.** Detaching preserves audio
 *    playback and scroll position; that is also how overlay mode snapshots work.
 */
import { WebContentsView, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import type { ProbeState, Rect, SniffedMedia, TabSummary, TabsState } from '../../shared/types'
import { IPC } from '../../shared/types'
import { buildSearchUrl } from '../../shared/searchEngines'
import log from '../log'
import { getSettings } from '../settings/store'
import { mediaRank } from './mediaMatch'
import { getMainWindow, sendToRenderer } from '../windows/mainWindow'

/**
 * All tabs share one session, separate from the app renderer's. Two reasons:
 * the media sniffer's `webRequest` filter must not see the app's own traffic
 * (in dev that is the Vite dev server), and tabs should share a cookie jar the
 * way a real browser's do — which is what lets a login in one tab carry over.
 */
export const BROWSER_PARTITION = 'persist:browser'

const EMPTY_PROBE: ProbeState = { url: '', status: 'idle', result: null, error: null, media: [] }

interface Tab {
  id: string
  view: WebContentsView
  /** true while the tab shows the renderer homepage rather than a loaded page. */
  home: boolean
  favicon: string | null
  probe: ProbeState
  media: SniffedMedia[]
  /** Dedupes sniffed URLs without an O(n) scan per observed response. */
  mediaSeen: Set<string>
}

const tabs = new Map<string, Tab>()
let order: string[] = []
let activeId = ''
/** Which view is currently a child of the window, so we never double-remove. */
let attachedId = ''
/** Shared: every tab occupies the same surface, measured once by the renderer. */
let lastBounds: Rect = { x: 0, y: 0, width: 0, height: 0 }
/** Driven only by overlay open/close. Home-ness is per-tab and tracked separately. */
let surfaceVisible = true

let onNavigated: ((tabId: string, url: string) => void) | null = null
let onTabClosed: ((tabId: string) => void) | null = null
let onTitled: ((tabId: string, url: string, title: string) => void) | null = null

export function setNavigationListener(listener: (tabId: string, url: string) => void): void {
  onNavigated = listener
}

/**
 * The title lands after the navigation that history already recorded, so this is
 * a separate hook rather than something derivable from `did-navigate`.
 */
export function setTitleListener(listener: (tabId: string, url: string, title: string) => void): void {
  onTitled = listener
}

/** Lets the probe scheduler drop the per-tab timer/token it holds for a tab. */
export function setTabClosedListener(listener: (tabId: string) => void): void {
  onTabClosed = listener
}

/* ------------------------------------------------------------------- state */

function summarize(tab: Tab): TabSummary {
  const wc = tab.view.webContents
  const dead = wc.isDestroyed()
  return {
    id: tab.id,
    url: dead ? '' : wc.getURL(),
    title: dead ? '' : wc.getTitle(),
    favicon: tab.favicon,
    isLoading: dead ? false : wc.isLoading(),
    canGoBack: dead ? false : wc.navigationHistory.canGoBack(),
    canGoForward: dead ? false : wc.navigationHistory.canGoForward(),
    home: tab.home,
    probeStatus: tab.probe.status,
    mediaCount: tab.media.length,
  }
}

export function tabsState(): TabsState {
  return {
    tabs: order.map((id) => tabs.get(id)).filter((t): t is Tab => Boolean(t)).map(summarize),
    activeTabId: activeId,
  }
}

export function pushTabs(): void {
  sendToRenderer(IPC.tabsState, tabsState())
}

/* ------------------------------------------------------------- attachment */

/**
 * The single place a view is added to or removed from the window. Everything
 * else mutates state and calls this.
 */
function syncAttachment(): void {
  const win = getMainWindow()
  if (!win || win.isDestroyed()) return

  const active = tabs.get(activeId)
  const wanted = active && surfaceVisible && !active.home ? active.id : ''
  if (wanted === attachedId) return

  if (attachedId) {
    const previous = tabs.get(attachedId)
    if (previous) win.contentView.removeChildView(previous.view)
    attachedId = ''
  }
  if (wanted && active) {
    win.contentView.addChildView(active.view)
    attachedId = wanted
    applyBounds(active)
  }
}

function applyBounds(tab: Tab): void {
  tab.view.setBounds({
    x: Math.round(lastBounds.x),
    y: Math.round(lastBounds.y),
    width: Math.max(0, Math.round(lastBounds.width)),
    height: Math.max(0, Math.round(lastBounds.height)),
  })
}

export function setBounds(rect: Rect): void {
  lastBounds = rect
  const attached = tabs.get(attachedId)
  if (attached) applyBounds(attached)
}

/** Overlay mode only: the popovers need the native view out of the way. */
export function setVisible(visible: boolean): void {
  surfaceVisible = visible
  syncAttachment()
}

export async function captureSnapshot(): Promise<string | null> {
  const tab = tabs.get(attachedId)
  if (!tab || tab.view.webContents.isDestroyed()) return null
  try {
    const image = await tab.view.webContents.capturePage()
    if (image.isEmpty()) return null
    return image.toDataURL()
  } catch (err) {
    log.warn('[tabs] snapshot failed:', err)
    return null
  }
}

/* ------------------------------------------------------------- lifecycle */

function createView(tabId: string): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      partition: BROWSER_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The embedded page is untrusted third-party content; it gets no preload
      // and no access to any part of the app's IPC surface. Detection happens in
      // main via `session.webRequest`, so this stays true even with the sniffer.
      preload: undefined,
      webSecurity: true,
    },
  })

  const wc = view.webContents

  wc.setWindowOpenHandler(({ url, disposition }) => {
    // Real browser behaviour: target=_blank opens a tab, never an OS window.
    if (/^https?:/.test(url)) createTab(url, disposition === 'background-tab')
    return { action: 'deny' }
  })

  // Listed individually rather than looped: the overloads on `webContents.on`
  // are per-event, so a union of names does not typecheck.
  wc.on('did-start-loading', () => pushTabs())
  wc.on('did-stop-loading', () => pushTabs())
  wc.on('page-title-updated', (_e, title) => {
    pushTabs()
    if (!wc.isDestroyed()) onTitled?.(tabId, wc.getURL(), title)
  })

  wc.on('page-favicon-updated', (_e, favicons) => {
    const tab = tabs.get(tabId)
    if (!tab) return
    tab.favicon = favicons[0] ?? null
    pushTabs()
  })

  // Probe only on completed navigation, never per keystroke (plan §4.1).
  wc.on('did-navigate', (_e, url) => {
    // A real navigation invalidates whatever the sniffer collected for the old
    // page. In-page (SPA) navigations deliberately do not — the media already
    // loaded is still the media on screen.
    clearMedia(tabId)
    pushTabs()
    onNavigated?.(tabId, url)
  })
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return
    // The old code omitted this push, so SPA route changes left the address bar
    // and the back/forward buttons stale.
    pushTabs()
    onNavigated?.(tabId, url)
  })

  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) log.warn(`[tabs] load failed ${code} ${desc} ${url}`)
    pushTabs()
  })

  return view
}

/**
 * Tabs start on the renderer's homepage, so a fresh tab creates its view but
 * loads nothing — an attached view would paint straight over the homepage.
 * The first `navigate()` flips `home` off and `syncAttachment()` does the rest.
 */
export function createTab(url?: string, background = false): string {
  const id = randomUUID()
  const tab: Tab = {
    id,
    view: createView(id),
    home: true,
    favicon: null,
    probe: { ...EMPTY_PROBE },
    media: [],
    mediaSeen: new Set(),
  }
  tabs.set(id, tab)
  order.push(id)
  if (!background || !activeId) activeId = id

  if (url) navigate(id, url)
  else {
    syncAttachment()
    pushTabs()
  }
  return id
}

export function closeTab(tabId: string): void {
  const tab = tabs.get(tabId)
  if (!tab) return

  const index = order.indexOf(tabId)
  tabs.delete(tabId)
  order = order.filter((id) => id !== tabId)
  if (attachedId === tabId) {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) win.contentView.removeChildView(tab.view)
    attachedId = ''
  }
  if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
  onTabClosed?.(tabId)

  if (activeId === tabId) {
    // Prefer the tab that slid into this one's slot, else the one before it.
    activeId = order[Math.min(index, order.length - 1)] ?? ''
  }
  // Never leave an empty window: closing the last tab opens a fresh home tab.
  if (order.length === 0) {
    createTab()
    return
  }
  syncAttachment()
  pushTabs()
}

export function activateTab(tabId: string): void {
  if (!tabs.has(tabId) || activeId === tabId) return
  activeId = tabId
  syncAttachment()
  pushTabs()
}

export function activateIndex(index: number): void {
  const id = order[index]
  if (id) activateTab(id)
}

export function activateLast(): void {
  const id = order[order.length - 1]
  if (id) activateTab(id)
}

export function cycleTab(delta: number): void {
  if (order.length < 2) return
  const index = order.indexOf(activeId)
  if (index === -1) return
  activateTab(order[(index + delta + order.length) % order.length])
}

export function getActiveTabId(): string {
  return activeId
}

export function hasTab(tabId: string): boolean {
  return tabs.has(tabId)
}

/** Resolves a `webRequest` detail's `webContentsId` back to a tab. */
export function tabIdForWebContents(webContentsId: number): string | null {
  for (const tab of tabs.values()) {
    if (!tab.view.webContents.isDestroyed() && tab.view.webContents.id === webContentsId) return tab.id
  }
  return null
}

export function initTabs(): void {
  destroyTabs()
  createTab()
}

export function destroyTabs(): void {
  for (const id of [...order]) {
    const tab = tabs.get(id)
    if (!tab) continue
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close()
  }
  tabs.clear()
  order = []
  activeId = ''
  attachedId = ''
}

/* ------------------------------------------------------------ navigation */

export function goHome(tabId: string): void {
  const tab = tabs.get(tabId)
  if (!tab) return
  tab.home = true
  tab.probe = { ...EMPTY_PROBE }
  clearMedia(tabId)
  syncAttachment()
  pushTabs()
  sendToRenderer(IPC.probeState, { tabId, probe: tab.probe })
}

export function navigate(tabId: string, input: string): void {
  const tab = tabs.get(tabId)
  if (!tab) return
  tab.home = false
  tab.favicon = null
  syncAttachment()
  void tab.view.webContents.loadURL(toUrl(input))
  pushTabs()
}

/**
 * Treats bare words as a search and bare hosts as https. The search fallback goes
 * through the engine configured in settings, so this reads settings rather than
 * taking a parameter — every call site would otherwise have to thread it.
 */
export function toUrl(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return 'about:blank'
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(trimmed)) return `https://${trimmed}`
  if (/^localhost(:\d+)?([/?#].*)?$/.test(trimmed)) return `http://${trimmed}`
  const { searchEngine, searchEngineCustom } = getSettings()
  return buildSearchUrl(trimmed, searchEngine, searchEngineCustom)
}

export function goBack(tabId: string): void {
  const wc = tabs.get(tabId)?.view.webContents
  if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
}

export function goForward(tabId: string): void {
  const wc = tabs.get(tabId)?.view.webContents
  if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
}

export function reload(tabId: string): void {
  tabs.get(tabId)?.view.webContents.reload()
}

export function stop(tabId: string): void {
  tabs.get(tabId)?.view.webContents.stop()
}

export function getTabUrl(tabId: string): string {
  const wc = tabs.get(tabId)?.view.webContents
  return wc && !wc.isDestroyed() ? wc.getURL() : ''
}

export function getTabTitle(tabId: string): string {
  const wc = tabs.get(tabId)?.view.webContents
  return wc && !wc.isDestroyed() ? wc.getTitle() : ''
}

export function openActiveExternally(): void {
  const url = getTabUrl(activeId)
  if (url) void shell.openExternal(url)
}

/* ----------------------------------------------------------- probe & media */

export function getProbe(tabId: string): ProbeState | null {
  return tabs.get(tabId)?.probe ?? null
}

/**
 * Main owns per-tab probe state so a tab reactivated after a probe finished can
 * render the result immediately instead of re-probing.
 */
export function setProbe(tabId: string, probe: Omit<ProbeState, 'media'>): void {
  const tab = tabs.get(tabId)
  if (!tab) return
  tab.probe = { ...probe, media: tab.media }
  sendToRenderer(IPC.probeState, { tabId, probe: tab.probe })
  pushTabs()
}

export function getMedia(tabId: string): SniffedMedia[] {
  return tabs.get(tabId)?.media ?? []
}

export function findMedia(tabId: string, mediaId: string): SniffedMedia | null {
  return tabs.get(tabId)?.media.find((m) => m.id === mediaId) ?? null
}

/** Bounded so a page streaming many variants cannot grow this without limit. */
const MAX_MEDIA_PER_TAB = 30

/**
 * Inserted in rank order rather than arrival order, so the picker leads with the
 * manifest that expands into a full quality ladder instead of whichever ad
 * bumper the page happened to request first.
 */
export function addMedia(tabId: string, item: SniffedMedia): boolean {
  const tab = tabs.get(tabId)
  if (!tab || tab.mediaSeen.has(item.url) || tab.media.length >= MAX_MEDIA_PER_TAB) return false
  tab.mediaSeen.add(item.url)
  const rank = mediaRank(item.kind, item.contentLength)
  const at = tab.media.findIndex((m) => mediaRank(m.kind, m.contentLength) < rank)
  if (at === -1) tab.media.push(item)
  else tab.media.splice(at, 0, item)
  tab.probe = { ...tab.probe, media: tab.media }
  return true
}

export function clearMedia(tabId: string): void {
  const tab = tabs.get(tabId)
  if (!tab) return
  tab.media = []
  tab.mediaSeen.clear()
  tab.probe = { ...tab.probe, media: tab.media }
}

/** Called by the sniffer once its throttle fires, rather than per response. */
export function flushMedia(tabId: string): void {
  const tab = tabs.get(tabId)
  if (!tab) return
  sendToRenderer(IPC.probeState, { tabId, probe: tab.probe })
  pushTabs()
}

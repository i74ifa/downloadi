import { useTranslation } from 'react-i18next'
import {
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  House,
  Loader2,
  RotateCw,
  Settings as SettingsIcon,
  Star,
  X,
} from 'lucide-react'
import { AddressBar } from './AddressBar'
import { GlassButton } from './GlassButton'
import { TabStrip } from './TabStrip'
import {
  selectActiveCount,
  selectActiveFavorite,
  selectActiveProbe,
  selectActiveTab,
  selectView,
  useStore,
} from '../store/useStore'

/**
 * Window chrome. On macOS the traffic lights are inset into this strip, so the
 * whole bar is a drag region with interactive children opted back out.
 */
export function Toolbar() {
  const { t } = useTranslation()
  const tab = useStore(selectActiveTab)
  const view = useStore(selectView)
  const goHome = useStore((s) => s.goHome)
  const activeTabId = useStore((s) => s.activeTabId)
  const overlay = useStore((s) => s.overlay)
  const openOverlay = useStore((s) => s.openOverlay)
  const closeOverlay = useStore((s) => s.closeOverlay)
  const activeCount = useStore(selectActiveCount)

  const isMac = navigator.userAgent.includes('Mac')

  const toggle = (kind: 'downloads' | 'formats' | 'settings') => {
    if (overlay === kind) void closeOverlay()
    else void openOverlay(kind)
  }

  return (
    <header
      className="glass"
      style={{
        height: 'var(--chrome-height)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        gap: 8,
        // On macOS the tab strip sits in the traffic-light band, so the top
        // padding only has to clear the lights' own inset (y: 22 in mainWindow).
        padding: isMac ? '16px 12px 10px' : '10px 12px',
        borderInline: 'none',
        borderBlockStart: 'none',
        WebkitAppRegion: 'drag',
      } as React.CSSProperties}
    >
      <TabStrip />

      <div
        style={{ display: 'flex', alignItems: 'center', gap: 8, WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <GlassButton
          icon
          aria-label={t('toolbar.home')}
          title={t('toolbar.home')}
          disabled={view === 'home'}
          onClick={() => void goHome()}
        >
          <House size={15} />
        </GlassButton>

        <GlassButton
          icon
          aria-label={t('toolbar.back')}
          title={t('toolbar.back')}
          disabled={view === 'home' || !tab?.canGoBack}
          onClick={() => void window.downloadi.browser.back(activeTabId)}
        >
          <ChevronLeft size={16} />
        </GlassButton>

        <GlassButton
          icon
          aria-label={t('toolbar.forward')}
          title={t('toolbar.forward')}
          disabled={view === 'home' || !tab?.canGoForward}
          onClick={() => void window.downloadi.browser.forward(activeTabId)}
        >
          <ChevronRight size={16} />
        </GlassButton>

        <GlassButton
          icon
          aria-label={tab?.isLoading ? t('toolbar.stop') : t('toolbar.reload')}
          title={tab?.isLoading ? t('toolbar.stop') : t('toolbar.reload')}
          disabled={view === 'home'}
          onClick={() =>
            tab?.isLoading
              ? void window.downloadi.browser.stop(activeTabId)
              : void window.downloadi.browser.reload(activeTabId)
          }
        >
          {tab?.isLoading ? <X size={15} /> : <RotateCw size={14} />}
        </GlassButton>

        <AddressBar />

        <FavoriteToggle />

        <DownloadTrigger onClick={() => toggle('formats')} />

        <GlassButton
          icon
          aria-label={t('toolbar.downloads')}
          title={t('toolbar.downloads')}
          badge={activeCount}
          onClick={() => toggle('downloads')}
        >
          <ArrowDownToLine size={15} />
        </GlassButton>

        <GlassButton
          icon
          aria-label={t('toolbar.settings')}
          title={t('toolbar.settings')}
          onClick={() => toggle('settings')}
        >
          <SettingsIcon size={15} />
        </GlassButton>
      </div>
    </header>
  )
}

/**
 * Pins the page in view to the homepage grid. Hidden on the homepage itself,
 * where there is no page to pin — the star would have nothing to act on.
 */
function FavoriteToggle() {
  const { t } = useTranslation()
  const tab = useStore(selectActiveTab)
  const view = useStore(selectView)
  const favorite = useStore(selectActiveFavorite)
  const toggleFavorite = useStore((s) => s.toggleFavorite)

  const url = tab?.url ?? ''
  if (view !== 'browser' || !/^https?:/.test(url)) return null

  const label = favorite ? t('favorites.remove') : t('favorites.add')

  return (
    <GlassButton
      icon
      aria-label={label}
      aria-pressed={favorite !== null}
      title={label}
      onClick={() => void toggleFavorite(url, tab?.title)}
    >
      <Star
        size={15}
        fill={favorite ? 'currentColor' : 'none'}
        style={favorite ? { color: 'rgb(var(--accent))' } : undefined}
      />
    </GlassButton>
  )
}

/**
 * Only appears once something downloadable has actually been found, so the
 * toolbar stays quiet on ordinary pages (plan §4.2 step 4). "Found" now means
 * either an extractor probe that succeeded *or* media the network sniffer saw —
 * the latter is the whole point of covering sites yt-dlp has no extractor for.
 */
function DownloadTrigger({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  const probe = useStore(selectActiveProbe)

  const extracted = probe.status === 'found' ? probe.result : null
  const sniffed = probe.media.length

  // Still probing and nothing sniffed yet — show the spinner rather than a
  // button that would change meaning a moment later.
  if (probe.status === 'probing' && !sniffed) {
    return (
      <GlassButton icon disabled title={t('toolbar.probing')} aria-label={t('toolbar.probing')}>
        <Loader2 size={15} className="gspin" />
      </GlassButton>
    )
  }

  if (!extracted && !sniffed) return null

  return (
    <GlassButton
      variant="accent"
      onClick={onClick}
      title={extracted ? extracted.title : t('toolbar.mediaFound', { count: sniffed })}
    >
      <ArrowDownToLine size={14} />
      {extracted ? t('toolbar.download') : t('toolbar.mediaFound', { count: sniffed })}
    </GlassButton>
  )
}

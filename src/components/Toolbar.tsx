import { useTranslation } from 'react-i18next'
import {
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  House,
  Loader2,
  RotateCw,
  Settings as SettingsIcon,
  X,
} from 'lucide-react'
import { AddressBar } from './AddressBar'
import { GlassButton } from './GlassButton'
import { selectActiveCount, useStore } from '../store/useStore'

/**
 * Window chrome. On macOS the traffic lights are inset into this strip, so the
 * whole bar is a drag region with interactive children opted back out.
 */
export function Toolbar() {
  const { t } = useTranslation()
  const browser = useStore((s) => s.browser)
  const view = useStore((s) => s.view)
  const goHome = useStore((s) => s.goHome)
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
        // Leave room for the macOS traffic lights.
        padding: isMac ? '30px 12px 10px' : '10px 12px',
        borderInline: 'none',
        borderBlockStart: 'none',
        WebkitAppRegion: 'drag',
      } as React.CSSProperties}
    >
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
          disabled={view === 'home' || !browser.canGoBack}
          onClick={() => void window.downloadi.browser.back()}
        >
          <ChevronLeft size={16} />
        </GlassButton>

        <GlassButton
          icon
          aria-label={t('toolbar.forward')}
          title={t('toolbar.forward')}
          disabled={view === 'home' || !browser.canGoForward}
          onClick={() => void window.downloadi.browser.forward()}
        >
          <ChevronRight size={16} />
        </GlassButton>

        <GlassButton
          icon
          aria-label={browser.isLoading ? t('toolbar.stop') : t('toolbar.reload')}
          title={browser.isLoading ? t('toolbar.stop') : t('toolbar.reload')}
          disabled={view === 'home'}
          onClick={() =>
            browser.isLoading
              ? void window.downloadi.browser.stop()
              : void window.downloadi.browser.reload()
          }
        >
          {browser.isLoading ? <X size={15} /> : <RotateCw size={14} />}
        </GlassButton>

        <AddressBar />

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
 * Only appears once a probe has actually found something, so the toolbar stays
 * quiet on ordinary pages (plan §4.2 step 4).
 */
function DownloadTrigger({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  const probe = useStore((s) => s.probe)

  if (probe.status === 'probing') {
    return (
      <GlassButton icon disabled title={t('toolbar.probing')} aria-label={t('toolbar.probing')}>
        <Loader2 size={15} className="gspin" />
      </GlassButton>
    )
  }

  if (probe.status !== 'found' || !probe.result) return null

  return (
    <GlassButton variant="accent" onClick={onClick} title={probe.result.title}>
      <ArrowDownToLine size={14} />
      {t('toolbar.download')}
    </GlassButton>
  )
}

import { useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, X } from 'lucide-react'
import { BrowserSurface } from './components/BrowserSurface'
import { HomePage } from './components/HomePage'
import { DownloadsPopover } from './components/DownloadsPopover'
import { FormatPicker } from './components/FormatPicker'
import { GlassButton } from './components/GlassButton'
import { SettingsPanel } from './components/SettingsPanel'
import { Toolbar } from './components/Toolbar'
import { applyLanguage } from './i18n'
import { bindIpc, selectActiveProbe, selectView, useStore } from './store/useStore'

export default function App() {
  const init = useStore((s) => s.init)
  const ready = useStore((s) => s.ready)
  const settings = useStore((s) => s.settings)
  const isDark = useStore((s) => s.isDark)
  const view = useStore(selectView)
  const setDark = useStore((s) => s.setDark)

  useEffect(() => {
    const unbind = bindIpc()
    void init()
    return unbind
  }, [init])

  // Language + direction follow settings; glass.css does the RTL mirroring.
  const language = settings?.language
  useEffect(() => {
    if (language) applyLanguage(language)
  }, [language])

  // `theme: 'system'` needs the media query, since main only tells us on change.
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setDark(query.matches)
    query.addEventListener('change', sync)
    sync()
    return () => query.removeEventListener('change', sync)
  }, [setDark])

  const theme = settings?.theme ?? 'system'
  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', theme)
    root.classList.toggle('is-dark', theme === 'dark' || (theme === 'system' && isDark))
  }, [theme, isDark])

  if (!ready) return null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      <Toolbar />
      {view === 'home' ? <HomePage /> : <BrowserSurface />}
      <FormatPicker />
      <DownloadsPopover />
      <SettingsPanel />
      <ProbeErrorToast />
    </div>
  )
}

/**
 * Surfaces the actionable probe failures (login/age/geo) rather than failing
 * silently. `unsupported` is deliberately excluded — most pages have no video and
 * that is not an error worth interrupting for.
 */
function ProbeErrorToast() {
  const { t } = useTranslation()
  const probe = useStore(selectActiveProbe)
  const activeTabId = useStore((s) => s.activeTabId)
  const setProbe = useStore((s) => s.setProbe)
  const openOverlay = useStore((s) => s.openOverlay)

  const error = probe.status === 'error' ? probe.error : null
  const actionable = error && ['login-required', 'age-gated', 'binary-missing'].includes(error.reason)

  return (
    <AnimatePresence>
      {error && (
        <motion.div
          className="gpanel"
          style={{
            position: 'fixed',
            insetBlockEnd: 16,
            insetInlineStart: '50%',
            translate: '-50% 0',
            maxWidth: 460,
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            zIndex: 60,
          }}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        >
          <AlertTriangle size={16} style={{ color: 'rgb(var(--danger))', flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{t('errors.title')}</div>
            <div style={{ fontSize: 12, color: 'rgb(var(--ink-dim))', marginBlockStart: 2 }}>
              {error.message}
            </div>
            {actionable && (
              <GlassButton
                style={{ marginBlockStart: 8 }}
                onClick={() => {
                  setProbe(activeTabId, { ...probe, status: 'none', error: null })
                  void openOverlay('settings')
                }}
              >
                {t('errors.openSettings')}
              </GlassButton>
            )}
          </div>
          <GlassButton
            icon
            aria-label={t('errors.dismiss')}
            onClick={() => setProbe(activeTabId, { ...probe, status: 'none', error: null })}
          >
            <X size={13} />
          </GlassButton>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/**
 * Start page. Two ways in: browse a known site in the mini-browser, or paste a
 * share link for anything else. The paste flow probes the URL directly rather
 * than navigating to it, which is what makes SoundCloud-style links work without
 * loading a player page first.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, ArrowRight, Link2, Loader2 } from 'lucide-react'
import type { QualityOption } from '../../shared/types'
import { GlassButton } from './GlassButton'
import { HistoryList } from './HistoryList'
import { QualityMenu } from './QualityMenu'
import { SiteGrid, SiteTile } from './SiteTile'
import { SITES, siteForUrl } from '../lib/sites'
import { useStore } from '../store/useStore'

export function HomePage() {
  const { t } = useTranslation()
  const paste = useStore((s) => s.paste)
  const settings = useStore((s) => s.settings)
  const runPasteProbe = useStore((s) => s.runPasteProbe)
  const clearPaste = useStore((s) => s.clearPaste)
  const openSite = useStore((s) => s.openSite)
  const openOverlay = useStore((s) => s.openOverlay)
  const favorites = useStore((s) => s.favorites)
  const removeFavorite = useStore((s) => s.removeFavorite)

  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submit = () => {
    if (!value.trim() || paste.status === 'probing') return
    void runPasteProbe(value)
  }

  const start = async (option: QualityOption) => {
    const result = paste.result
    if (!result) return
    await window.downloadi.downloads.start({
      url: result.url,
      selector: option.selector,
      qualityLabel: option.label,
      kind: option.kind,
      title: result.title,
      thumbnail: result.thumbnail,
    })
    clearPaste()
    setValue('')
    void openOverlay('downloads')
  }

  const browse = SITES.filter((s) => s.group === 'browse')

  return (
    <div style={{ flex: 1, overflowY: 'auto', display: 'flex', justifyContent: 'center' }}>
      <div style={{ width: '100%', maxWidth: 720, padding: '46px 28px 40px' }}>
        <h1
          style={{
            margin: 0,
            fontSize: 26,
            fontWeight: 650,
            letterSpacing: -0.5,
            textAlign: 'center',
          }}
        >
          {t('home.title')}
        </h1>
        <p
          style={{
            margin: '8px 0 26px',
            fontSize: 13,
            color: 'rgb(var(--ink-dim))',
            textAlign: 'center',
          }}
        >
          {t('home.subtitle')}
        </p>

        {/* Paste field, with the quality dropdown floating beneath it. */}
        <div style={{ position: 'relative', marginBlockEnd: 34 }}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            style={{ display: 'flex', alignItems: 'center', gap: 8 }}
          >
            <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
              <span
                style={{
                  position: 'absolute',
                  insetInlineStart: 14,
                  display: 'flex',
                  color: 'rgb(var(--ink-faint))',
                  pointerEvents: 'none',
                }}
              >
                <Link2 size={16} />
              </span>
              <input
                ref={inputRef}
                className="gfield"
                style={{ height: 46, paddingInlineStart: 40, fontSize: 14, borderRadius: 'var(--glass-radius-lg)' }}
                placeholder={t('home.pastePlaceholder')}
                value={value}
                spellCheck={false}
                onChange={(e) => {
                  setValue(e.target.value)
                  if (paste.status !== 'idle') clearPaste()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') clearPaste()
                }}
              />
            </div>
            <GlassButton
              variant="accent"
              type="submit"
              aria-label={t('home.fetch')}
              title={t('home.fetch')}
              disabled={!value.trim() || paste.status === 'probing'}
              style={{ height: 46, width: 46, borderRadius: 'var(--glass-radius-lg)', padding: 0 }}
            >
              {paste.status === 'probing' ? (
                <Loader2 size={17} className="gspin" />
              ) : (
                <ArrowRight size={17} />
              )}
            </GlassButton>
          </form>

          <AnimatePresence>
            {paste.status === 'found' && paste.result && (
              <motion.div
                className="gpanel"
                style={{
                  position: 'absolute',
                  insetBlockStart: 'calc(100% + 8px)',
                  insetInline: 0,
                  maxHeight: 380,
                  display: 'flex',
                  flexDirection: 'column',
                  zIndex: 30,
                  transformOrigin: 'top center',
                }}
                initial={{ opacity: 0, scale: 0.97, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: -4 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              >
                <QualityMenu
                  compact
                  result={paste.result}
                  preferredId={settings?.defaultQuality ?? 'best'}
                  onStart={start}
                  onCancel={clearPaste}
                />
              </motion.div>
            )}

            {paste.status === 'error' && paste.error && (
              <motion.div
                className="gpanel"
                style={{
                  position: 'absolute',
                  insetBlockStart: 'calc(100% + 8px)',
                  insetInline: 0,
                  padding: '11px 13px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 9,
                  zIndex: 30,
                }}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
              >
                <AlertTriangle size={15} style={{ color: 'rgb(var(--danger))', flexShrink: 0, marginTop: 1 }} />
                <span style={{ fontSize: 12, color: 'rgb(var(--ink-dim))', flex: 1 }}>
                  {paste.error.message}
                </span>
                <GlassButton onClick={clearPaste}>{t('errors.dismiss')}</GlassButton>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {favorites.length > 0 && (
          <SiteGrid title={t('favorites.title')}>
            {favorites.map((favorite) => (
              <SiteTile
                key={favorite.id}
                site={siteForUrl(favorite.url, favorite.title)}
                label={favorite.title || favorite.host}
                removeLabel={t('favorites.remove')}
                onOpen={() => void openSite(favorite.url)}
                onRemove={() => void removeFavorite(favorite.id)}
              />
            ))}
          </SiteGrid>
        )}

        <SiteGrid
          title={t('home.browse')}
          hint={favorites.length === 0 ? t('favorites.hint') : undefined}
        >
          {browse.map((site) => (
            <SiteTile key={site.id} site={site} onOpen={(s) => void openSite(s.url)} />
          ))}
        </SiteGrid>

        <HistoryList />
      </div>
    </div>
  )
}

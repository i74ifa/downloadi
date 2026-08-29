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
import { QualityMenu } from './QualityMenu'
import { SiteMark } from './SiteIcons'
import { SITES, type Site } from '../lib/sites'
import { useStore } from '../store/useStore'

export function HomePage() {
  const { t } = useTranslation()
  const paste = useStore((s) => s.paste)
  const settings = useStore((s) => s.settings)
  const runPasteProbe = useStore((s) => s.runPasteProbe)
  const clearPaste = useStore((s) => s.clearPaste)
  const openSite = useStore((s) => s.openSite)
  const openOverlay = useStore((s) => s.openOverlay)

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
  const pasteSites = SITES.filter((s) => s.group === 'paste')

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

        <SiteGrid title={t('home.browse')} sites={browse} onOpen={(s) => void openSite(s.url)} />
        <SiteGrid
          title={t('home.pasteSites')}
          hint={t('home.pasteSitesHint')}
          sites={pasteSites}
          onOpen={(s) => void openSite(s.url)}
        />
      </div>
    </div>
  )
}

function SiteGrid({
  title,
  hint,
  sites,
  onOpen,
}: {
  title: string
  hint?: string
  sites: Site[]
  onOpen(site: Site): void
}) {
  return (
    <section style={{ marginBlockEnd: 28 }}>
      <h2
        style={{
          margin: '0 0 2px',
          fontSize: 11,
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
          color: 'rgb(var(--ink-faint))',
        }}
      >
        {title}
      </h2>
      {hint && (
        <p style={{ margin: '0 0 10px', fontSize: 11.5, color: 'rgb(var(--ink-faint))' }}>{hint}</p>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(86px, 1fr))',
          gap: 10,
          marginBlockStart: hint ? 0 : 10,
        }}
      >
        {sites.map((site) => (
          <SiteTile key={site.id} site={site} onOpen={onOpen} />
        ))}
      </div>
    </section>
  )
}

function SiteTile({ site, onOpen }: { site: Site; onOpen(site: Site): void }) {
  return (
    <motion.button
      type="button"
      onClick={() => onOpen(site)}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        padding: '14px 6px 11px',
        border: '1px solid var(--control-border)',
        borderRadius: 'var(--glass-radius-lg)',
        background: 'var(--control-bg)',
        backdropFilter: 'blur(14px) saturate(160%)',
        WebkitBackdropFilter: 'blur(14px) saturate(160%)',
        color: 'rgb(var(--ink))',
        font: 'inherit',
        cursor: 'default',
      }}
      title={site.url}
    >
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 42,
          height: 42,
          borderRadius: 13,
          background: `color-mix(in srgb, ${site.color} 16%, transparent)`,
        }}
      >
        <SiteMark site={site} />
      </span>
      <span style={{ fontSize: 11.5, fontWeight: 500, textAlign: 'center' }}>{site.name}</span>
    </motion.button>
  )
}

/**
 * "Recently visited" on the homepage. History itself lives in main, which also
 * expires it — this only renders what was pushed, opens a row in the mini-browser
 * and forgets individual rows on request.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Clock, X } from 'lucide-react'
import { GlassButton } from './GlassButton'
import { formatRelativeTime, prettyUrl } from '../lib/format'
import { siteForUrl } from '../lib/sites'
import { useStore } from '../store/useStore'

/** Enough to be useful at a glance; "show more" opens the rest of what main sent. */
const COLLAPSED = 8

export function HistoryList() {
  const { t, i18n } = useTranslation()
  const history = useStore((s) => s.history)
  const openSite = useStore((s) => s.openSite)
  const removeHistory = useStore((s) => s.removeHistory)
  const clearHistory = useStore((s) => s.clearHistory)
  const historyEnabled = useStore((s) => s.settings?.historyEnabled ?? true)
  const [expanded, setExpanded] = useState(false)

  // With recording off there is nothing to show and nothing that will arrive.
  if (!historyEnabled && history.length === 0) return null

  const rows = expanded ? history : history.slice(0, COLLAPSED)

  return (
    <section style={{ marginBlockEnd: 28 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBlockEnd: 8,
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: 11,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            color: 'rgb(var(--ink-faint))',
          }}
        >
          {t('history.title')}
        </h2>
        {history.length > 0 && (
          <GlassButton onClick={() => void clearHistory()}>{t('history.clear')}</GlassButton>
        )}
      </div>

      {history.length === 0 ? (
        <p style={{ margin: 0, fontSize: 11.5, color: 'rgb(var(--ink-faint))' }}>
          {t('history.empty')}
        </p>
      ) : (
        <div className="gpanel" style={{ padding: 4, overflow: 'hidden' }}>
          {rows.map((entry) => (
            <div
              key={entry.id}
              className="gmedia-row"
              // `.gmedia-row` is written for a button; the padding moves to the
              // inner one so the remove button sits outside the click target.
              style={{ display: 'flex', alignItems: 'center', padding: 0, paddingInlineEnd: 4 }}
            >
              <button
                type="button"
                onClick={() => void openSite(entry.url)}
                title={entry.url}
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '7px 8px',
                  border: 'none',
                  background: 'transparent',
                  color: 'rgb(var(--ink))',
                  font: 'inherit',
                  textAlign: 'start',
                  cursor: 'default',
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    width: 22,
                    height: 22,
                    borderRadius: 7,
                    fontSize: 10,
                    fontWeight: 700,
                    color: siteForUrl(entry.url).color,
                    background: `color-mix(in srgb, ${siteForUrl(entry.url).color} 16%, transparent)`,
                  }}
                >
                  {(entry.host || '?').slice(0, 1).toUpperCase()}
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 12.5,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {entry.title}
                  </span>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 11,
                      color: 'rgb(var(--ink-faint))',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      direction: 'ltr',
                      textAlign: 'start',
                    }}
                  >
                    {prettyUrl(entry.url)}
                  </span>
                </span>
                <span
                  style={{
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    color: 'rgb(var(--ink-faint))',
                  }}
                >
                  <Clock size={11} />
                  {formatRelativeTime(entry.lastVisitedAt, i18n.language)}
                </span>
              </button>
              <GlassButton
                icon
                aria-label={t('history.remove')}
                title={t('history.remove')}
                onClick={() => void removeHistory(entry.id)}
              >
                <X size={13} />
              </GlassButton>
            </div>
          ))}

          {history.length > COLLAPSED && (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '6px 0 4px' }}>
              <GlassButton onClick={() => setExpanded((v) => !v)}>
                {expanded
                  ? t('history.showLess')
                  : t('history.showMore', { count: history.length - COLLAPSED })}
              </GlassButton>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

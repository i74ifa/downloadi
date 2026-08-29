/**
 * The quality list itself, without any positioning. Shared so the header popover
 * and the homepage's paste-link dropdown stay visually identical — the header is
 * the reference the homepage is meant to match.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Music, Video } from 'lucide-react'
import type { ProbeSuccess, QualityOption } from '../../shared/types'
import { formatBytes, formatDuration } from '../lib/format'
import { GlassButton } from './GlassButton'

interface Props {
  result: ProbeSuccess
  onStart(option: QualityOption): void
  onCancel(): void
  /** Preset from settings, pre-highlighted when the list opens. */
  preferredId?: string
  compact?: boolean
}

export function QualityMenu({ result, onStart, onCancel, preferredId = 'best', compact = false }: Props) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)

  // Re-seed the highlight whenever a different video is loaded into the menu.
  useEffect(() => {
    const match = result.qualities.find((q) => q.id === preferredId) ?? result.qualities[0]
    setSelected(match?.id ?? null)
  }, [result, preferredId])

  return (
    <>
      <div
        style={{
          display: 'flex',
          gap: 12,
          padding: compact ? '12px 12px' : 14,
          borderBlockEnd: '1px solid var(--hairline)',
        }}
      >
        {result.thumbnail && (
          <img
            src={result.thumbnail}
            alt=""
            style={{
              width: compact ? 88 : 108,
              height: compact ? 50 : 61,
              objectFit: 'cover',
              borderRadius: 'var(--glass-radius-sm)',
              flexShrink: 0,
              background: 'rgb(var(--ink) / 0.08)',
            }}
          />
        )}
        <div style={{ minWidth: 0, alignSelf: 'center' }}>
          <div
            style={{
              fontSize: 13,
              fontWeight: 600,
              lineHeight: 1.35,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
            title={result.title}
          >
            {result.title}
          </div>
          <div style={{ fontSize: 11, color: 'rgb(var(--ink-dim))', marginBlockStart: 4 }}>
            {[result.uploader, result.duration ? formatDuration(result.duration) : null]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      </div>

      <div style={{ overflowY: 'auto', padding: 6, flex: 1, minHeight: 0 }}>
        {result.qualities.map((option) => {
          const isSelected = option.id === selected
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setSelected(option.id)}
              onDoubleClick={() => onStart(option)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                width: '100%',
                padding: '8px 10px',
                border: 'none',
                borderRadius: 'var(--glass-radius)',
                background: isSelected ? 'rgb(var(--accent) / 0.16)' : 'transparent',
                color: 'rgb(var(--ink))',
                font: 'inherit',
                textAlign: 'start',
                cursor: 'default',
              }}
            >
              <span style={{ display: 'flex', color: 'rgb(var(--ink-dim))' }}>
                {option.kind === 'audio' ? <Music size={15} /> : <Video size={15} />}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 500 }}>{option.label}</span>
                {option.detail && (
                  <span style={{ display: 'block', fontSize: 11, color: 'rgb(var(--ink-dim))' }}>
                    {option.detail}
                  </span>
                )}
              </span>
              <span style={{ fontSize: 11, color: 'rgb(var(--ink-dim))', whiteSpace: 'nowrap' }}>
                {option.filesize ? `${option.approximate ? '≈ ' : ''}${formatBytes(option.filesize)}` : ''}
              </span>
              {isSelected && <Check size={15} style={{ color: 'rgb(var(--accent))' }} />}
            </button>
          )
        })}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 8,
          padding: 12,
          borderBlockStart: '1px solid var(--hairline)',
        }}
      >
        <GlassButton onClick={onCancel}>{t('formats.cancel')}</GlassButton>
        <GlassButton
          variant="accent"
          disabled={!selected}
          onClick={() => {
            const option = result.qualities.find((q) => q.id === selected)
            if (option) onStart(option)
          }}
        >
          {t('formats.start')}
        </GlassButton>
      </div>
    </>
  )
}

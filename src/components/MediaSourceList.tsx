import { useTranslation } from 'react-i18next'
import { AudioLines, ChevronRight, Film, Radio } from 'lucide-react'
import type { MediaKind, SniffedMedia } from '../../shared/types'
import { formatBytes } from '../lib/format'

const ICONS: Record<MediaKind, typeof Film> = {
  hls: Radio,
  dash: Radio,
  progressive: Film,
  audio: AudioLines,
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.slice(0, 40)
  }
}

/**
 * The list of media the network sniffer saw on the page — the answer to "is
 * there one video here or several". Picking a row probes just that URL and
 * hands the result to the ordinary `QualityMenu`.
 */
export function MediaSourceList({
  media,
  onPick,
  busyId,
}: {
  media: SniffedMedia[]
  onPick(item: SniffedMedia): void
  busyId: string | null
}) {
  const { t } = useTranslation()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', padding: 6, gap: 2 }}>
      {media.map((item, index) => {
        const Icon = ICONS[item.kind]
        const size = item.contentLength !== null ? formatBytes(item.contentLength) : null
        const detail = [t(`formats.kind.${item.kind}`), size, hostOf(item.url)]
          .filter(Boolean)
          .join(' · ')

        return (
          <button
            key={item.id}
            className="gmedia-row"
            disabled={busyId !== null}
            onClick={() => onPick(item)}
            aria-busy={busyId === item.id}
          >
            <Icon size={15} style={{ flexShrink: 0, opacity: 0.75 }} />
            <span style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>
              <span
                style={{
                  display: 'block',
                  fontSize: 12.5,
                  fontWeight: 500,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {t('formats.source', { index: index + 1 })}
              </span>
              <span
                style={{
                  display: 'block',
                  fontSize: 11,
                  color: 'rgb(var(--ink-dim))',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {detail}
              </span>
            </span>
            {busyId === item.id ? (
              <span className="gspin" style={{ flexShrink: 0, fontSize: 11 }}>
                ⋯
              </span>
            ) : (
              // Mirrors for RTL: the chevron must point the way the list reads.
              <ChevronRight size={14} style={{ flexShrink: 0, opacity: 0.5 }} className="gchevron" />
            )}
          </button>
        )
      })}
    </div>
  )
}

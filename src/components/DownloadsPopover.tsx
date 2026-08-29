import { useTranslation } from 'react-i18next'
import { FolderOpen, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react'
import type { DownloadItem } from '../../shared/types'
import { formatBytes, formatEta, formatSpeed } from '../lib/format'
import { GlassButton } from './GlassButton'
import { Popover, PopoverHeader } from './Popover'
import { useStore } from '../store/useStore'

export function DownloadsPopover() {
  const { t } = useTranslation()
  const overlay = useStore((s) => s.overlay)
  const closeOverlay = useStore((s) => s.closeOverlay)
  const downloads = useStore((s) => s.downloads)
  const setDownloads = useStore((s) => s.setDownloads)

  const hasFinished = downloads.some(
    (d) => d.status === 'completed' || d.status === 'error' || d.status === 'canceled',
  )

  return (
    <Popover open={overlay === 'downloads'} onClose={() => void closeOverlay()} width={400} offsetEnd={48}>
      <PopoverHeader
        title={t('downloads.title')}
        actions={
          hasFinished ? (
            <GlassButton
              onClick={async () => {
                await window.downloadi.downloads.clearFinished()
                setDownloads(await window.downloadi.downloads.list())
              }}
            >
              {t('downloads.clear')}
            </GlassButton>
          ) : undefined
        }
      />

      {downloads.length === 0 ? (
        <div style={{ padding: '36px 20px', textAlign: 'center' }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 500 }}>{t('downloads.empty')}</p>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'rgb(var(--ink-dim))' }}>
            {t('downloads.emptyHint')}
          </p>
        </div>
      ) : (
        <div style={{ overflowY: 'auto', padding: 6 }}>
          {downloads.map((item) => (
            <DownloadRow key={item.id} item={item} />
          ))}
        </div>
      )}
    </Popover>
  )
}

function DownloadRow({ item }: { item: DownloadItem }) {
  const { t } = useTranslation()
  const patchDownload = useStore((s) => s.patchDownload)
  const setDownloads = useStore((s) => s.setDownloads)

  const active = item.status === 'downloading' || item.status === 'processing'
  const indeterminate = item.status === 'processing' || (active && item.totalBytes === null)

  const subtitle = () => {
    if (item.status === 'error') return item.error ?? t('downloads.status.error')
    if (item.status === 'downloading') {
      const size =
        item.totalBytes !== null
          ? `${formatBytes(item.downloadedBytes)} ${t('downloads.of')} ${formatBytes(item.totalBytes)}`
          : formatBytes(item.downloadedBytes)
      return `${size} · ${formatSpeed(item.speedBps)} · ${formatEta(item.etaSec)}`
    }
    if (item.status === 'completed') {
      return `${t('downloads.status.completed')} · ${item.qualityLabel}`
    }
    return `${t(`downloads.status.${item.status}`)} · ${item.qualityLabel}`
  }

  const refresh = async () => setDownloads(await window.downloadi.downloads.list())

  return (
    <div style={{ display: 'flex', gap: 10, padding: '9px 10px', alignItems: 'center' }}>
      <div
        style={{
          width: 52,
          height: 30,
          flexShrink: 0,
          borderRadius: 6,
          overflow: 'hidden',
          background: 'rgb(var(--ink) / 0.08)',
        }}
      >
        {item.thumbnail && (
          <img src={item.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        )}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 12.5,
            fontWeight: 500,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={item.title}
        >
          {item.title}
        </div>

        {(active || item.status === 'queued' || item.status === 'paused') && (
          <div
            className={`gprogress${indeterminate ? ' gprogress--indeterminate' : ''}`}
            style={{ marginBlock: '5px 4px' }}
          >
            <div className="gprogress__fill" style={{ inlineSize: `${item.percent}%` }} />
          </div>
        )}

        <div
          style={{
            fontSize: 11,
            color: item.status === 'error' ? 'rgb(var(--danger))' : 'rgb(var(--ink-dim))',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={item.status === 'error' ? item.error ?? '' : undefined}
        >
          {subtitle()}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
        {active && (
          <>
            <GlassButton
              icon
              title={t('downloads.pause')}
              aria-label={t('downloads.pause')}
              onClick={async () => {
                await window.downloadi.downloads.pause(item.id)
                patchDownload(item.id, { status: 'paused' })
              }}
            >
              <Pause size={13} />
            </GlassButton>
            <GlassButton
              icon
              title={t('downloads.cancel')}
              aria-label={t('downloads.cancel')}
              onClick={() => void window.downloadi.downloads.cancel(item.id)}
            >
              <X size={14} />
            </GlassButton>
          </>
        )}

        {item.status === 'paused' && (
          <GlassButton
            icon
            title={t('downloads.resume')}
            aria-label={t('downloads.resume')}
            onClick={() => void window.downloadi.downloads.resume(item.id)}
          >
            <Play size={13} />
          </GlassButton>
        )}

        {(item.status === 'error' || item.status === 'canceled') && (
          <GlassButton
            icon
            title={t('downloads.retry')}
            aria-label={t('downloads.retry')}
            onClick={() => void window.downloadi.downloads.retry(item.id)}
          >
            <RotateCcw size={13} />
          </GlassButton>
        )}

        {item.status === 'completed' && (
          <GlassButton
            icon
            title={t('downloads.reveal')}
            aria-label={t('downloads.reveal')}
            onClick={() => void window.downloadi.downloads.reveal(item.id)}
          >
            <FolderOpen size={13} />
          </GlassButton>
        )}

        {!active && (
          <GlassButton
            icon
            title={t('downloads.remove')}
            aria-label={t('downloads.remove')}
            onClick={async () => {
              await window.downloadi.downloads.remove(item.id)
              await refresh()
            }}
          >
            <Trash2 size={13} />
          </GlassButton>
        )}
      </div>
    </div>
  )
}

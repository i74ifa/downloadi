import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronLeft } from 'lucide-react'
import type { ProbeSuccess, QualityOption, SniffedMedia } from '../../shared/types'
import { GlassButton } from './GlassButton'
import { MediaSourceList } from './MediaSourceList'
import { Popover, PopoverHeader } from './Popover'
import { QualityMenu } from './QualityMenu'
import { selectActiveProbe, useStore } from '../store/useStore'

/**
 * Header popover for whatever the current page offers. Two sources feed it:
 *
 * - the extractor probe of the page URL (`probe.result`), and
 * - media the network sniffer saw the page fetch (`probe.media`).
 *
 * When only one has anything, that is what shows. When both do, the extractor's
 * qualities lead and the sniffed URLs sit under a disclosure — the extractor
 * knows titles, durations and a real quality ladder, so it is the better answer
 * whenever it has one.
 */
export function FormatPicker() {
  const { t } = useTranslation()
  const overlay = useStore((s) => s.overlay)
  const closeOverlay = useStore((s) => s.closeOverlay)
  const probe = useStore(selectActiveProbe)
  const settings = useStore((s) => s.settings)
  const openOverlay = useStore((s) => s.openOverlay)
  const activeTabId = useStore((s) => s.activeTabId)

  /** The sniffed source the user drilled into, if any. */
  const [picked, setPicked] = useState<SniffedMedia | null>(null)
  const [pickedResult, setPickedResult] = useState<ProbeSuccess | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showOthers, setShowOthers] = useState(false)

  const open = overlay === 'formats'
  const extracted = probe.result
  const media = probe.media

  // Reopening on a different page must not show the previous page's drill-down.
  useEffect(() => {
    if (!open) {
      setPicked(null)
      setPickedResult(null)
      setError(null)
      setShowOthers(false)
    }
  }, [open])

  if (!extracted && media.length === 0) return null

  const pick = async (item: SniffedMedia) => {
    setBusyId(item.id)
    setError(null)
    try {
      const response = await window.downloadi.media.probe(activeTabId, item.id)
      if (response.ok) {
        setPicked(item)
        setPickedResult(response)
      } else if (response.reason !== 'canceled') {
        setError(response.message)
      }
    } finally {
      setBusyId(null)
    }
  }

  const startExtracted = async (option: QualityOption) => {
    if (!extracted) return
    await window.downloadi.downloads.start({
      url: extracted.url,
      selector: option.selector,
      qualityLabel: option.label,
      kind: option.kind,
      title: extracted.title,
      thumbnail: extracted.thumbnail,
    })
    await closeOverlay()
    void openOverlay('downloads')
  }

  // Sniffed downloads go through their own channel so main can re-export the
  // page's cookies at start time rather than trusting anything from here.
  const startSniffed = async (option: QualityOption) => {
    if (!picked) return
    await window.downloadi.media.download(activeTabId, picked.id, option)
    await closeOverlay()
    void openOverlay('downloads')
  }

  const back = () => {
    setPicked(null)
    setPickedResult(null)
  }

  const showingSniffed = picked !== null && pickedResult !== null
  const title = showingSniffed
    ? t('formats.mediaTitle')
    : extracted
      ? t('formats.title')
      : t('formats.mediaTitle')

  return (
    <Popover open={open} onClose={() => void closeOverlay()} width={420} offsetEnd={92}>
      <PopoverHeader
        title={title}
        actions={
          showingSniffed && media.length > 1 ? (
            <GlassButton icon aria-label={t('formats.back')} title={t('formats.back')} onClick={back}>
              <ChevronLeft size={14} className="gchevron" />
            </GlassButton>
          ) : undefined
        }
      />

      {error && (
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
            padding: '10px 14px',
            fontSize: 12,
            color: 'rgb(var(--ink-dim))',
          }}
        >
          <AlertTriangle size={14} style={{ color: 'rgb(var(--danger))', flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      {showingSniffed ? (
        <QualityMenu
          result={pickedResult}
          preferredId={settings?.defaultQuality ?? 'best'}
          onStart={startSniffed}
          onCancel={() => void closeOverlay()}
        />
      ) : extracted ? (
        <>
          <QualityMenu
            result={extracted}
            preferredId={settings?.defaultQuality ?? 'best'}
            onStart={startExtracted}
            onCancel={() => void closeOverlay()}
          />
          {media.length > 0 && (
            <div style={{ borderBlockStart: '1px solid var(--hairline)' }}>
              <button className="gdisclosure" onClick={() => setShowOthers((v) => !v)}>
                {t('formats.otherMedia', { count: media.length })}
              </button>
              {showOthers && <MediaSourceList media={media} onPick={pick} busyId={busyId} />}
            </div>
          )}
        </>
      ) : (
        <MediaSourceList media={media} onPick={pick} busyId={busyId} />
      )}
    </Popover>
  )
}

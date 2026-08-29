import { useTranslation } from 'react-i18next'
import type { QualityOption } from '../../shared/types'
import { Popover, PopoverHeader } from './Popover'
import { QualityMenu } from './QualityMenu'
import { useStore } from '../store/useStore'

/** Header popover, driven by the automatic probe of the currently-open page. */
export function FormatPicker() {
  const { t } = useTranslation()
  const overlay = useStore((s) => s.overlay)
  const closeOverlay = useStore((s) => s.closeOverlay)
  const probe = useStore((s) => s.probe)
  const settings = useStore((s) => s.settings)
  const openOverlay = useStore((s) => s.openOverlay)

  const result = probe.result
  if (!result) return null

  const start = async (option: QualityOption) => {
    await window.downloadi.downloads.start({
      url: result.url,
      selector: option.selector,
      qualityLabel: option.label,
      kind: option.kind,
      title: result.title,
      thumbnail: result.thumbnail,
    })
    await closeOverlay()
    void openOverlay('downloads')
  }

  return (
    <Popover open={overlay === 'formats'} onClose={() => void closeOverlay()} width={420} offsetEnd={92}>
      <PopoverHeader title={t('formats.title')} />
      <QualityMenu
        result={result}
        preferredId={settings?.defaultQuality ?? 'best'}
        onStart={start}
        onCancel={() => void closeOverlay()}
      />
    </Popover>
  )
}

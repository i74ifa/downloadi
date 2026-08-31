import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe, Loader2, Plus, X } from 'lucide-react'
import { GlassButton } from './GlassButton'
import { selectActiveProbe, useStore } from '../store/useStore'
import type { TabSummary } from '../../shared/types'

/**
 * Safari-style tab strip, rendered as the first row of the toolbar's column flex.
 * On macOS it is indented past the traffic lights so it shares their band.
 *
 * Tabs are entirely main-process state: this only renders what `IPC.tabsState`
 * pushed and calls back through the narrow tab API.
 */
export function TabStrip() {
  const { t } = useTranslation()
  const tabs = useStore((s) => s.tabs)
  const activeTabId = useStore((s) => s.activeTabId)
  const newTab = useStore((s) => s.newTab)
  const isMac = navigator.userAgent.includes('Mac')

  return (
    <div
      style={
        {
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          // Deliberately a *physical* padding, the one place in this codebase
          // that is correct: macOS keeps its traffic lights on the physical left
          // regardless of text direction, so `padding-inline-start` would move
          // the clearance to the right under `dir="rtl"` and let the tabs run
          // straight under the window buttons.
          paddingLeft: isMac ? 78 : 0,
          minWidth: 0,
          WebkitAppRegion: 'no-drag',
        } as React.CSSProperties
      }
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0, overflow: 'hidden' }}>
        {tabs.map((tab) => (
          <Tab key={tab.id} tab={tab} active={tab.id === activeTabId} single={tabs.length === 1} />
        ))}
      </div>
      <GlassButton
        icon
        aria-label={t('tabs.new')}
        title={t('tabs.new')}
        onClick={() => void newTab()}
        style={{ flexShrink: 0, height: 26, minWidth: 26, width: 26 }}
      >
        <Plus size={14} />
      </GlassButton>
    </div>
  )
}

function Tab({ tab, active, single }: { tab: TabSummary; active: boolean; single: boolean }) {
  const { t } = useTranslation()
  const activateTab = useStore((s) => s.activateTab)
  const closeTab = useStore((s) => s.closeTab)
  // Only the active tab's probe is in view; other tabs use their summary flags.
  const activeProbe = useStore(selectActiveProbe)
  const [hover, setHover] = useState(false)

  const mediaCount = active ? activeProbe.media.length : tab.mediaCount
  const hasMedia = tab.probeStatus === 'found' || mediaCount > 0
  const title = tab.home ? t('tabs.startPage') : tab.title || tab.url || t('tabs.untitled')

  return (
    <div
      role="tab"
      aria-selected={active}
      title={title}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={() => void activateTab(tab.id)}
      onAuxClick={(e) => {
        // Middle-click closes, as in every other browser.
        if (e.button === 1) void closeTab(tab.id)
      }}
      className={active ? 'gtab gtab-active' : 'gtab'}
    >
      <span style={{ display: 'flex', flexShrink: 0, width: 14, height: 14, alignItems: 'center' }}>
        {tab.isLoading ? (
          <Loader2 size={12} className="gspin" />
        ) : tab.favicon ? (
          <img
            src={tab.favicon}
            alt=""
            width={14}
            height={14}
            style={{ borderRadius: 3 }}
            // A favicon that 404s must not leave a broken-image glyph behind.
            onError={(e) => {
              e.currentTarget.style.visibility = 'hidden'
            }}
          />
        ) : (
          <Globe size={12} style={{ opacity: 0.6 }} />
        )}
      </span>

      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontSize: 12,
        }}
      >
        {title}
      </span>

      {hasMedia && <span className="gtab-dot" aria-label={t('tabs.mediaFound')} />}

      {/* Keep the last tab un-closable so the window can never end up empty. */}
      {!single && (hover || active) && (
        <button
          className="gtab-close"
          aria-label={t('tabs.close')}
          onClick={(e) => {
            e.stopPropagation()
            void closeTab(tab.id)
          }}
        >
          <X size={11} />
        </button>
      )}
    </div>
  )
}

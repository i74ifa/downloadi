import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Folder, XCircle } from 'lucide-react'
import type { AppInfo, Settings, YtdlpUpdateStatus } from '../../shared/types'
import { SEARCH_ENGINES } from '../../shared/searchEngines'
import { GlassButton } from './GlassButton'
import { Popover, PopoverHeader } from './Popover'
import { useStore } from '../store/useStore'

export function SettingsPanel() {
  const { t } = useTranslation()
  const overlay = useStore((s) => s.overlay)
  const closeOverlay = useStore((s) => s.closeOverlay)
  const settings = useStore((s) => s.settings)
  const patchSettings = useStore((s) => s.patchSettings)
  const [info, setInfo] = useState<AppInfo | null>(null)

  const open = overlay === 'settings'

  useEffect(() => {
    if (!open) return
    void window.downloadi.app.info().then(setInfo)
  }, [open])

  if (!settings) return null

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    void patchSettings({ [key]: value } as Partial<Settings>)

  return (
    <Popover open={open} onClose={() => void closeOverlay()} width={440} offsetEnd={12}>
      <PopoverHeader
        title={t('settings.title')}
        actions={<GlassButton onClick={() => void closeOverlay()}>{t('settings.close')}</GlassButton>}
      />

      <div style={{ overflowY: 'auto', padding: '4px 14px 14px' }}>
        <Section title={t('settings.general')}>
          <Row label={t('settings.downloadFolder')}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
              <span
                style={{
                  fontSize: 12,
                  color: 'rgb(var(--ink-dim))',
                  direction: 'ltr',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  maxWidth: 150,
                }}
                title={settings.downloadDir}
              >
                {settings.downloadDir}
              </span>
              <GlassButton
                icon
                title={t('settings.change')}
                onClick={() => void window.downloadi.settings.pickDownloadDir()}
              >
                <Folder size={13} />
              </GlassButton>
            </div>
          </Row>

          <Row label={t('settings.defaultQuality')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.defaultQuality}
              onChange={(e) => update('defaultQuality', e.target.value as Settings['defaultQuality'])}
            >
              <option value="best">{t('formats.bestAvailable')}</option>
              <option value="2160">2160p (4K)</option>
              <option value="1440">1440p</option>
              <option value="1080">1080p</option>
              <option value="720">720p</option>
              <option value="480">480p</option>
              <option value="audio">{t('formats.audioOnly')}</option>
            </select>
          </Row>

          <Toggle
            label={t('settings.alwaysAsk')}
            checked={settings.alwaysAsk}
            onChange={(v) => update('alwaysAsk', v)}
          />

          <Row label={t('settings.container')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.container}
              onChange={(e) => update('container', e.target.value as Settings['container'])}
            >
              <option value="mp4">MP4</option>
              <option value="mkv">MKV</option>
            </select>
          </Row>

          <Row label={t('settings.audioFormat')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.audioFormat}
              onChange={(e) => update('audioFormat', e.target.value as Settings['audioFormat'])}
            >
              <option value="m4a">M4A</option>
              <option value="mp3">MP3</option>
              <option value="opus">Opus</option>
            </select>
          </Row>

          <Row label={t('settings.searchEngine')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.searchEngine}
              onChange={(e) => update('searchEngine', e.target.value as Settings['searchEngine'])}
            >
              {SEARCH_ENGINES.map((engine) => (
                <option key={engine.id} value={engine.id}>
                  {engine.name}
                </option>
              ))}
              <option value="custom">{t('settings.searchEngineCustom')}</option>
            </select>
          </Row>

          {settings.searchEngine === 'custom' && (
            <Row label={t('settings.searchTemplate')} hint={t('settings.searchTemplateHint')}>
              <input
                className="gfield"
                style={{ width: 170, direction: 'ltr' }}
                placeholder="https://example.com/search?q=%s"
                value={settings.searchEngineCustom}
                onChange={(e) => update('searchEngineCustom', e.target.value)}
              />
            </Row>
          )}

          <Row label={t('settings.language')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.language}
              onChange={(e) => update('language', e.target.value as Settings['language'])}
            >
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </Row>

          <Row label={t('settings.theme')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.theme}
              onChange={(e) => update('theme', e.target.value as Settings['theme'])}
            >
              <option value="system">{t('settings.themeSystem')}</option>
              <option value="light">{t('settings.themeLight')}</option>
              <option value="dark">{t('settings.themeDark')}</option>
            </select>
          </Row>

          <Toggle
            label={t('settings.notifications')}
            checked={settings.notifications}
            onChange={(v) => update('notifications', v)}
          />
          <Toggle
            label={t('settings.subtitles')}
            checked={settings.downloadSubtitles}
            onChange={(v) => update('downloadSubtitles', v)}
          />
        </Section>

        <Section title={t('settings.history')}>
          <Toggle
            label={t('settings.historyEnabled')}
            checked={settings.historyEnabled}
            onChange={(v) => update('historyEnabled', v)}
          />

          <Row label={t('settings.historyRetention')} hint={t('settings.historyRetentionHint')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={String(settings.historyRetentionDays)}
              onChange={(e) => update('historyRetentionDays', Number(e.target.value))}
            >
              <option value="1">{t('settings.retentionDays', { count: 1 })}</option>
              <option value="7">{t('settings.retentionDays', { count: 7 })}</option>
              <option value="30">{t('settings.retentionDays', { count: 30 })}</option>
              <option value="90">{t('settings.retentionDays', { count: 90 })}</option>
              <option value="365">{t('settings.retentionDays', { count: 365 })}</option>
              <option value="0">{t('settings.retentionForever')}</option>
            </select>
          </Row>

          <ClearHistoryRow />
        </Section>

        <Section title={t('settings.advanced')}>
          <Row label={t('settings.maxConcurrent')}>
            <input
              className="gfield"
              style={{ width: 70 }}
              type="number"
              min={1}
              max={10}
              value={settings.maxConcurrent}
              onChange={(e) => update('maxConcurrent', Number(e.target.value))}
            />
          </Row>

          <Toggle
            label={t('settings.useAria2')}
            checked={settings.useAria2}
            onChange={(v) => update('useAria2', v)}
          />

          <Row label={t('settings.connections')} hint={t('settings.connectionsHint')}>
            <input
              className="gfield"
              style={{ width: 70 }}
              type="number"
              min={1}
              max={16}
              value={settings.connectionsPerDownload}
              onChange={(e) => update('connectionsPerDownload', Number(e.target.value))}
            />
          </Row>

          <Row label={t('settings.cookies')} hint={t('settings.cookiesHint')}>
            <select
              className="gfield"
              style={{ width: 150 }}
              value={settings.cookiesFromBrowser}
              onChange={(e) =>
                update('cookiesFromBrowser', e.target.value as Settings['cookiesFromBrowser'])
              }
            >
              <option value="">{t('settings.cookiesNone')}</option>
              <option value="chrome">Chrome</option>
              <option value="safari">Safari</option>
              <option value="firefox">Firefox</option>
              <option value="edge">Edge</option>
              <option value="brave">Brave</option>
            </select>
          </Row>

          <Row label={t('settings.proxy')}>
            <input
              className="gfield"
              style={{ width: 170, direction: 'ltr' }}
              placeholder={t('settings.proxyPlaceholder')}
              value={settings.proxy}
              onChange={(e) => update('proxy', e.target.value)}
            />
          </Row>
        </Section>

        <Section title={t('settings.engines')}>
          {info?.binaries.map((binary) => (
            <div
              key={binary.name}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', fontSize: 12 }}
            >
              {binary.available ? (
                <CheckCircle2 size={14} style={{ color: 'rgb(var(--success))', flexShrink: 0 }} />
              ) : (
                <XCircle size={14} style={{ color: 'rgb(var(--danger))', flexShrink: 0 }} />
              )}
              <span style={{ fontWeight: 500, minWidth: 58 }}>{binary.name}</span>
              <span
                style={{
                  color: 'rgb(var(--ink-dim))',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
                title={binary.path ?? undefined}
              >
                {binary.available
                  ? `${binary.version ?? ''}${binary.fromSystem ? ` (${t('settings.systemPath')})` : ''}`
                  : t('settings.notInstalled')}
              </span>
            </div>
          ))}
          <YtdlpUpdater />
        </Section>
      </div>
    </Popover>
  )
}

/**
 * The same clear the homepage offers, repeated here because Settings is where a
 * user goes looking for it once the homepage list is already long.
 */
function ClearHistoryRow() {
  const { t } = useTranslation()
  const count = useStore((s) => s.history.length)
  const clearHistory = useStore((s) => s.clearHistory)

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        paddingBlock: 5,
      }}
    >
      <span style={{ fontSize: 12.5, color: 'rgb(var(--ink-dim))' }}>
        {t('settings.historyCount', { count })}
      </span>
      <GlassButton variant="danger" disabled={count === 0} onClick={() => void clearHistory()}>
        {t('history.clear')}
      </GlassButton>
    </div>
  )
}

function YtdlpUpdater() {
  const { t } = useTranslation()
  const [status, setStatus] = useState<YtdlpUpdateStatus | null>(null)
  const [busy, setBusy] = useState<'check' | 'apply' | null>(null)

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBlockStart: 10 }}>
      <GlassButton
        disabled={busy !== null}
        onClick={async () => {
          setBusy('check')
          setStatus(await window.downloadi.ytdlp.checkUpdate())
          setBusy(null)
        }}
      >
        {busy === 'check' ? t('settings.checking') : t('settings.checkUpdate')}
      </GlassButton>

      {status?.updateAvailable && (
        <GlassButton
          variant="accent"
          disabled={busy !== null}
          onClick={async () => {
            setBusy('apply')
            await window.downloadi.ytdlp.applyUpdate()
            setStatus(await window.downloadi.ytdlp.checkUpdate())
            setBusy(null)
          }}
        >
          {busy === 'apply' ? t('settings.updating') : t('settings.update')}
        </GlassButton>
      )}

      <span style={{ fontSize: 11.5, color: 'rgb(var(--ink-dim))' }}>
        {status?.message ??
          (status?.updateAvailable
            ? t('settings.updateAvailable', { version: status.latest })
            : status
              ? t('settings.upToDate')
              : '')}
      </span>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ paddingBlock: 10 }}>
      <h3
        style={{
          margin: '0 0 6px',
          fontSize: 11,
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
          color: 'rgb(var(--ink-faint))',
        }}
      >
        {title}
      </h3>
      {children}
    </section>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ paddingBlock: 5 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ fontSize: 12.5 }}>{label}</span>
        {children}
      </div>
      {hint && (
        <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgb(var(--ink-faint))', maxWidth: 300 }}>
          {hint}
        </p>
      )}
    </div>
  )
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        paddingBlock: 5,
        fontSize: 12.5,
        cursor: 'default',
      }}
    >
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

import { app, nativeTheme } from 'electron'
import Store from 'electron-store'
import type { Settings } from '../../shared/types'
import log from '../log'

export const DEFAULT_SETTINGS: Settings = {
  downloadDir: app.getPath('downloads'),
  defaultQuality: 'best',
  alwaysAsk: true,
  container: 'mp4',
  audioFormat: 'm4a',
  maxConcurrent: 3,
  connectionsPerDownload: 16,
  useAria2: true,
  downloadSubtitles: false,
  subtitleLanguages: 'en',
  embedThumbnail: false,
  notifications: true,
  language: 'en',
  theme: 'system',
  cookiesFromBrowser: '',
  proxy: '',
}

const store = new Store<Settings>({
  name: 'settings',
  defaults: DEFAULT_SETTINGS,
  clearInvalidConfig: true,
})

type Listener = (settings: Settings) => void
const listeners = new Set<Listener>()

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/** Guards against out-of-range values arriving from a stale config file or the UI. */
function sanitize(input: Settings): Settings {
  return {
    ...input,
    maxConcurrent: clampInt(input.maxConcurrent, 1, 10, DEFAULT_SETTINGS.maxConcurrent),
    connectionsPerDownload: clampInt(
      input.connectionsPerDownload,
      1,
      16,
      DEFAULT_SETTINGS.connectionsPerDownload,
    ),
    downloadDir: input.downloadDir || DEFAULT_SETTINGS.downloadDir,
  }
}

export function getSettings(): Settings {
  return sanitize({ ...DEFAULT_SETTINGS, ...(store.store as Settings) })
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = sanitize({ ...getSettings(), ...patch })
  store.set(next)
  if (patch.theme) nativeTheme.themeSource = next.theme
  log.info('[settings] updated:', Object.keys(patch).join(', '))
  for (const listener of listeners) listener(next)
  return next
}

export function onSettingsChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Applies persisted settings that affect native state at startup. */
export function applyStartupSettings(): Settings {
  const settings = getSettings()
  nativeTheme.themeSource = settings.theme
  return settings
}

export const settingsFilePath = store.path

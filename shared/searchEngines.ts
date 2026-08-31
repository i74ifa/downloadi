/**
 * Search-engine catalog, shared by main (which resolves a typed query into a URL)
 * and the renderer (which lists the engines in Settings). Kept out of `types.ts`
 * so that file stays a pure contract.
 */

export type SearchEngineId =
  | 'duckduckgo'
  | 'google'
  | 'bing'
  | 'brave'
  | 'startpage'
  | 'yandex'
  | 'youtube'
  | 'custom'

export interface SearchEngine {
  id: SearchEngineId
  name: string
  /** `%s` is replaced with the URL-encoded query. */
  template: string
}

/** `custom` is deliberately absent: its template comes from settings. */
export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'duckduckgo', name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=%s' },
  { id: 'google', name: 'Google', template: 'https://www.google.com/search?q=%s' },
  { id: 'bing', name: 'Bing', template: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', name: 'Brave', template: 'https://search.brave.com/search?q=%s' },
  { id: 'startpage', name: 'Startpage', template: 'https://www.startpage.com/sp/search?query=%s' },
  { id: 'yandex', name: 'Yandex', template: 'https://yandex.com/search/?text=%s' },
  { id: 'youtube', name: 'YouTube', template: 'https://www.youtube.com/results?search_query=%s' },
]

export const DEFAULT_SEARCH_ENGINE: SearchEngineId = 'duckduckgo'

function templateFor(engine: SearchEngineId, custom: string): string {
  if (engine === 'custom') {
    const trimmed = custom.trim()
    // A custom template without a placeholder would silently swallow the query.
    if (trimmed.includes('%s') && /^https?:\/\//i.test(trimmed)) return trimmed
  }
  const found = SEARCH_ENGINES.find((e) => e.id === engine)
  return (found ?? SEARCH_ENGINES[0]).template
}

/** Expands a typed query into the configured engine's search URL. */
export function buildSearchUrl(query: string, engine: SearchEngineId, custom = ''): string {
  return templateFor(engine, custom).replace('%s', encodeURIComponent(query))
}

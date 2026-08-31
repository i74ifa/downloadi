/**
 * The homepage shortcut catalog.
 *
 * Split from the icon components so the module exports data only — mixing
 * constants and components in one file breaks React Fast Refresh.
 */

export interface Site {
  id: string
  name: string
  url: string
  color: string
  /** Sites whose in-page detection is reliable enough to browse directly. */
  group: 'browse' | 'paste'
}

/**
 * `group: 'paste'` marks sites where the share-link workflow is the natural one —
 * their pages are player-driven and easier to hand over as a URL than to browse.
 * Every tile still navigates on click; the grouping is a hint, not a restriction.
 */
export const SITES: Site[] = [
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com', color: '#FF0033', group: 'browse' },
  { id: 'vimeo', name: 'Vimeo', url: 'https://vimeo.com', color: '#1AB7EA', group: 'browse' },
  { id: 'dailymotion', name: 'Dailymotion', url: 'https://www.dailymotion.com', color: '#0066DC', group: 'browse' },
  { id: 'twitch', name: 'Twitch', url: 'https://www.twitch.tv', color: '#9146FF', group: 'browse' },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com', color: '#EE1D52', group: 'browse' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com', color: '#E1306C', group: 'browse' },
  { id: 'x', name: 'X', url: 'https://x.com', color: '#71767B', group: 'browse' },
  { id: 'reddit', name: 'Reddit', url: 'https://www.reddit.com', color: '#FF4500', group: 'browse' },
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com', color: '#1877F2', group: 'browse' },

  { id: 'soundcloud', name: 'SoundCloud', url: 'https://soundcloud.com', color: '#FF5500', group: 'paste' },
  { id: 'bandcamp', name: 'Bandcamp', url: 'https://bandcamp.com', color: '#629AA9', group: 'paste' },
  { id: 'mixcloud', name: 'Mixcloud', url: 'https://www.mixcloud.com', color: '#5000FF', group: 'paste' },
]

/** Deterministic hue, so a pinned site keeps the same tile colour across launches. */
function hueFor(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0
  return Math.abs(hash) % 360
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0] ?? url
  }
}

/**
 * Projects an arbitrary URL (a favorite, a history row) onto the `Site` shape the
 * tiles render, reusing a hand-authored brand mark when the host is one we know.
 * Unknown hosts get a lettered tile in a hue derived from the host — stable, and
 * no remote favicon fetch, which the app avoids everywhere else for the same
 * privacy and CSP reasons.
 */
export function siteForUrl(url: string, title?: string): Site {
  const host = hostOf(url)
  const known = SITES.find((s) => host === hostOf(s.url) || host.endsWith(`.${hostOf(s.url)}`))
  if (known) return { ...known, url, name: title?.trim() || known.name }
  return {
    id: `url:${host}`,
    name: title?.trim() || host,
    url,
    color: `hsl(${hueFor(host)} 62% 52%)`,
    group: 'browse',
  }
}

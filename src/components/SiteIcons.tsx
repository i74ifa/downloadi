/**
 * Brand marks for the homepage shortcuts, authored inline.
 *
 * Remote favicons are deliberately avoided: they would leak which start page the
 * user is looking at, fail behind the app's CSP, and flicker on every open. The
 * marks below are simplified to shapes that stay legible at 26px; sites without a
 * mark fall back to a lettered tile, which reads as intentional in the same grid.
 */
import type { CSSProperties, ReactNode } from 'react'
import type { Site } from '../lib/sites'

const svg = (children: ReactNode, style?: CSSProperties) => (
  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" aria-hidden="true" style={style}>
    {children}
  </svg>
)

const MARKS: Record<string, ReactNode> = {
  youtube: svg(
    <>
      <path
        d="M22.6 6.7a3 3 0 0 0-2.1-2.1C18.6 4 12 4 12 4s-6.6 0-8.5.6A3 3 0 0 0 1.4 6.7C1 8.6 1 12 1 12s0 3.4.4 5.3a3 3 0 0 0 2.1 2.1C5.4 20 12 20 12 20s6.6 0 8.5-.6a3 3 0 0 0 2.1-2.1c.4-1.9.4-5.3.4-5.3s0-3.4-.4-5.3Z"
        fill="currentColor"
      />
      <path d="M9.9 15.4V8.6l5.9 3.4-5.9 3.4Z" fill="#fff" />
    </>,
  ),
  instagram: svg(
    <>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="2" />
      <circle cx="17.5" cy="6.5" r="1.4" fill="currentColor" />
    </>,
  ),
  twitch: svg(
    <>
      <path
        d="M4 2h16v12.2l-4.6 4.6h-3.3L9 21.7v-2.9H4V2Z"
        fill="currentColor"
      />
      <path d="M11 7.2h1.9v5.3H11V7.2Zm5 0h1.9v5.3H16V7.2Z" fill="#fff" />
    </>,
  ),
  reddit: svg(
    <>
      <circle cx="12" cy="13.5" r="8.2" fill="currentColor" />
      <circle cx="18.6" cy="4.6" r="2" fill="currentColor" />
      <circle cx="9.2" cy="13" r="1.5" fill="#fff" />
      <circle cx="14.8" cy="13" r="1.5" fill="#fff" />
      <path d="M8.9 16.8c1.8 1.4 4.4 1.4 6.2 0" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M13 5.6 18.2 4.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>,
  ),
  x: svg(
    <path
      d="M3 3h4.2l5 6.6L17.6 3H21l-7.1 8.4L21.4 21h-4.2l-5.3-7L5.9 21H2.5l7.4-8.8L3 3Z"
      fill="currentColor"
    />,
  ),
  facebook: svg(
    <>
      <circle cx="12" cy="12" r="9.5" fill="currentColor" />
      <path
        d="M13.6 21.4v-7.2h2.4l.4-2.9h-2.8V9.5c0-.8.2-1.4 1.4-1.4h1.5V5.5c-.3 0-1.2-.1-2.2-.1-2.2 0-3.7 1.3-3.7 3.8v2.1H8.2v2.9h2.4v7.2h3Z"
        fill="#fff"
      />
    </>,
  ),
  soundcloud: svg(
    <>
      {[
        [3, 13.5],
        [5.4, 11.5],
        [7.8, 9.5],
        [10.2, 11],
      ].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="1.7" height={20 - y} rx="0.85" fill="currentColor" />
      ))}
      <path
        d="M13 8.4c.6-.4 1.3-.6 2-.6a3.9 3.9 0 0 1 3.9 3.4 3.2 3.2 0 0 1-.6 6.3H13V8.4Z"
        fill="currentColor"
      />
    </>,
  ),
  vimeo: svg(
    <path
      d="M22.9 7.6c-.1 2.2-1.6 5.2-4.6 9-3.1 4-5.7 6-7.8 6-1.3 0-2.4-1.2-3.3-3.6l-1.8-6.6C4.7 10 4 8.8 3.3 8.8c-.15 0-.68.32-1.6.95L.75 8.5c1-.88 2-1.76 2.96-2.64C5.03 4.72 6 4.11 6.66 4.05c1.55-.15 2.5.91 2.86 3.18.38 2.45.65 3.98.8 4.58.44 2.03.93 3.04 1.47 3.04.42 0 1.04-.66 1.88-1.98.83-1.32 1.28-2.33 1.34-3.02.12-1.15-.33-1.73-1.34-1.73-.48 0-.97.11-1.48.33 0-1.99 1.75-3.63 3.72-3.75 2.15-.06 3.16 1.3 3 4.09Z"
      fill="currentColor"
    />,
  ),
  dailymotion: svg(
    <>
      <circle cx="12" cy="12" r="9.5" fill="currentColor" />
      <path
        d="M16 5.6v12.8h-2.7v-1.4a4.6 4.6 0 0 1-3.4 1.6 4.9 4.9 0 0 1-5-5.1 4.9 4.9 0 0 1 5-5.1c1.3 0 2.5.5 3.3 1.4V6.2L16 5.6Zm-5.6 5.3a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z"
        fill="#fff"
      />
    </>,
  ),
  bandcamp: svg(<path d="M2.5 17.6 8.9 6.4h12.6l-6.4 11.2H2.5Z" fill="currentColor" />),
  mixcloud: svg(
    <>
      <path
        d="M6.6 15.8a3.8 3.8 0 0 1-.3-7.6 5.6 5.6 0 0 1 10.5-1.3 4.4 4.4 0 0 1 .9 8.9H6.6Z"
        fill="currentColor"
      />
      <rect x="8.4" y="17.6" width="1.6" height="3.4" rx="0.8" fill="currentColor" />
      <rect x="11.2" y="16.6" width="1.6" height="4.4" rx="0.8" fill="currentColor" />
      <rect x="14" y="17.6" width="1.6" height="3.4" rx="0.8" fill="currentColor" />
    </>,
  ),
  tiktok: svg(
    <path
      d="M16.1 2h-3.2v13.6a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1v-3.2a6 6 0 0 0-.8-.1 5.8 5.8 0 1 0 5.8 5.8V8.9a7 7 0 0 0 4.1 1.3V7a4.1 4.1 0 0 1-4.1-4.1V2Z"
      fill="currentColor"
    />,
  ),
}

/** Lettered fallback for sites without a hand-authored mark. */
function LetterMark({ site }: { site: Site }) {
  return (
    <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.5, color: site.color }}>
      {site.name.slice(0, 2)}
    </span>
  )
}

export function SiteMark({ site }: { site: Site }) {
  const mark = MARKS[site.id]
  return (
    <span style={{ display: 'flex', color: site.color, lineHeight: 0 }}>
      {mark ?? <LetterMark site={site} />}
    </span>
  )
}

/**
 * The homepage's shortcut tile and the grid that lays them out. Shared by the
 * built-in site catalog and the user's own favorites, so a pinned site looks
 * exactly like a built-in one — including its brand mark when we have one.
 */
import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import { SiteMark } from './SiteIcons'
import type { Site } from '../lib/sites'

export function SiteGrid({
  title,
  hint,
  actions,
  children,
}: {
  title: string
  hint?: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section style={{ marginBlockEnd: 28 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2
          style={{
            margin: '0 0 2px',
            fontSize: 11,
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            color: 'rgb(var(--ink-faint))',
          }}
        >
          {title}
        </h2>
        {actions}
      </div>
      {hint && (
        <p style={{ margin: '0 0 10px', fontSize: 11.5, color: 'rgb(var(--ink-faint))' }}>{hint}</p>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(86px, 1fr))',
          gap: 10,
          marginBlockStart: hint ? 0 : 10,
        }}
      >
        {children}
      </div>
    </section>
  )
}

/**
 * `onRemove` turns the tile into a favorite: the unpin button only appears while
 * the pointer is over the tile, so a grid at rest stays as quiet as the built-in
 * one.
 */
export function SiteTile({
  site,
  label,
  onOpen,
  onRemove,
  removeLabel,
}: {
  site: Site
  label?: string
  onOpen(site: Site): void
  onRemove?(): void
  removeLabel?: string
}) {
  const [hover, setHover] = useState(false)

  return (
    <div
      style={{ position: 'relative' }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <motion.button
        type="button"
        onClick={() => onOpen(site)}
        whileHover={{ y: -2 }}
        whileTap={{ scale: 0.95 }}
        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          width: '100%',
          padding: '14px 6px 11px',
          border: '1px solid var(--control-border)',
          borderRadius: 'var(--glass-radius-lg)',
          background: 'var(--control-bg)',
          backdropFilter: 'blur(14px) saturate(160%)',
          WebkitBackdropFilter: 'blur(14px) saturate(160%)',
          color: 'rgb(var(--ink))',
          font: 'inherit',
          cursor: 'default',
        }}
        title={site.url}
      >
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 42,
            height: 42,
            borderRadius: 13,
            background: `color-mix(in srgb, ${site.color} 16%, transparent)`,
          }}
        >
          <SiteMark site={site} />
        </span>
        <span
          style={{
            fontSize: 11.5,
            fontWeight: 500,
            textAlign: 'center',
            width: '100%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {label ?? site.name}
        </span>
      </motion.button>

      {onRemove && hover && (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          style={{
            position: 'absolute',
            insetBlockStart: -5,
            insetInlineEnd: -5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 20,
            height: 20,
            padding: 0,
            borderRadius: '50%',
            border: '1px solid var(--control-border)',
            background: 'var(--control-bg-active)',
            backdropFilter: 'blur(14px) saturate(160%)',
            WebkitBackdropFilter: 'blur(14px) saturate(160%)',
            color: 'rgb(var(--ink-dim))',
            cursor: 'default',
          }}
        >
          <X size={12} />
        </button>
      )}
    </div>
  )
}

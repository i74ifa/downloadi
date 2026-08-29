import { motion } from 'framer-motion'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'plain' | 'accent' | 'danger'

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: Variant
  icon?: boolean
  badge?: number
  children?: ReactNode
}

/** Spring press/hover feedback layered on the `.gbtn` glass recipe. */
export function GlassButton({
  variant = 'plain',
  icon = false,
  badge,
  children,
  className = '',
  ...rest
}: Props) {
  const classes = [
    'gbtn',
    icon ? 'gbtn--icon' : '',
    variant === 'accent' ? 'gbtn--accent' : '',
    variant === 'danger' ? 'gbtn--danger' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <motion.button
      type="button"
      className={classes}
      style={{ position: 'relative' }}
      whileTap={rest.disabled ? undefined : { scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
      {...(rest as React.ComponentProps<typeof motion.button>)}
    >
      {children}
      {badge !== undefined && badge > 0 && <span className="gbadge">{badge > 99 ? '99+' : badge}</span>}
    </motion.button>
  )
}

import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, type ReactNode } from 'react'

interface Props {
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Distance from the inline-end edge, so popovers line up under their trigger. */
  offsetEnd?: number
  width?: number
}

/**
 * Safari-style popover anchored below the toolbar, with a spring open/close.
 * The scrim closes on click; Escape closes from anywhere.
 */
export function Popover({ open, onClose, children, offsetEnd = 12, width = 380 }: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            style={{ position: 'fixed', inset: 0, zIndex: 40 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="gpanel"
            style={{
              position: 'fixed',
              insetBlockStart: 'calc(var(--chrome-height) + 6px)',
              insetInlineEnd: offsetEnd,
              width,
              maxHeight: 'calc(100vh - var(--chrome-height) - 24px)',
              display: 'flex',
              flexDirection: 'column',
              zIndex: 50,
              transformOrigin: 'top var(--popover-origin, right)',
            }}
            initial={{ opacity: 0, scale: 0.94, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -6 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

export function PopoverHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '12px 14px',
        borderBlockEnd: '1px solid var(--hairline)',
      }}
    >
      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{title}</h2>
      {actions}
    </div>
  )
}

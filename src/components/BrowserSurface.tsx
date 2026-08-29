import { useEffect, useRef } from 'react'
import { useStore } from '../store/useStore'

/**
 * Reserves the region the native `WebContentsView` occupies and keeps main
 * informed of its exact bounds. The div itself never paints the page — it is a
 * placeholder measured with a ResizeObserver — except while a popover is open,
 * when the captured snapshot stands in for the detached native view.
 */
export function BrowserSurface() {
  const ref = useRef<HTMLDivElement>(null)
  const snapshot = useStore((s) => s.snapshot)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    let frame = 0
    const push = () => {
      cancelAnimationFrame(frame)
      // Coalesce bursts of resize events into one IPC call per frame.
      frame = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect()
        void window.downloadi.browser.setBounds({
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        })
      })
    }

    const observer = new ResizeObserver(push)
    observer.observe(element)
    window.addEventListener('resize', push)
    push()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', push)
    }
  }, [])

  return (
    <div ref={ref} style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
      {snapshot && (
        <img
          src={snapshot}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'top center',
          }}
        />
      )}
    </div>
  )
}

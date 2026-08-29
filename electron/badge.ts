/**
 * Active-download count surfaced at the OS level (plan §4.5). Each platform has a
 * different mechanism and Linux support depends on the desktop environment.
 */
import { app, nativeImage } from 'electron'
import log from './log'
import { getMainWindow } from './windows/mainWindow'

let lastCount = -1

export function updateBadge(count: number): void {
  if (count === lastCount) return
  lastCount = count

  try {
    if (process.platform === 'darwin') {
      app.dock?.setBadge(count > 0 ? String(count) : '')
      return
    }

    if (process.platform === 'win32') {
      const win = getMainWindow()
      if (!win) return
      win.setOverlayIcon(count > 0 ? overlayIcon(count) : null, count > 0 ? `${count} active` : '')
      return
    }

    // Unity/GNOME-with-extension only; a no-op elsewhere.
    app.setBadgeCount(count)
  } catch (err) {
    log.warn('[badge] update failed:', err)
  }
}

function overlayIcon(count: number): Electron.NativeImage {
  const label = count > 9 ? '9+' : String(count)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">
    <circle cx="16" cy="16" r="15" fill="#ff3b30"/>
    <text x="16" y="22" font-family="system-ui,sans-serif" font-size="${label.length > 1 ? 15 : 19}"
          font-weight="600" fill="#fff" text-anchor="middle">${label}</text>
  </svg>`
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
}

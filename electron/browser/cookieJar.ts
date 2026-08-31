/**
 * Exports the embedded browser's cookies into a temporary Netscape jar so
 * yt-dlp can re-fetch what the page fetched.
 *
 * This is what makes "log in inside downloadi, then download" work. The existing
 * `settings.cookiesFromBrowser` reads an *external* Chrome/Safari profile, which
 * cannot help when the session only exists in the mini-browser.
 *
 * Jars are short-lived and deleted as soon as the download that used one
 * finishes; `sweepCookieJars()` clears any a crash left behind.
 */
import { app, session } from 'electron'
import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import log from '../log'
import { BROWSER_PARTITION } from './tabs'

function jarDir(): string {
  return path.join(app.getPath('userData'), 'cookiejars')
}

/** yt-dlp reads this exact dialect, including the `#HttpOnly_` convention. */
function toNetscapeLine(cookie: Electron.Cookie): string {
  const domain = cookie.domain ?? ''
  const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE'
  const expiry = Math.floor(cookie.expirationDate ?? 0)
  const fields = [
    domain,
    includeSubdomains,
    cookie.path || '/',
    cookie.secure ? 'TRUE' : 'FALSE',
    String(expiry),
    cookie.name,
    cookie.value,
  ].join('\t')
  return cookie.httpOnly ? `#HttpOnly_${fields}` : fields
}

/**
 * Collects cookies for every given URL and writes one jar. Both the page URL and
 * the media URL matter: the stream almost always lives on a different CDN host
 * than the page that embedded it, and each carries its own cookies.
 *
 * Returns null when there is nothing to write, so callers can skip `--cookies`.
 */
export async function writeCookieJar(urls: (string | null | undefined)[]): Promise<string | null> {
  const targets = urls.filter((u): u is string => Boolean(u) && /^https?:/i.test(u ?? ''))
  if (targets.length === 0) return null

  try {
    const store = session.fromPartition(BROWSER_PARTITION).cookies
    const byKey = new Map<string, Electron.Cookie>()
    for (const url of targets) {
      for (const cookie of await store.get({ url })) {
        byKey.set(`${cookie.domain}|${cookie.path}|${cookie.name}`, cookie)
      }
    }
    if (byKey.size === 0) return null

    const lines = ['# Netscape HTTP Cookie File', '# Written by downloadi; deleted after use.', '']
    for (const cookie of byKey.values()) lines.push(toNetscapeLine(cookie))

    await fsp.mkdir(jarDir(), { recursive: true })
    const file = path.join(jarDir(), `${randomUUID()}.txt`)
    // 0600: these are live session cookies, not something other users may read.
    await fsp.writeFile(file, `${lines.join('\n')}\n`, { mode: 0o600 })
    return file
  } catch (err) {
    log.warn('[cookies] export failed:', err)
    return null
  }
}

export async function discardCookieJar(file: string | null | undefined): Promise<void> {
  if (!file) return
  // Only ever delete inside our own directory, never an arbitrary path that
  // reached us through an IPC payload.
  if (path.dirname(path.resolve(file)) !== jarDir()) return
  try {
    await fsp.rm(file, { force: true })
  } catch (err) {
    log.warn('[cookies] cleanup failed:', err)
  }
}

/** Startup sweep: a crash between writing a jar and finishing must not leak one. */
export async function sweepCookieJars(): Promise<void> {
  try {
    const entries = await fsp.readdir(jarDir())
    await Promise.all(entries.map((name) => fsp.rm(path.join(jarDir(), name), { force: true })))
  } catch {
    // Directory absent on a clean install — nothing to sweep.
  }
}

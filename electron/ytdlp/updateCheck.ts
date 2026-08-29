/**
 * yt-dlp's own update track (plan §9) — deliberately independent of app updates so
 * an extractor fix does not require re-downloading the whole app.
 *
 * When yt-dlp is bundled we drive its self-updater; when it came from the user's
 * PATH we report the version but never touch it, since it is not ours to modify.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { YtdlpUpdateStatus } from '../../shared/types'
import log from '../log'
import { binaryVersion, childEnv, clearBinaryCache, resolveBinary } from './binaries'

const execFileAsync = promisify(execFile)

const RELEASE_API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'

export async function checkYtdlpUpdate(): Promise<YtdlpUpdateStatus> {
  const current = await binaryVersion('yt-dlp')
  if (!current) {
    return { updateAvailable: false, current: null, latest: null, message: 'yt-dlp is not installed.' }
  }

  try {
    const res = await fetch(RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'downloadi' },
    })
    if (!res.ok) throw new Error(`GitHub API ${res.status}`)
    const body = (await res.json()) as { tag_name?: string }
    const latest = body.tag_name ?? null
    return {
      updateAvailable: Boolean(latest && latest !== current),
      current,
      latest,
    }
  } catch (err) {
    log.warn('[ytdlp-update] check failed:', err)
    return {
      updateAvailable: false,
      current,
      latest: null,
      message: 'Could not reach GitHub to check for updates.',
    }
  }
}

export async function applyYtdlpUpdate(): Promise<{ ok: boolean; newVersion?: string; message?: string }> {
  const resolved = resolveBinary('yt-dlp')
  if (!resolved.path) return { ok: false, message: 'yt-dlp is not installed.' }
  if (resolved.fromSystem) {
    return {
      ok: false,
      message: 'This yt-dlp came from your PATH. Update it with your package manager instead.',
    }
  }

  try {
    const { stdout } = await execFileAsync(resolved.path, ['--update'], {
      timeout: 180_000,
      env: childEnv(),
    })
    log.info('[ytdlp-update]', stdout.trim())
    clearBinaryCache()
    const newVersion = await binaryVersion('yt-dlp')
    return { ok: true, newVersion: newVersion ?? undefined }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    log.warn('[ytdlp-update] apply failed:', message)
    return { ok: false, message }
  }
}

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { BinaryStatus } from '../../shared/types'
import log from '../log'

const execFileAsync = promisify(execFile)

export type BinaryName = 'yt-dlp' | 'aria2c' | 'ffmpeg'

/**
 * yt-dlp needs an external JavaScript runtime to solve YouTube's `n` challenge.
 * Without one, YouTube returns storyboard images only. Priority matches yt-dlp's
 * own ordering; `deno` is the only runtime it enables by default.
 */
export type JsRuntimeName = 'deno' | 'node' | 'bun'
const JS_RUNTIMES: JsRuntimeName[] = ['deno', 'node', 'bun']

const TARGET = `${process.platform}-${process.arch}`
const EXE = process.platform === 'win32' ? '.exe' : ''

/**
 * Where `resources/bin/<target>/` lands in each context. Binaries can never live
 * inside app.asar (they are not extractable/executable from it), so packaged
 * builds put them under `process.resourcesPath` via electron-builder
 * `extraResources`.
 */
function candidateDirs(): string[] {
  const dirs: string[] = []
  if (app.isPackaged) {
    dirs.push(path.join(process.resourcesPath, 'bin', TARGET))
    dirs.push(path.join(process.resourcesPath, 'bin'))
  } else {
    // `__dirname` is unreliable here: every main-process module is rolled up into
    // a single ESM bundle, so only main.ts's own shim exists. app.getAppPath()
    // resolves to the project root in dev.
    const appRoot = process.env.APP_ROOT ?? app.getAppPath()
    dirs.push(path.join(appRoot, 'resources', 'bin', TARGET))
    dirs.push(path.join(appRoot, 'resources', 'bin'))
  }
  return dirs
}

/** PATH lookup dirs, including the Homebrew prefixes GUI apps do not inherit. */
function systemDirs(): string[] {
  const fromEnv = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  if (process.platform === 'darwin') {
    return [...fromEnv, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
  }
  return fromEnv
}

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

export interface ResolvedBinary {
  name: BinaryName
  path: string | null
  fromSystem: boolean
}

function resolveOne(name: BinaryName): ResolvedBinary {
  const filename = `${name}${EXE}`
  for (const dir of candidateDirs()) {
    const candidate = path.join(dir, filename)
    if (isExecutable(candidate)) return { name, path: candidate, fromSystem: false }
  }
  for (const dir of systemDirs()) {
    const candidate = path.join(dir, filename)
    if (isExecutable(candidate)) return { name, path: candidate, fromSystem: true }
  }
  return { name, path: null, fromSystem: false }
}

const cache = new Map<BinaryName, ResolvedBinary>()

export function resolveBinary(name: BinaryName): ResolvedBinary {
  const hit = cache.get(name)
  if (hit) return hit
  const resolved = resolveOne(name)
  cache.set(name, resolved)
  if (resolved.path) {
    log.info(`[binaries] ${name} → ${resolved.path}${resolved.fromSystem ? ' (system PATH)' : ''}`)
  } else {
    log.warn(`[binaries] ${name} not found`)
  }
  return resolved
}

export function clearBinaryCache(): void {
  cache.clear()
  versionCache.clear()
  jsRuntimeCache = undefined
}

/** Throws a message the UI can show verbatim when yt-dlp is missing. */
export function requireYtdlp(): string {
  const { path: bin } = resolveBinary('yt-dlp')
  if (!bin) {
    throw new Error(
      'yt-dlp was not found. Run `bun run binaries` to fetch it, or install it on your PATH.',
    )
  }
  return bin
}

const versionCache = new Map<BinaryName, string | null>()

export async function binaryVersion(name: BinaryName): Promise<string | null> {
  if (versionCache.has(name)) return versionCache.get(name) ?? null
  const { path: bin } = resolveBinary(name)
  if (!bin) {
    versionCache.set(name, null)
    return null
  }
  const arg = name === 'ffmpeg' ? '-version' : '--version'
  try {
    const { stdout } = await execFileAsync(bin, [arg], { timeout: 10_000 })
    const first = stdout.split('\n')[0].trim()
    const version = name === 'yt-dlp' ? first : first.replace(/^(ffmpeg version|aria2 version)\s*/i, '')
    versionCache.set(name, version)
    return version
  } catch (err) {
    log.warn(`[binaries] version probe failed for ${name}:`, err)
    versionCache.set(name, null)
    return null
  }
}

export async function binaryStatuses(): Promise<BinaryStatus[]> {
  const names: BinaryName[] = ['yt-dlp', 'aria2c', 'ffmpeg']
  return Promise.all(
    names.map(async (name) => {
      const resolved = resolveBinary(name)
      const version = await binaryVersion(name)
      return {
        name,
        path: resolved.path,
        version,
        fromSystem: resolved.fromSystem,
        available: Boolean(resolved.path),
      }
    }),
  )
}

export interface JsRuntime {
  name: JsRuntimeName
  path: string
}

let jsRuntimeCache: JsRuntime | null | undefined

/**
 * Finds a JS runtime for yt-dlp. Bundled copies win over PATH so a packaged app
 * behaves the same on a machine with no developer tooling installed.
 */
export function resolveJsRuntime(): JsRuntime | null {
  if (jsRuntimeCache !== undefined) return jsRuntimeCache
  const suffix = process.platform === 'win32' ? '.exe' : ''
  for (const name of JS_RUNTIMES) {
    for (const dir of [...candidateDirs(), ...systemDirs()]) {
      const candidate = path.join(dir, `${name}${suffix}`)
      if (isExecutable(candidate)) {
        log.info(`[binaries] js runtime → ${name} (${candidate})`)
        jsRuntimeCache = { name, path: candidate }
        return jsRuntimeCache
      }
    }
  }
  log.warn('[binaries] no JS runtime found — YouTube extraction will be degraded')
  jsRuntimeCache = null
  return null
}

/**
 * yt-dlp args enabling the runtime we found. `--no-js-runtimes` first clears the
 * deno-only default, otherwise a non-deno runtime is ignored.
 */
export function jsRuntimeArgs(): string[] {
  const runtime = resolveJsRuntime()
  if (!runtime) return []
  if (runtime.name === 'deno') return []
  return ['--no-js-runtimes', '--js-runtimes', `${runtime.name}:${runtime.path}`]
}

/** Environment for spawned yt-dlp so it can find our bundled ffmpeg first. */
export function childEnv(): NodeJS.ProcessEnv {
  const ffmpeg = resolveBinary('ffmpeg')
  const extra = ffmpeg.path ? path.dirname(ffmpeg.path) : null
  const currentPath = process.env.PATH ?? ''
  const merged = [extra, currentPath, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
    .filter(Boolean)
    .join(path.delimiter)
  return {
    ...process.env,
    PATH: merged,
    // yt-dlp is Python: without this it block-buffers stdout when we attach a pipe,
    // so `--progress-template` lines arrive in bursts (or only at exit) and the
    // progress bars look frozen. Verified during the Phase 4 spike.
    PYTHONUNBUFFERED: '1',
  }
}

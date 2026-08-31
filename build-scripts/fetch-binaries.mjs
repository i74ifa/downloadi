#!/usr/bin/env node
/**
 * Populates `resources/bin/<platform>-<arch>/` with the external binaries the app
 * spawns at runtime: yt-dlp, aria2c and ffmpeg. Nothing here is committed to git.
 *
 *   node build-scripts/fetch-binaries.mjs              # current platform
 *   node build-scripts/fetch-binaries.mjs --all        # every packaging target
 *   node build-scripts/fetch-binaries.mjs --platform win32-x64
 *   node build-scripts/fetch-binaries.mjs --link-system  # dev: copy from PATH
 *   node build-scripts/fetch-binaries.mjs --force       # re-download existing
 *
 * yt-dlp versions come from `ytdlp-manifest.json`, which is the developer-controlled
 * update track described in the plan §9 — deliberately independent of app updates.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BIN_ROOT = path.join(ROOT, 'resources', 'bin')
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'ytdlp-manifest.json'), 'utf8'))

const KNOWN_TARGETS = ['darwin-arm64', 'darwin-x64', 'win32-x64', 'linux-x64']

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(`--${name}`)
const opt = (name) => {
  const i = argv.indexOf(`--${name}`)
  return i === -1 ? null : argv[i + 1]
}

const FORCE = flag('force')
const LINK_SYSTEM = flag('link-system')

function currentTarget() {
  return `${process.platform}-${process.arch}`
}

function targets() {
  if (flag('all')) return KNOWN_TARGETS
  const explicit = opt('platform')
  if (explicit) return [explicit]
  return [currentTarget()]
}

function exeName(base, target) {
  return target.startsWith('win32') ? `${base}.exe` : base
}

function log(...args) {
  console.log('[fetch-binaries]', ...args)
}

function warn(...args) {
  console.warn('[fetch-binaries] ⚠ ', ...args)
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`GET ${url} → ${res.status} ${res.statusText}`)
  const buf = Buffer.from(await res.arrayBuffer())
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  await fsp.writeFile(dest, buf)
  return buf
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

/** yt-dlp publishes a SHA2-256SUMS file next to every release asset. */
async function ytdlpChecksums(baseUrl, tag, checksumFile) {
  try {
    const res = await fetch(`${baseUrl}/${tag}/${checksumFile}`, { redirect: 'follow' })
    if (!res.ok) return null
    const text = await res.text()
    const map = new Map()
    for (const line of text.split('\n')) {
      const [hash, name] = line.trim().split(/\s+/)
      if (hash && name) map.set(name.replace(/^\*/, ''), hash)
    }
    return map
  } catch {
    return null
  }
}

async function fetchYtdlp(target, outDir) {
  const { version, releaseTag, baseUrl, assets, checksumFile } = MANIFEST.ytdlp
  const asset = assets[target]
  if (!asset) {
    warn(`no yt-dlp asset mapped for ${target}, skipping`)
    return
  }
  const dest = path.join(outDir, exeName('yt-dlp', target))
  if (fs.existsSync(dest) && !FORCE) {
    log(`yt-dlp already present for ${target} (use --force to refetch)`)
    return
  }

  const url = `${baseUrl}/${releaseTag}/${asset}`
  log(`downloading yt-dlp ${version} for ${target} …`)
  const buf = await download(url, dest)

  const sums = await ytdlpChecksums(baseUrl, releaseTag, checksumFile)
  const expected = sums?.get(asset)
  if (expected) {
    const actual = sha256(buf)
    if (actual !== expected) {
      await fsp.rm(dest, { force: true })
      throw new Error(`checksum mismatch for ${asset}: expected ${expected}, got ${actual}`)
    }
    log(`  ✓ sha256 verified (${expected.slice(0, 12)}…)`)
  } else {
    warn(`could not verify checksum for ${asset} — ${checksumFile} unavailable`)
  }

  await fsp.chmod(dest, 0o755)
}

async function extractMember(archivePath, member, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true })
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'downloadi-bin-'))
  try {
    if (archivePath.endsWith('.zip')) {
      // Windows has no `unzip`, which is the only zip target (aria2c). bsdtar ships
      // as `tar.exe` on Windows 10+ and reads zips, so fall back to it rather than
      // adding a build-time dependency just for one archive.
      try {
        execFileSync('unzip', ['-o', '-q', archivePath, '-d', tmp])
      } catch {
        execFileSync('tar', ['-xf', archivePath, '-C', tmp])
      }
    } else {
      execFileSync('tar', ['-xzf', archivePath, '-C', tmp])
    }
    const found = findFile(tmp, member)
    if (!found) throw new Error(`"${member}" not found inside ${path.basename(archivePath)}`)
    await fsp.copyFile(found, dest)
    await fsp.chmod(dest, 0o755)
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true })
  }
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const hit = findFile(full, name)
      if (hit) return hit
    } else if (entry.name === name) {
      return full
    }
  }
  return null
}

async function fetchAria2(target, outDir) {
  const spec = MANIFEST.aria2.assets[target]
  if (!spec) {
    warn(`no aria2c asset mapped for ${target}, skipping`)
    return
  }
  const dest = path.join(outDir, exeName('aria2c', target))
  if (fs.existsSync(dest) && !FORCE) {
    log(`aria2c already present for ${target}`)
    return
  }
  log(`downloading aria2c ${MANIFEST.aria2.version} for ${target} …`)
  const tmpArchive = path.join(os.tmpdir(), `downloadi-aria2-${target}${path.extname(spec.url)}`)
  try {
    await download(spec.url, tmpArchive)
    await extractMember(tmpArchive, spec.archiveMember, dest)
    log(`  ✓ aria2c → ${path.relative(ROOT, dest)}`)
  } catch (err) {
    warn(`aria2c fetch failed for ${target}: ${err.message}`)
    warn('the app falls back to yt-dlp\'s native downloader when aria2c is absent')
  } finally {
    await fsp.rm(tmpArchive, { force: true })
  }
}

/**
 * ffmpeg comes from the `ffmpeg-static` package when installed. It only ships the
 * host platform's binary, so cross-target packaging needs per-platform CI runners.
 */
async function fetchFfmpeg(target, outDir) {
  const dest = path.join(outDir, exeName('ffmpeg', target))
  if (fs.existsSync(dest) && !FORCE) {
    log(`ffmpeg already present for ${target}`)
    return
  }
  if (target !== currentTarget()) {
    warn(`ffmpeg-static only provides the host binary — skipping ${target}`)
    return
  }
  try {
    const mod = await import('ffmpeg-static')
    const src = mod.default
    if (!src || !fs.existsSync(src)) throw new Error('ffmpeg-static resolved to a missing path')
    await fsp.mkdir(outDir, { recursive: true })
    await fsp.copyFile(src, dest)
    await fsp.chmod(dest, 0o755)
    log(`  ✓ ffmpeg → ${path.relative(ROOT, dest)}`)
  } catch (err) {
    warn(`ffmpeg not fetched: ${err.message}`)
    warn('install `ffmpeg-static`, or run with --link-system to reuse the ffmpeg on PATH')
  }
}

/** ffmpeg wants `-version`; yt-dlp and aria2c want `--version`. */
function probeVersion(bin, name) {
  for (const arg of name === 'ffmpeg' ? ['-version'] : ['--version']) {
    try {
      const out = execFileSync(bin, [arg], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      return out.split('\n')[0].trim()
    } catch {
      /* try next */
    }
  }
  return '(version check failed)'
}

/**
 * Dev shortcut: copy whatever is already on PATH into the current target dir.
 * Produces a runnable dev tree without hitting the network. Not for packaging —
 * a Homebrew ffmpeg is dynamically linked and a PATH yt-dlp may be a Python
 * zipapp that needs a system python3.
 */
function linkSystem(target, outDir) {
  fs.mkdirSync(outDir, { recursive: true })
  for (const name of ['yt-dlp', 'aria2c', 'ffmpeg']) {
    const which = spawnSync('which', [name], { encoding: 'utf8' })
    const src = which.stdout.trim()
    if (which.status !== 0 || !src) {
      warn(`${name} not found on PATH — skipped`)
      continue
    }
    const dest = path.join(outDir, exeName(name, target))
    if (fs.existsSync(dest) && !FORCE) {
      log(`${name} already present (use --force to overwrite)`)
      continue
    }
    fs.copyFileSync(src, dest)
    fs.chmodSync(dest, 0o755)
    log(`  ✓ ${name} ← ${src}  ${probeVersion(dest, name)}`)
    if (name === 'yt-dlp' && fs.readFileSync(src).subarray(0, 2).toString() === '#!') {
      warn('this yt-dlp is a script (needs system python3) — fine for dev, not for packaging')
    }
    if (name === 'ffmpeg' && src.includes('/homebrew/')) {
      warn('Homebrew ffmpeg is dynamically linked against Cellar dylibs — dev-only, not portable')
    }
  }
}

async function main() {
  for (const target of targets()) {
    const outDir = path.join(BIN_ROOT, target)
    log(`── ${target} → ${path.relative(ROOT, outDir)}`)
    if (LINK_SYSTEM) {
      if (target !== currentTarget()) {
        warn(`--link-system only makes sense for the host target (${currentTarget()})`)
        continue
      }
      linkSystem(target, outDir)
      continue
    }
    await fsp.mkdir(outDir, { recursive: true })
    await fetchYtdlp(target, outDir)
    await fetchAria2(target, outDir)
    await fetchFfmpeg(target, outDir)
  }
  log('done')
}

main().catch((err) => {
  console.error('[fetch-binaries] failed:', err.message)
  process.exit(1)
})

# Downloadi

A cross-platform desktop video downloader. Browse to a page in the built-in
mini-browser and, when it finds downloadable media, a **Download** button appears
in the toolbar. Powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp) for
extraction, [aria2c](https://aria2.github.io/) for multi-connection fetching and
ffmpeg for muxing.

- Homepage with shortcuts to popular sites, plus a paste-a-link field for share
  URLs (SoundCloud, Bandcamp and anything else yt-dlp supports)
- Embedded single-tab browser with automatic video detection
- Quality picker with real file sizes, codecs and audio-only extraction
- Concurrent download queue with progress, pause/resume, retry and reveal-in-Finder
- macOS Liquid Glass / vibrancy UI, light + dark
- English and Arabic (full RTL)

Status: **early**. Phases 0–6 of `ytdlp-electron-app-plan.md` are implemented;
packaging, signing and auto-update (Phases 8–10) are not.

## Requirements

- [Bun](https://bun.sh)
- A JavaScript runtime on PATH — **Deno, Node or Bun**. yt-dlp needs one to solve
  YouTube's `n` challenge; without it YouTube returns preview images only.
- `ffmpeg` for anything that merges video and audio.
- `aria2c` is optional but recommended (`brew install aria2`) — it fetches with up
  to 16 parallel connections. Without it the app falls back to yt-dlp's own
  downloader, which is noticeably slower.

## Getting started

```bash
bun install
bun run binaries:dev   # copy yt-dlp/aria2c/ffmpeg from PATH into resources/bin/
bun run dev
```

`resources/bin/` is not committed, so the binaries step is required on a fresh
clone. To fetch pinned, checksum-verified binaries instead of copying from PATH:

```bash
bun run binaries       # this platform
bun run binaries:all   # every packaging target
```

## Scripts

| Script | What it does |
|---|---|
| `bun run dev` | Vite + Electron with live reload |
| `bun run typecheck` | `tsc --noEmit` across main, renderer and shared |
| `bun run lint` | ESLint, warnings are errors |
| `bun run build` | Typecheck + build renderer/main/preload |
| `bun run package` | Fetch binaries, build, then `electron-builder` |

## Signing in / private videos

Some sites — YouTube in particular — refuse anonymous requests from datacenter and
VPN addresses, and members-only or age-restricted videos always need an account.
Rather than handling credentials, Downloadi reuses your real browser's cookies:
**Settings → Use cookies from browser**. No password ever reaches this app.

## Layout

```
electron/            main process
  browser/           WebContentsView mini-browser
  ytdlp/             binary resolution, probe, format parsing, download, updates
  queue/             download queue + state machine
  settings/          electron-store schema
  ipc/               IPC handlers
shared/types.ts      IPC contract shared by main, preload and renderer
src/                 React renderer
build-scripts/       binary fetcher
ytdlp-manifest.json  pinned yt-dlp version (its own update track)
```

See `CLAUDE.md` for architecture notes and the non-obvious yt-dlp flags this
depends on, and `ytdlp-electron-app-plan.md` for the full design and roadmap.

## Legal

Downloadi is a general-purpose downloader and does not circumvent DRM. Downloading
content may still breach a site's terms of service depending on the site and how
you use the result — that is your responsibility.

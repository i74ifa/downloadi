# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

`downloadi` — a cross-platform desktop video downloader. An Electron shell wraps `yt-dlp` (extraction), `aria2c` (multi-connection fetching) and `ffmpeg` (muxing), around an embedded mini-browser that auto-detects downloadable video on the page you are viewing, a Safari-style downloads popover, and a macOS Liquid Glass UI.

`ytdlp-electron-app-plan.md` is the design document and roadmap. It is accurate on architecture and intent, but several of its concrete details turned out to be wrong in practice — see **Hard-won details** below before trusting any command line it prints.

## Commands

Package manager is **bun**.

```bash
bun install
bun run binaries:dev   # dev: copy yt-dlp/aria2c/ffmpeg from PATH into resources/bin/
bun run binaries       # fetch pinned binaries for this platform (checksum-verified)
bun run dev            # vite + electron, with main/preload rebuild and relaunch
bun run typecheck      # tsc --noEmit over src, electron and shared
bun run lint           # eslint, --max-warnings 0
bun run build          # typecheck + vite build (no packaging)
bun run package        # binaries + build + electron-builder
```

`resources/bin/` is gitignored and empty on a fresh clone — **run `bun run binaries:dev` before `bun run dev`**, or the app starts with no engines and every probe fails.

There is no test runner yet. `electron/ytdlp/formats.ts` and `electron/ytdlp/aria2Progress.ts` are deliberately electron-free and are the obvious first targets (see Phase 9 in the plan).

### Verifying UI changes without a screenshot

`bun run dev` alone gives no view of the renderer. Two things help:

- Renderer console, preload failures and renderer crashes are forwarded into the main log at `~/Library/Logs/downloadi/main.log` (dev only). Check it first — it catches preload/CSP/React errors that are otherwise invisible.
- `DOWNLOADI_DEBUG_PORT=9222 bun run dev` opens a CDP endpoint. `http://127.0.0.1:9222/json/list` lists two page targets: the app chrome (`localhost:5173`) and the embedded site. Attach to the app target and `Runtime.evaluate` against `window.downloadi` to drive the real IPC surface end to end.

## Architecture

### Build pipeline (differs from the plan)

Plan §6 assumes `electron-vite` with `src/main` / `src/preload` / `src/renderer`. The actual setup is **`vite-plugin-electron/simple`** from one `vite.config.ts`:

- `electron/**` → bundled to `dist-electron/main.js` (ESM)
- `electron/preload.ts` → bundled to `dist-electron/preload.cjs` (CJS — see below)
- `src/**` → renderer → `dist/`
- `shared/types.ts` → imported by all three; the single source of truth for the IPC contract

Main-process npm deps are **bundled into `main.js`**, not externalized — only `electron` and node builtins stay external. ESM-only packages therefore work fine, but anything doing dynamic `require` at runtime (`electron-updater` is the known case) needs explicit externalization when it is added in Phase 8.

`__dirname` only exists in `main.ts`, which shims it. Every other main module is rolled into the same bundle and must use `app.getAppPath()` or `process.env.APP_ROOT` instead.

### Preload must stay CJS

`vite-plugin-electron` emits CJS *content* with an `.mjs` *extension* when `package.json` has `"type": "module"` — Node's ESM loader rejects it with "require is not defined in ES module scope", the preload silently fails, and `window.downloadi` is undefined. `vite.config.ts` pins `format: 'cjs'` + `entryFileNames: 'preload.cjs'` to fix this. Because the preload is CJS it can run under `sandbox: true`, which the main window uses. Don't "modernize" it to ESM without also flipping the window to `sandbox: false`.

### Process split

Everything that touches the filesystem, spawns a process, or holds queue state lives in **main**. The renderer is presentation plus a Zustand store mirroring IPC pushes; it never spawns anything. The preload exposes one narrow typed object (`window.downloadi`), never a generic `ipcRenderer` passthrough — the app hosts untrusted page content, so the renderer must not be able to reach channels the preload doesn't name.

### Two surfaces: homepage and mini-browser

`store.view` decides what fills the area under the toolbar:

- `'home'` → `HomePage`, ordinary renderer HTML. The native view is **detached**, or it would paint straight over it.
- `'browser'` → `BrowserSurface`, the measured placeholder for the native `WebContentsView`.

The app starts on `'home'`, so `createBrowserView()` deliberately creates the view **without loading or attaching anything**; the first `navigate()` calls `ensureAttached()`. Going home also clears `probe`, otherwise the toolbar's Download button lingers for a page that is no longer visible.

The homepage offers two routes in, and they use different machinery:

| Route | Mechanism |
|---|---|
| Site tile / address bar | `openSite()` → attaches the native view and navigates; detection then runs off `did-navigate` |
| Paste a link | `runPasteProbe()` → probes the URL **directly, without navigating** |

The paste route is what makes SoundCloud-style share links work: nothing has to load a player page first. Its result lives in `store.paste`, kept deliberately separate from `store.probe` so pasting a link can never disturb what the mini-browser has found — and vice versa. Both render the identical `QualityMenu`; only the positioning wrapper differs (header `Popover` vs a dropdown anchored under the input).

Homepage shortcut icons are hand-authored inline SVG in `SiteIcons.tsx`, with the catalog split into `lib/sites.ts` (data-only, so Fast Refresh keeps working). Remote favicons are avoided on purpose: they leak the start page's contents, fail under the app's CSP, and flicker.

### The mini-browser and why popovers need a snapshot

The embedded page is a `WebContentsView` (not `<webview>`, not `BrowserView`). Native views always paint **above** the renderer's HTML, so an HTML popover would be hidden behind the page.

Opening any popover therefore: captures the page (`capturePage()` → data URL), detaches the native view, and renders that bitmap in `BrowserSurface` behind the glass. Closing re-attaches. This is what `IPC.browserSetVisible` does — it returns the snapshot. Detaching rather than resizing to zero preserves audio and scroll position. Any new popover/modal must go through `openOverlay`/`closeOverlay` or it will be invisible.

`BrowserSurface` is an empty measured div; a ResizeObserver pushes its bounds to main once per frame. The React toolbar owns the titlebar (frameless + `hiddenInset` traffic lights).

### Download engine

Option A from the plan: yt-dlp extracts and muxes, aria2c fetches bytes when present. **aria2c is optional at runtime** — `buildDownloadArgs` falls back to yt-dlp's native downloader, and the chosen engine is recorded on each `DownloadItem`.

**Progress arrives from two different sources depending on the engine**, and this is the single most surprising thing in the download path:

| Engine | Progress source | Parser |
|---|---|---|
| native | yt-dlp `--progress-template` JSON dicts | `parseProgressLine` (download.ts) |
| aria2c | aria2c's own console text | `parseAria2Line` (aria2Progress.ts) |

yt-dlp does **not** forward an external downloader's progress. On the aria2c path it emits exactly one `status: "finished"` dict *per stream* and nothing in between, while aria2c's `--summary-interval` text goes straight to stdout. `handleStdoutLine` therefore branches on `engine`, parses aria2c's `[#gid 12MiB/29MiB(41%) CN:16 DL:0.9MiB ETA:18s]` lines, and drops the surrounding summary block via `isAria2Noise` so it doesn't flood the log. Keep `--summary-interval=1` — aria2c's default is 60s and the bar would look frozen.

Both engines reset percent to 0 between the video and audio streams of a merged download; that is inherent to yt-dlp downloading them sequentially, not a bug.

Queue lives in `electron/queue/queueManager.ts`: `maxConcurrent` yt-dlp processes, deliberately separate from aria2c's per-download connection count.

**`pause` and `cancel` differ only in what happens to the partial files**, and the distinction is load-bearing. Option A has no true pause, so both kill the process — but `pause` *keeps* `.part`/`.ytdl`/`.aria2` artefacts (that is what lets yt-dlp resume where it stopped, verified: a paused 6.3 MB `.part` continued to 11.6 MB rather than restarting), while `cancel` sweeps them. Without the sweep a cancelled download orphans its partial in the user's folder forever, since the queue is not persisted across restarts.

The sweep scans the output directory rather than enumerating suffixes: yt-dlp invents names like `video.mp4.part-Frag7.part` alongside `.part`, `.ytdl` and aria2c's `.part.aria2`. `basePathOf` reduces a recorded path to its base and anything whose remainder matches `PARTIAL_REMAINDER` is removed — the base file itself never matches, so a download that completed in the instant before a cancel keeps its result. `shutdown()` does the same sweep synchronously, because `before-quit` does not await promises.

## Hard-won details

These were all found by running the real binaries. Changing any of them silently breaks things.

1. **YouTube needs a JavaScript runtime.** yt-dlp must solve YouTube's `n` challenge or it returns *storyboard images only* (`sb0`–`sb3`, mhtml). It enables only `deno` by default. `jsRuntimeArgs()` finds deno/node/bun and emits `--no-js-runtimes --js-runtimes <name>:<path>` — the clear step is required, or a non-deno runtime is ignored. Not mentioned anywhere in the plan.
2. **`--print` implies `--simulate` *and* `--quiet`.** Both must be countered: `--no-simulate` to actually download, and `--progress` to restore the progress lines `--quiet` suppresses. Without `--progress` stdout carries the final path and nothing else.
3. **The plan's progress-template prefix is wrong.** In `--progress-template [TYPES:]TEMPLATE`, a leading `download:` is consumed as the *type selector* and never reaches stdout. The literal marker has to live in the template body: `download:PROGRESS:%(progress)j` → emits `PROGRESS:{…}`.
4. **`PYTHONUNBUFFERED=1` is mandatory.** yt-dlp is Python; against a pipe it block-buffers stdout, so progress arrives in bursts or only at exit. Set in `childEnv()`.
5. **Storyboards must be filtered.** They carry a `height` and otherwise appear in the picker as bogus 144p/90p rows. `isPlayableFormat()` drops `mhtml`/`images`/`sb*`.
6. **Probes need `--ignore-no-formats-error`.** yt-dlp resolves its default format selector even for `--dump-single-json`, and aborts the whole dump when it can't.
7. **YouTube bot-gates datacenter/VPN IPs.** Without `--cookies-from-browser` you get "Sign in to confirm you're not a bot" — which is why `settings.cookiesFromBrowser` exists and why the probe error classifier maps it to `login-required` with an actionable message.
8. **yt-dlp does not forward aria2c's progress** through `--progress-template` — see the engine table above. Measured on yt-dlp 2026.07.04 / aria2 1.37.0. This was plan §10's open risk; it is real, and the fix is parsing aria2c's output rather than falling back to Option B.
9. **`[download] Destination:` is never printed**, because `--print` implies `--quiet` and `--progress` only restores the progress bar. The output path is available mid-download *only* via the progress dict's `filename`/`tmpfilename`, or aria2c's `FILE:` line — which is why `onPartialPath` exists. `FINALPATH` arrives on success only, so nothing that must work during a cancel can depend on it.
10. **Binaries cannot live inside `app.asar`.** They ship via `extraResources` to `process.resourcesPath/bin/<platform>-<arch>`; `binaries.ts` resolves packaged, dev and PATH locations in that order.

## Conventions

- TypeScript `strict` plus `noUnusedLocals`/`noUnusedParameters`. One `tsconfig.json` covers main, renderer and shared.
- Add IPC by extending `shared/types.ts` first (channel in `IPC`, method on `DownloadiApi`), then main handler, then preload, then renderer. The `DownloadiApi` interface is what keeps the three in sync.
- Arabic (RTL) is first-class. Use CSS **logical properties** (`margin-inline-start`, `inset-inline-end`) everywhere — `glass.css` is written this way so `dir="rtl"` on `<html>` mirrors the whole UI for free.
- Styling is `glass.css` tokens (`.glass`, `.gbtn`, `.gpanel`, `.gfield`, `.gprogress`) plus inline styles for layout. The window is transparent so real macOS vibrancy shows through — never give `body` an opaque background.

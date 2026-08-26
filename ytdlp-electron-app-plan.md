# Cross-Platform Video Downloader — Technical Plan
### Electron.js · yt-dlp · aria2 · macOS Liquid Glass UI

---

## Executive Summary

| Decision | Choice |
|---|---|
| Framework | Electron.js + TypeScript |
| UI layer | React + Vite (via `electron-vite`) |
| Extraction engine | `yt-dlp` (bundled binary, supports 1000+ sites) |
| High-speed download engine | `aria2c` — the **real** engine Motrix itself wraps (see clarification below) |
| Merging/muxing | `ffmpeg` (bundled) |
| Primary platform focus (v1 polish) | macOS, with Liquid Glass / vibrancy UI |
| Target platforms | macOS, Windows, Linux (via `electron-builder`) |
| State mgmt | Zustand |
| Localization | `i18next` — English + Arabic (RTL) recommended |
| Update strategy | **Two independent tracks:** full app updates via `electron-updater` (standard GitHub Releases feed) vs. lightweight yt-dlp binary updates via a manifest file **you control** in your own repo + a scheduled GitHub Action that opens a PR when upstream yt-dlp changes (see §9) |

---

## 1. Important Technical Clarification: "Motrix CLI"

There is no standalone "Motrix CLI" product. **Motrix is itself an Electron app** (same category of software you're building) that acts as a GUI shell around **aria2 (`aria2c`)**, which is the actual multi-connection, high-speed download engine. This matters for architecture, so here are the three real integration paths — pick one:

### Option A — Bundle `aria2c` yourself, driven through `yt-dlp` (Recommended for v1)
Use yt-dlp's built-in external-downloader support:
```
yt-dlp --external-downloader aria2c \
       --external-downloader-args "aria2c:-x 16 -s 16 -k 1M --summary-interval=1" \
       -f "bestvideo[height<=1080]+bestaudio/best" \
       --merge-output-format mp4 \
       -o "%(title)s.%(ext)s" \
       "<URL>"
```
- yt-dlp still does extraction, format merging, thumbnail/subtitle embedding, and post-processing.
- aria2c does the actual byte-fetching with parallel connections (`-x`/`-s` = connections per server / split count).
- **Gotcha:** aria2c's default progress summary interval is 60s — you must pass `--summary-interval=1` or progress bars will feel frozen.
- Simplest to implement correctly; no extra daemon to manage.

### Option B — Self-managed aria2c RPC daemon (advanced, Phase-2 stretch goal)
Run `aria2c --enable-rpc` as a persistent background process, resolve download URLs yourself via `yt-dlp --dump-json` / `--get-url`, and submit jobs via aria2's JSON-RPC (`aria2.addUri`, `aria2.pause`, `aria2.tellStatus`). Gives you true per-item pause/resume and finer bandwidth control, but you lose yt-dlp's automatic muxing/post-processing and have to reimplement it (call ffmpeg yourself to merge video+audio streams).

### Option C — Talk to an already-installed, already-running Motrix app
Motrix exposes its own aria2 RPC port when open (configurable, default-ish `6800`/`16800` depending on version). Your app could detect it and submit jobs there instead of bundling `aria2c`. This is the only path that's literally "using Motrix," but it depends on the user having Motrix installed and running — fragile as a primary path, fine as an optional "Use existing Motrix if detected" toggle in Settings.

**Recommendation:** Build on **Option A**. Keep Option B as a documented stretch goal if you need per-item pause/resume later. Offer Option C only as an optional integration toggle.

---

## 2. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                          Electron App                            │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Renderer Process (React + TS)                            │   │
│  │  ┌───────────┐ ┌────────────────┐ ┌──────────────────┐    │   │
│  │  │ URL Bar / │ │  Mini Browser   │ │ Downloads Popover │    │   │
│  │  │ Nav Ctrls │ │ (WebContentsView│ │ (Safari-style) +  │    │   │
│  │  │           │ │  / BrowserView) │ │ toolbar badge     │    │   │
│  │  └───────────┘ └────────────────┘ └──────────────────┘    │   │
│  │  ┌───────────┐ ┌────────────────┐                          │   │
│  │  │ Settings  │ │ Format/Quality  │                          │   │
│  │  │ Panel     │ │ Picker Popover  │                          │   │
│  │  └───────────┘ └────────────────┘                          │   │
│  └───────────────────────────▲────────────────────────────────┘   │
│                 IPC (contextBridge, contextIsolation: true)        │
│  ┌───────────────────────────▼────────────────────────────────┐   │
│  │  Main Process (Node.js)                                     │   │
│  │  • Window / BrowserView manager                             │   │
│  │  • URL → extractor domain matcher (fast pre-check)          │   │
│  │  • yt-dlp process manager (probe + download)                │   │
│  │  • Download queue / concurrency controller                  │   │
│  │  • Settings store (electron-store)                          │   │
│  │  • Badge + native notification manager                      │   │
│  └───────────────┬───────────────────────────┬─────────────────┘   │
└──────────────────┼───────────────────────────┼─────────────────────┘
                    │ spawn/exec                │ spawn/exec (via yt-dlp)
                    ▼                           ▼
          ┌───────────────────┐       ┌────────────────────┐
          │       yt-dlp        │──────▶│       aria2c         │
          │ extraction, format  │  ext  │ multi-connection,     │
          │ selection, ffmpeg   │  dl   │ high-speed fetch      │
          │ merge/post-process  │       │                       │
          └───────────────────┘       └────────────────────┘
```

---

## 3. Required Libraries / Tech Stack

### 3.1 Core Electron & Build Tooling
| Package | Purpose |
|---|---|
| `electron` | App runtime/shell |
| `electron-builder` | Packaging for macOS (dmg/zip), Windows (nsis), Linux (AppImage/deb/rpm) |
| `electron-vite` | Fast dev server + build pipeline for main/preload/renderer |
| `typescript` | Type safety across main, preload, renderer |
| `electron-updater` | Self-update mechanism for the app |

### 3.2 UI / Renderer
| Package | Purpose |
|---|---|
| `react`, `react-dom` | UI framework |
| `zustand` | Lightweight global state (download queue, settings, browser state) |
| `i18next`, `react-i18next` | Localization — start with English + Arabic (RTL) |
| `framer-motion` | Spring animations for glass buttons, popover open/close |
| `lucide-react` (or a custom SVG set) | Icon set |
| Custom `glass.css` module | Backdrop-filter blur, specular highlight layers for Liquid Glass buttons |

### 3.3 Main-Process Utilities
| Package | Purpose |
|---|---|
| `electron-store` | Persist settings (download dir, default quality, language, concurrency, etc.) |
| `electron-log` | Structured logging for debugging cross-platform issues |
| `execa` | Cleaner child_process wrapper with better stream handling than raw `spawn` |
| `ffmpeg-static` | Cross-platform prebuilt ffmpeg binary bundling |
| `get-port` | Find a free local port if running an RPC daemon (Option B) |
| `aria2` (npm) | JSON-RPC client, only needed if you implement Option B |

### 3.4 External Binaries (not npm — fetched/bundled at build time, not committed to git)
| Binary | Purpose | Source |
|---|---|---|
| `yt-dlp` | Site extraction, format listing, download orchestration | GitHub Releases (per-OS binary) |
| `aria2c` | High-speed multi-connection downloader | Official aria2 releases |
| `ffmpeg` | Muxing video+audio, audio extraction | via `ffmpeg-static` or official builds |

> Write a `build-scripts/fetch-binaries.mjs` script that downloads the correct binary per target OS/arch (mac universal or arm64+x64, win x64, linux x64) into `resources/bin/<platform>/` before packaging. Do not commit binaries to the repo.

### 3.5 Dev / QA Tooling
| Package | Purpose |
|---|---|
| `eslint`, `prettier` | Code style/linting |
| `vitest` or `jest` | Unit tests (queue logic, format parsing, settings schema) |
| `playwright` (electron mode) | End-to-end smoke tests |

---

## 4. Feature Breakdown

### 4.1 Embedded Mini-Browser & Link Scanning
- Use `WebContentsView` (Electron's current recommended replacement for the older `BrowserView` API — confirm against the Electron version you pin, since this API has been evolving) instead of the `<webview>` tag, which Electron's own docs discourage for security reasons.
- Standard chrome: back / forward / reload-stop / editable address bar with simple history/autocomplete.
- On `did-navigate` / `did-finish-load`, capture the current URL — **do not** scan on every keystroke in the address bar, only on actual navigation completion, debounced (~500-800ms) with an `AbortController` so a stale probe is cancelled if the user navigates away again quickly.
- Keep single-tab (like a mini Safari) for v1; multi-tab can be a later enhancement.
- Optional: intercept `session.defaultSession.on('will-download')` to decide whether an in-page native download (e.g. a PDF link) should fall through to default OS behavior or be redirected into your manager.

### 4.2 Video Detection Flow
1. **Cheap pre-check:** match the navigated domain against a cached list of yt-dlp's supported extractors (`yt-dlp --list-extractors`, snapshot it at build time and refresh periodically). This avoids spawning a process for obviously unsupported pages.
2. **Confirm via probe:** if the domain matches, run:
   ```
   yt-dlp --dump-json --no-warnings --skip-download --no-playlist "<URL>"
   ```
   Parse `title`, `thumbnail`, `duration`, and the `formats[]` array.
3. Show a subtle loading indicator in the toolbar while probing (probes can take a few seconds on some sites) — never block the UI.
4. On success, surface a "Download" button/badge in the toolbar; clicking it opens the Format Picker popover.
5. Handle failure states gracefully: unsupported page, private/login-required, geo-restricted, age-gated content.
6. For login-gated content, consider supporting `--cookies-from-browser <browser>` so users can reuse cookies from their real browser session (no credential handling needed inside your app).

### 4.3 Format/Quality Resolution
- Parse `formats[]` from the probe JSON: `format_id`, `ext`, `height`, `fps`, `vcodec`, `acodec`, `filesize`/`filesize_approx`, `tbr`.
- Group into a friendly list: `2160p (4K)`, `1440p`, `1080p`, `720p`, `480p`, `Audio only (best)`, etc.
- Build the yt-dlp format selector string dynamically, e.g.:
  `bestvideo[height<=1080]+bestaudio/best[height<=1080]`
- Respect the user's "default quality" setting to either auto-select or pre-highlight an option.

### 4.4 Download Engine (yt-dlp + aria2c)
- Spawn per-download via `execa`, using the Option A command shape shown in §1.
- Use yt-dlp's `--progress-template` with the JSON progress dict trick, e.g.:
  ```
  --newline --progress-template "download:%(progress)j"
  ```
  Split stdout by line, strip the `download:` prefix, `JSON.parse()` the rest to get percent/speed/eta/downloaded/total bytes.
- **Spike this early (Phase 4):** confirm yt-dlp reliably forwards aria2c's own progress into this template on your target yt-dlp version — external-downloader progress forwarding has historically been less consistent than yt-dlp's native downloader. If it proves unreliable, fall back to Option B.
- Maintain a queue manager in the main process: unique download IDs, state machine (`queued → downloading → completed | error | canceled`, plus `paused` if you implement Option B), and a configurable max-concurrency setting (separate from aria2c's per-download connection count).

### 4.5 Downloads Popover (Safari-style) + Badge
- A dropdown panel anchored to a toolbar button, opening/closing with a spring animation — mirrors Safari's downloads popover.
- Each row: thumbnail, title, progress bar, speed/ETA, state, and actions (cancel / retry / reveal in Finder-Explorer via `shell.showItemInFolder()`).
- Badge count = number of active (`queued` + `downloading`) items:
  - In-app badge on the toolbar button.
  - macOS Dock badge via `app.dock.setBadge(String(count))`.
  - Windows taskbar overlay via `win.setOverlayIcon()`.
  - Linux launcher badge via `app.setBadgeCount()` where the desktop environment supports it (Unity/some GNOME setups).
- Native completion notifications via the `Notification` API.

### 4.6 Settings
- Download directory (folder picker via `dialog.showOpenDialog`)
- Default quality/resolution + "always ask" toggle
- Default container (mp4/mkv) and audio-only format (mp3/m4a/opus)
- Max concurrent downloads (queue-level) and connections-per-download (aria2c `-x`/`-s`, advanced section)
- Subtitle download toggle
- Notification toggle
- Language (English / Arabic at minimum) — persisted via `electron-store`
- Optional: proxy settings, "use existing Motrix if detected" toggle (Option C)

### 4.7 Liquid Glass UI (macOS)
- Frameless window, `titleBarStyle: 'hiddenInset'`, custom-positioned traffic lights.
- Start from Electron's `vibrancy` option on `BrowserWindow` (values like `sidebar`, `hud`, `under-window`, `fullscreen-ui`) as the base translucency layer.
- Layer custom CSS on top for the actual "glass" button look: `backdrop-filter: blur()`, a subtle inner border highlight, and a soft specular gradient overlay; use `framer-motion` for press/hover spring transitions.
- **Verify current API support before committing:** macOS Tahoe's native Liquid Glass material (`NSGlassEffectView`) is very recent, and whether Electron's `vibrancy` option exposes it directly (vs. requiring a small native Swift/Obj-C helper via a native Node addon) depends on which Electron version you're building against — check Electron's current release notes/docs directly rather than relying on older documentation, since this is a fast-moving area.
- Respect system light/dark mode automatically via the `nativeTheme` module.

---

## 5. IPC Contract (sample channels)

| Channel | Direction | Payload (in) | Payload (out) |
|---|---|---|---|
| `video:probe` | renderer → main | `{ url }` | `{ isVideo, title, thumbnail, duration, formats[] }` |
| `video:probe-cancel` | renderer → main | `{ requestId }` | — |
| `download:start` | renderer → main | `{ url, formatId, destination, filename }` | `{ downloadId }` |
| `download:progress` | main → renderer (event) | — | `{ id, percent, speedBps, etaSec, status }` |
| `download:completed` | main → renderer (event) | — | `{ id, filePath }` |
| `download:error` | main → renderer (event) | — | `{ id, message }` |
| `download:cancel` / `pause` / `resume` | renderer → main | `{ id }` | `{ ok }` |
| `settings:get` | renderer → main | — | `Settings` |
| `settings:set` | renderer → main | `Partial<Settings>` | `{ ok }` |
| `ytdlp-update:check` | renderer → main | — | `{ updateAvailable, current, latest }` |
| `ytdlp-update:apply` | renderer → main | — | `{ ok, newVersion }` |
| `app-update:status` | main → renderer (event) | — | `{ status: 'checking'\|'available'\|'downloading'\|'ready', version? }` (mirrors `electron-updater` events) |

Expose these only through a `contextBridge` preload script — keep `contextIsolation: true` and `nodeIntegration: false`.

---

## 6. Proposed Folder Structure

```
video-downloader/
├── electron-builder.yml
├── package.json
├── tsconfig.json
├── ytdlp-manifest.json          # developer-controlled pinned yt-dlp version + checksums (see §9)
├── .github/
│   └── workflows/
│       └── ytdlp-update-check.yml   # scheduled Action: opens a PR when upstream yt-dlp releases a new version
├── resources/
│   ├── icons/
│   └── bin/                     # populated by fetch-binaries.mjs, not committed
├── build-scripts/
│   └── fetch-binaries.mjs       # downloads yt-dlp / aria2c / ffmpeg per target platform
├── src/
│   ├── main/
│   │   ├── index.ts
│   │   ├── windows/mainWindow.ts
│   │   ├── browser/browserView.ts
│   │   ├── ytdlp/
│   │   │   ├── probe.ts
│   │   │   ├── download.ts
│   │   │   ├── extractorList.ts
│   │   │   └── updateCheck.ts   # client-side manifest polling + lightweight binary swap
│   │   ├── downloadQueue/queueManager.ts
│   │   ├── settings/store.ts
│   │   ├── ipc/handlers.ts
│   │   └── badge.ts
│   ├── preload/index.ts
│   └── renderer/
│       ├── main.tsx
│       ├── App.tsx
│       ├── components/
│       │   ├── Toolbar/
│       │   ├── AddressBar/
│       │   ├── DownloadsPopover/
│       │   ├── FormatPicker/
│       │   ├── SettingsPanel/
│       │   └── GlassButton/
│       ├── i18n/
│       │   ├── en.json
│       │   └── ar.json
│       └── styles/glass.css
└── tests/
```

---

## 7. Implementation Phases

### Phase 0 — Research & Setup
- [ ] Set up repo: TypeScript, ESLint/Prettier, `electron-vite` scaffold
- [ ] Decide package manager (pnpm recommended)
- [ ] License review for bundled binaries (yt-dlp: Unlicense; aria2: GPL-2.0 — bundling as a separate subprocess, not linking, is the standard safe pattern; document this decision)
- [ ] Draft `electron-builder` config skeleton for all three targets

### Phase 1 — Core Electron Shell & Window Chrome
- [ ] Frameless window, custom titlebar, macOS traffic-light positioning
- [ ] Spike: test `vibrancy` values + CSS backdrop-filter layering; confirm current Electron Liquid Glass support
- [ ] App icon, base menu bar, dock icon
- [ ] `contextBridge` + preload IPC scaffolding (`contextIsolation: true`, `nodeIntegration: false`)

### Phase 2 — Embedded Browser
- [ ] Implement `WebContentsView`/`BrowserView` (per current Electron recommendation)
- [ ] Navigation controls + address bar with basic history
- [ ] Decide on `will-download` interception behavior for non-video links

### Phase 3 — yt-dlp Integration & Video Detection
- [ ] Bundle yt-dlp binary per platform; version pinning
- [ ] Extractor-domain matcher (fast pre-check)
- [ ] Debounced `--dump-json` probe with cancellation
- [ ] Format list parsing → quality picker UI
- [ ] Error states: unsupported/private/geo-restricted/age-gated
- [ ] `--cookies-from-browser` support for login-gated content

### Phase 4 — Download Engine Integration
- [ ] Bundle `aria2c` binary
- [ ] Implement Option A (yt-dlp `--external-downloader aria2c` + `--progress-template "%(progress)j"`)
- [ ] **Spike:** validate progress forwarding reliability; fall back to Option B if needed
- [ ] Queue manager: concurrency limiting, state machine, unique IDs
- [ ] Wire `download:progress` / `completed` / `error` IPC events
- [ ] (Stretch) Option B: persistent aria2c RPC daemon for true per-item pause/resume

### Phase 5 — Downloads UI Panel & Badges
- [ ] Safari-style popover: rows with thumbnail, progress bar, speed/ETA, actions
- [ ] Toolbar badge + OS-level badge wiring (Dock/taskbar overlay/launcher badge)
- [ ] Native completion notifications
- [ ] "Reveal in Finder/Explorer" action

### Phase 6 — Settings
- [ ] Settings panel UI
- [ ] `electron-store` schema: download dir, default quality, format, concurrency, aria2 tuning, language, subtitles, notifications
- [ ] i18n setup: English + Arabic, RTL layout support (use CSS logical properties, e.g. `margin-inline-start`)

### Phase 7 — Liquid Glass Visual Polish (macOS)
- [ ] Finalize glass button component (blur layer + border highlight + specular gradient + spring hover/press states)
- [ ] Icon set consistent with the glass aesthetic
- [ ] Light/dark adaptive theming via `nativeTheme`
- [ ] If native `vibrancy` doesn't expose true Liquid Glass material, evaluate a small native Swift/Obj-C helper as a fallback

### Phase 8 — Packaging, Signing & Auto-Update
- [ ] `electron-builder` configs per platform
- [ ] macOS: Developer ID signing + notarization, hardened runtime, **sign every bundled binary** (yt-dlp/aria2c/ffmpeg) individually — Gatekeeper will block the app otherwise
- [ ] Windows: code signing cert + NSIS installer (avoids SmartScreen warnings)
- [ ] Linux: AppImage + deb + rpm
- [ ] `electron-updater` wiring for app self-updates
- [ ] Implement the independent, developer-controlled yt-dlp update mechanism (see §9) — separate version track, no full app re-download

### Phase 9 — QA, Testing, Beta
- [ ] Cross-platform test matrix (mac Intel/Apple Silicon, Windows, major Linux distros)
- [ ] Test across a wide range of sites (YouTube, Vimeo, SoundCloud, Twitter/X, TikTok, etc.)
- [ ] Stress-test many concurrent downloads
- [ ] Accessibility pass (VoiceOver on macOS, keyboard navigation)
- [ ] Optional: crash reporting (Sentry)

### Phase 10 — Release
- [ ] Landing page + changelog
- [ ] Direct distribution via GitHub Releases / own site (App Store review is unlikely to approve this category of app)
- [ ] In-app onboarding with a brief acceptable-use notice

---

## 8. macOS Packaging Gotchas

- **Every bundled executable must be signed and notarized**, not just the app bundle itself — Gatekeeper will quarantine/block unsigned `yt-dlp`/`aria2c`/`ffmpeg` binaries even if the main app is signed correctly.
- Enable hardened runtime with the entitlements needed for spawning subprocesses and network access.
- Plan for Apple Silicon (arm64) and Intel (x64) — either ship universal binaries or separate builds per architecture, including for the bundled yt-dlp/aria2c/ffmpeg binaries themselves.

---

## 9. Legal & Distribution Notes

- yt-dlp itself is legal, open-source software (same category as VLC, JDownloader, Motrix). Your app is a general-purpose downloader, not something that circumvents DRM — yt-dlp itself refuses DRM-protected streams by design, and that should stay out of scope.
- Downloading content may still violate individual platforms' Terms of Service depending on the site and how the content is used; this is a user-responsibility matter, not a technical one, but it's worth a short in-app acceptable-use notice.
- Mac App Store / Microsoft Store review is unlikely to approve this category of app; plan for direct distribution (signed/notarized dmg, GitHub Releases, or your own site) with `electron-updater` for updates.

---

## 10. Risks & Open Questions

- **Liquid Glass API maturity in Electron** — confirm current support before locking in the visual design approach; this is genuinely new territory as of macOS Tahoe.
- **aria2c progress-forwarding reliability** through yt-dlp's `--progress-template` needs a real spike before committing to Option A end-to-end; have Option B ready as a fallback.
- **Extractor breakage** — yt-dlp ships frequent updates as sites change; build the update mechanism for the bundled binary early, not as an afterthought.
- **Binary signing overhead** on macOS is often underestimated — budget real time for it in Phase 8.
- **WebContentsView vs BrowserView** — confirm which API is current/recommended for your pinned Electron version before building the mini-browser.

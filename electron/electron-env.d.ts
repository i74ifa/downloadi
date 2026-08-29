/// <reference types="vite-plugin-electron/electron-env" />

declare namespace NodeJS {
  interface ProcessEnv {
    /** Project root in dev, resources root in a packaged build. */
    APP_ROOT: string
    /** Set by vite-plugin-electron in dev only. */
    VITE_DEV_SERVER_URL?: string
    /** `dist-electron/` — main.js + preload.mjs */
    MAIN_DIST: string
    /** `dist/` — the built renderer */
    RENDERER_DIST: string
    /** `public/` in dev, RENDERER_DIST when packaged */
    VITE_PUBLIC: string
  }
}

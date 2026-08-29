import path from 'node:path'
import { defineConfig } from 'vite'
import electron from 'vite-plugin-electron/simple'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
      },
      preload: {
        input: path.join(__dirname, 'electron/preload.ts'),
        vite: {
          build: {
            rollupOptions: {
              output: {
                /*
                 * The plugin's default emits CJS *content* with an `.mjs` name when
                 * package.json has `"type": "module"`, which Node's ESM loader
                 * rejects ("require is not defined in ES module scope").
                 *
                 * We pin CJS explicitly and give it a `.cjs` extension so the
                 * extension matches the content. CJS preloads also work under
                 * `sandbox: true`, which ESM preloads do not — and this preload
                 * needs no Node API, so sandboxing it is strictly better.
                 */
                format: 'cjs',
                entryFileNames: 'preload.cjs',
                chunkFileNames: '[name].cjs',
                inlineDynamicImports: true,
              },
            },
          },
        },
      },
      renderer: process.env.NODE_ENV === 'test' ? undefined : {},
    }),
  ],
})

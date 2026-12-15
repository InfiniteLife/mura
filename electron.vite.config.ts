import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { cpSync, mkdirSync } from 'node:fs'
import { getExcalidrawBuild } from './scripts/excalidraw.mjs'
import type { Plugin } from 'vite'

export default defineConfig(({ mode }) => {
  const legacy = mode === 'legacy'
  const preview = mode === 'preview'
  const notices = preview ? { license: { fileName: 'THIRD-PARTY.md' } } : {}
  const sdk = legacy ? null : getExcalidrawBuild()
  const sdkDependencies: Plugin = {
    name: 'mura-excalidraw-runtime-dependencies',
    enforce: 'pre',
    async resolveId(id, importer) {
      // Match the SDK dependency tree rather than the retained tldraw app's hoists.
      if (sdk && importer?.replaceAll('\\', '/').startsWith(sdk.dist.replaceAll('\\', '/') + '/') &&
          !id.startsWith('.') && !id.startsWith('/') && !id.includes(':')) {
        return this.resolve(id, resolve('node_modules/@excalidraw/excalidraw/package.json'), { skipSelf: true })
      }
      return null
    },
  }
  return {
    main: { define: { 'process.env.MURA_LEGACY_BOARD': JSON.stringify(legacy ? '1' : '0') },
      ...(preview && { build: { ...notices, externalizeDeps: false } }),
      plugins: legacy ? [] : [{
        name: 'mura-offline-pdf-reader',
        writeBundle() {
          const out = resolve(preview ? 'out/main/pdf-reader' : 'out/pdf-reader'), dist = resolve('node_modules/pdfjs-dist')
          mkdirSync(out, { recursive: true })
          cpSync(resolve('src/pdf-reader'), out, { recursive: true })
          for (const item of ['build/pdf.min.mjs', 'build/pdf.worker.min.mjs', 'web/pdf_viewer.mjs', 'web/pdf_viewer.css', 'web/images',
            'cmaps', 'standard_fonts', 'iccs', 'wasm', 'LICENSE']) {
            cpSync(resolve(dist, item), resolve(out, item.split('/').pop()!), { recursive: true })
          }
        },
      }] },
    preload: {
      build: {
        rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
      },
    },
    renderer: {
      ...(sdk ? {
        root: resolve('src/board'),
        publicDir: sdk.publicDir,
        resolve: { alias: [
          { find: /^@excalidraw\/excalidraw$/, replacement: resolve(sdk.dist, 'index.js') },
          { find: '@excalidraw/excalidraw/index.css', replacement: resolve(sdk.dist, 'index.css') },
        ] },
        define: { __MURA_EXCALIDRAW_REVISION__: JSON.stringify(sdk.pin.revision) },
        build: { ...notices, rollupOptions: { input: resolve('src/board/index.html') } },
      } : {}),
      plugins: [react(), ...(sdk ? [sdkDependencies] : [])],
      // Vite's optimizer cannot resolve the legacy SDK's ?url assets on Windows.
      optimizeDeps: { exclude: ['@tldraw/assets'] },
      server: { host: '127.0.0.1', port: 3001, strictPort: true },
    },
  }
})

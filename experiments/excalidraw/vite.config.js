import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { rendererPatch } from './renderer-patch/plugin.mjs'

export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'patched' ? [rendererPatch()] : [])],
  // Pin the readable SDK module in both dev and built patched experiments.
  resolve: mode === 'patched' ? { alias: [{ find: /^@excalidraw\/excalidraw$/,
    replacement: fileURLToPath(new URL('./node_modules/@excalidraw/excalidraw/dist/dev/index.js', import.meta.url)) }] } : {},
  cacheDir: mode === 'patched' ? 'node_modules/.vite-patched' : 'node_modules/.vite',
  // Apply the same patch inside prebundling; preserve normal CommonJS interop.
  optimizeDeps: mode === 'patched' ? { include: ['@excalidraw/excalidraw'], force: true,
    rolldownOptions: { plugins: [rendererPatch()] } } : {},
  server: { host: '127.0.0.1', port: 3002, strictPort: true },
}))

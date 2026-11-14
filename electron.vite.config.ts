import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {
    build: {
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
    },
  },
  renderer: {
    plugins: [react()],
    // Vite's dependency optimizer cannot resolve the SDK's ?url asset imports on Windows.
    optimizeDeps: { exclude: ['@tldraw/assets'] },
    server: { host: '127.0.0.1', port: 3001, strictPort: true },
  },
})

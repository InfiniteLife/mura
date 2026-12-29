import { createHash } from 'node:crypto'
import { cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'vite'

export const sha = bytes => createHash('sha256').update(bytes).digest('hex')

// The part of a preview that is the same on every system.
// No checkout, node_modules, desktop scripts, profiles or user media in the application.
export async function stageApp(app, pkg, extra = []) {
  for (const path of ['LICENSE', 'scripts/mesh-preview.py',
    'examples/generation/qwen-image-21-api.json', 'examples/generation/z-image-turbo-api.json',
    'examples/generation/z-image-turbo-img2img-api.json', 'out/main/index.js', 'out/main/THIRD-PARTY.md',
    'out/preload/index.cjs', 'out/renderer', ...extra]) {
    cpSync(path, join(app, path), { recursive: true })
  }
  cpSync('out/main/pdf-reader', join(app, 'out/pdf-reader'), { recursive: true })
  writeFileSync(join(app, 'package.json'), JSON.stringify({
    name: 'mura-preview', productName: 'Mura Preview', version: pkg.version, main: pkg.main, type: 'module',
  }))
  await build({
    configFile: false, publicDir: false, ssr: { noExternal: true },
    define: { 'import.meta.muraProfile': JSON.stringify('Mura Preview') },
    build: {
      ssr: 'scripts/mura-mcp.mjs', outDir: join(app, 'scripts'), emptyOutDir: false,
      license: { fileName: 'THIRD-PARTY.md' }, rollupOptions: { output: { entryFileNames: 'mura-mcp.mjs' } },
    },
  })
}

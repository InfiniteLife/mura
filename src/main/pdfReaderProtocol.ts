import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { readerOrigin } from '../shared/pdfReader'

const mime: Record<string, string> = {
  html: 'text/html', css: 'text/css', mjs: 'text/javascript', js: 'text/javascript',
  svg: 'image/svg+xml', png: 'image/png', gif: 'image/gif', wasm: 'application/wasm',
}
export function readerAsset(url: string) {
  const { host, pathname, protocol } = new URL(url)
  if (protocol + '//' + host !== readerOrigin) return
  const name = pathname.slice(1)
  if (/^(index\.html|reader\.(css|mjs)|pdf\.(min|worker\.min)\.mjs|pdf_viewer\.(mjs|css))$/.test(name) ||
      /^(cmaps|iccs|standard_fonts|wasm|images)\/[\w-][\w.-]*\.(bcmap|icc|pfb|ttf|wasm|js|svg|png|gif)$/.test(name)) return name
}
export async function serveReader(root: string, request: Request) {
  const name = readerAsset(request.url)
  if (request.method !== 'GET' || !name) return new Response(null, { status: 404 })
  try {
    const data = await readFile(join(root, name))
    return new Response(new Uint8Array(data), { headers: { 'Content-Type': mime[extname(name).slice(1)] || 'application/octet-stream',
      'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; form-action 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff' } })
  } catch { return new Response(null, { status: 404 }) }
}

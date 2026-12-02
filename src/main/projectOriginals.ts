import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { ImageFile, SceneElement } from '../shared/project'
import { allBoardImages } from '../shared/imageStack'
import { AssetCache, readVerifiedOriginal } from './assetCache'
import { extensions, record, type AssetReference } from './projectFormat'

export const originalScheme = 'mura-asset'
export const isOriginalURL = (url: string) => url.startsWith(originalScheme + '://')
const originalURL = /^mura-asset:\/\/original\/([a-f0-9]{64})\.(png|jpg|webp)\/([a-zA-Z0-9_-]{43})$/
const mimes = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' } as const
type Original = Pick<AssetReference, 'hash' | 'mimeType'>
export const originalName = (ref: Original) => ref.hash + '.' + extensions[ref.mimeType]
export const originalPath = (root: string, ref: Original) => join(root, 'assets', originalName(ref))

export async function boundedMap<T, R>(items: T[], map: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      try { results[i] = await map(items[i]) } catch (error) { next = items.length; throw error }
    }
  }
  const settled = await Promise.allSettled(Array.from({ length: Math.min(4, items.length) }, worker))
  const failed = settled.find(result => result.status === 'rejected')
  if (failed) throw failed.reason
  return results
}
export async function mediaHeavy<T>(elements: readonly SceneElement[], items: T[], size: (item: T) => Promise<number>) {
  if (items.length >= 16) return true
  const sizes = new Map<string, number>()
  let decoded = 0
  for (const image of allBoardImages(elements)) {
    if (typeof image.fileId !== 'string' || !record(image.customData)) continue
    const {sourceWidth: w, sourceHeight: h} = image.customData
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue
    const prior = sizes.get(image.fileId) ?? 0, bytes = w * h * 8
    if (bytes > prior) { decoded += bytes - prior; sizes.set(image.fileId, bytes) }
    if (decoded >= 64 * 1024 * 1024) return true
  }
  return (await boundedMap(items, size)).reduce((total, n) => total + n, 0) >= 16 * 1024 * 1024
}

export class ProjectOriginals {
  private key = randomBytes(32)
  constructor(readonly root: string, readonly projectId: string, readonly cache: AssetCache) {}
  private signature(name: string) { return createHmac('sha256', this.key).update(name).digest('base64url') }
  file(id: string, ref: AssetReference): ImageFile {
    const name = originalName(ref)
    return { id, created: ref.created, mimeType: ref.mimeType, dataURL: `${originalScheme}://original/${name}/${this.signature(name)}` }
  }
  // A content hash is public project metadata, not authority to retrieve another file.
  reference(url: string, mimeType?: string): Original {
    const match = originalURL.exec(url), mime = match && mimes[match[2] as keyof typeof mimes]
    if (!match || !mime || (mimeType !== undefined && mime !== mimeType) ||
        !timingSafeEqual(Buffer.from(match[3]), Buffer.from(this.signature(match[1] + '.' + match[2])))) {
      throw new Error('Invalid or expired project original image')
    }
    return { hash: match[1], mimeType: mime }
  }
  async bytes(ref: Original, maxBytes?: number) {
    const directory = join(this.root, 'assets')
    if (!(await lstat(directory)).isDirectory() || relative(directory, await realpath(directory)) !== '') {
      throw new Error('Original image directory is not a regular project directory')
    }
    return readVerifiedOriginal(originalPath(this.root, ref), ref.hash, ref.mimeType, maxBytes)
  }
}

export class DesktopOriginals {
  current?: ProjectOriginals
  private serving = 0
  private waiting: (() => void)[] = []
  constructor(readonly cache: AssetCache) {}
  prepare(root: string, projectId: string) {
    return this.current?.root === root && this.current.projectId === projectId ? this.current : new ProjectOriginals(root, projectId, this.cache)
  }
  async respond(request: Request & { initiatorOrigin?: string }, appUrl: string): Promise<Response> {
    const scope = this.current, source = new URL(appUrl)
    const origin = request.headers.get('origin'), initiator = request.initiatorOrigin
    const trusted = (value: string) => source.protocol === 'file:' ? ['null', 'file://'].includes(value)
      : ['http:', 'https:'].includes(source.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(source.hostname) && value === source.origin
    if (!scope || request.method !== 'GET' || (!origin && !initiator) || (origin && !trusted(origin)) || (initiator && !trusted(initiator))) {
      return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } })
    }
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': origin ?? '*' }
    const unavailable = () => new Response(null, { status: 404, headers })
    let ref: Original
    try { ref = scope.reference(request.url) } catch { return unavailable() }
    if (this.serving >= 4) await new Promise<void>(resolve => this.waiting.push(resolve))
    else this.serving++
    try {
      if (scope !== this.current || request.signal.aborted) return unavailable()
      const bytes = await scope.bytes(ref)
      if (scope !== this.current || request.signal.aborted) return unavailable()
      const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close() } })
      return new Response(body, { headers: { ...headers, 'Content-Type': ref.mimeType, 'Content-Length': String(bytes.length) } })
    } catch { return unavailable() }
    finally {
      const next = this.waiting.shift()
      if (next) next(); else this.serving--
    }
  }
}

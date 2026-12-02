import { win32 } from 'node:path'
import { TRIPO_OPERATIONS } from '../../shared/tripoCatalog'
import { normalizeTripoKey } from './credentials'
import { apiRequest, discard, privateRequest, readLimited, record, safeDetail, storageUrl, TripoRejectedError, TripoTransportError, withDeadline } from './clientHttp'
export { TripoRejectedError } from './clientHttp'

export interface TripoRemoteTask {
  status: string
  type?: string
  progress?: number
  output: Record<string, unknown>
  credits?: number
  error?: string
}

const submitPaths = new Set(TRIPO_OPERATIONS.map(o => o.path).filter(path => path.startsWith('/')))
const redirects = new Set([301, 302, 303, 307, 308])
const taskStates = new Set(['queued', 'running', 'success', 'failed', 'cancelled', 'canceled', 'banned', 'expired'])
const reservedId = /^(?:file|tsk|sk|tcli)_/i
const taskId = (v: unknown, key: string): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(v) && !reservedId.test(v) && !v.includes(key)
const finiteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const json = (value: Record<string, unknown>): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
const transferTime = 5 * 60_000
const imageFormats: Readonly<Record<string, string>> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }
const modelFormats = new Set(['glb', 'gltf', 'fbx', 'obj', 'stl'])

export function tripoUploadPlan(name: string, mime: string, size: number) {
  const file = win32.basename(name)
  if (!file || file.length > 255 || /[\x00-\x1f\x7f]/.test(file)) throw new TripoTransportError('Invalid Tripo upload filename.')
  const ext = win32.extname(file).slice(1).toLowerCase()
  const image = Object.hasOwn(imageFormats, mime) ? imageFormats[mime] : undefined
  if (!image && (!modelFormats.has(ext) || mime.startsWith('image/'))) {
    throw new TripoTransportError('Unsupported Tripo upload format. Use a PNG, JPEG, WebP, GLB, glTF, FBX, OBJ, or STL file.')
  }
  if (!Number.isSafeInteger(size) || size <= 0) throw new TripoTransportError('The Tripo upload is empty or has an invalid size.')
  const mb = image ? 20 : 150
  if (size > mb * 1_000_000) throw new TripoTransportError('Tripo uploads of this type must not exceed ' + mb + ' MB.')
  const filename = image && ext !== image && !(image === 'jpeg' && ext === 'jpg') ? file + '.' + image : file
  const type = image !== undefined || /^model\/[A-Za-z0-9.+-]+$/.test(mime) ? mime : 'application/octet-stream'
  return { filename, type, format: image ?? ext, presign: image === 'webp' || size > 60_000_000 }
}

function fileToken(data: Record<string, unknown>) {
  if (typeof data.file_token !== 'string' || !/^file_[A-Za-z0-9_-]{1,250}$/.test(data.file_token)) throw new TripoTransportError('Tripo did not return a valid file token.')
  return data.file_token
}

export class TripoClient {
  readonly #key: string
  constructor(key: string, private readonly fetchImpl: typeof fetch = fetch) { this.#key = normalizeTripoKey(key) }

  private api(path: string, init: RequestInit, signal?: AbortSignal, ms?: number) {
    return apiRequest(this.fetchImpl, this.#key, path, init, signal, ms)
  }

  async upload(bytes: Uint8Array, name: string, mime: string, signal?: AbortSignal): Promise<string> {
    const { filename, type, format, presign } = tripoUploadPlan(name, mime, bytes.byteLength)
    // A Node Buffer often shares a larger pool. Only the selected byte range belongs in the upload.
    const view = bytes.buffer instanceof ArrayBuffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : Uint8Array.from(bytes)
    const blob = new Blob([view], { type })
    if (!presign) {
      const body = new FormData()
      body.append('file', blob, filename)
      return fileToken(await this.api('/files', { method: 'POST', body }, signal, transferTime))
    }
    const data = await this.api('/files/presign', json({ format }), signal)
    const token = fileToken(data), target = storageUrl(data.presigned_url)
    await withDeadline(signal, transferTime, async deadline => {
      const response = await this.fetchImpl(target, { ...privateRequest, method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: blob, signal: deadline })
      discard(response)
      if (redirects.has(response.status)) throw new TripoTransportError('Refused a redirect while uploading to Tripo storage.')
      if (!response.ok) throw new TripoTransportError('Tripo storage upload failed (HTTP ' + response.status + ').')
    })
    return token
  }

  async submit(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    if (!submitPaths.has(path)) throw new TripoTransportError('Unsupported Tripo task endpoint.')
    try {
      const data = await this.api(path, json(body), signal)
      if (!taskId(data.task_id, this.#key)) throw new TripoTransportError('Tripo did not return a valid task ID.')
      return data.task_id
    } catch (error) {
      if (error instanceof TripoRejectedError || (error instanceof DOMException && error.name === 'AbortError')) throw error
      const detail = error instanceof TripoTransportError || error instanceof DOMException && error.name === 'TimeoutError' ? error.message : 'Tripo submission was interrupted.'
      throw new TripoTransportError(detail + ' The task may still run. Mura has not retried it.')
    }
  }

  async task(id: string, signal?: AbortSignal): Promise<TripoRemoteTask> {
    if (!taskId(id, this.#key)) throw new TripoTransportError('Invalid Tripo task ID.')
    const data = await this.api('/tasks/' + id, { method: 'GET' }, signal)
    if (data.task_id !== undefined && data.task_id !== id) throw new TripoTransportError('Tripo returned a different task ID.')
    if (typeof data.status !== 'string' || !data.status) throw new TripoTransportError('Tripo did not return a task status.')
    const result: TripoRemoteTask = { status: taskStates.has(data.status) ? data.status : 'unknown', output: record(data.output) ? data.output : {} }
    if (taskId(data.type, this.#key) && /^[a-z][a-z0-9_]{0,63}$/.test(data.type)) result.type = data.type
    if (finiteNumber(data.progress) && Number.isInteger(data.progress) && data.progress >= 0 && data.progress <= 100) result.progress = data.progress
    if (finiteNumber(data.credits_consumed) && data.credits_consumed >= 0) result.credits = data.credits_consumed
    const message = safeDetail(data.error_message, this.#key)
    const code = finiteNumber(data.error_code) && Number.isSafeInteger(data.error_code) ? data.error_code : undefined
    if (message || code !== undefined) result.error = [message, code !== undefined ? 'Tripo task error ' + code : ''].filter(Boolean).join(' - ')
    return result
  }

  async download(raw: string, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
    return downloadTripoFile(this.fetchImpl, raw, limit, signal)
  }

  async balance(signal?: AbortSignal): Promise<{ balance: number; frozen: number }> {
    const data = await this.api('/account/balance', { method: 'GET' }, signal)
    if (!finiteNumber(data.balance) || !finiteNumber(data.frozen)) throw new TripoTransportError('Tripo did not return a valid credit balance.')
    return { balance: data.balance, frozen: data.frozen }
  }
}

export async function downloadTripoFile(fetchImpl: typeof fetch, raw: string, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
  if (!Number.isSafeInteger(limit) || limit <= 0 || limit > 256 * 1024 * 1024) throw new TripoTransportError('Invalid Tripo download size limit.')
  let url = storageUrl(raw)
  return withDeadline(signal, transferTime, async deadline => {
    for (let hops = 0; ; hops++) {
      const response = await fetchImpl(url, { ...privateRequest, method: 'GET', signal: deadline })
      if (redirects.has(response.status)) {
        discard(response)
        if (hops >= 3) throw new TripoTransportError('Too many redirects while downloading from Tripo storage.')
        url = storageUrl(response.headers.get('location'), url)
        continue
      }
      if (!response.ok || response.status === 206) {
        discard(response)
        const advice = response.status === 403 ? ' Resume the existing task to request a fresh download link.' : ''
        throw new TripoTransportError('Tripo storage download failed (HTTP ' + response.status + ').' + advice)
      }
      return readLimited(response, limit, deadline)
    }
  })
}

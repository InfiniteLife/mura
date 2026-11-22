export class TripoTransportError extends Error {}
/** A definite API rejection, unlike an interrupted POST whose outcome is unknown. */
export class TripoRejectedError extends TripoTransportError {}

export const privateRequest: RequestInit = {
  redirect: 'manual', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
}
const maxJson = 1024 * 1024
const apiBase = 'https://openapi.tripo3d.ai/v3'

export async function withDeadline<T>(caller: AbortSignal | undefined, ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const timeout = AbortSignal.timeout(ms)
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout
  try {
    signal.throwIfAborted()
    return await run(signal)
  } catch (error) {
    if (caller?.aborted) throw new DOMException('Stopped waiting for Tripo.', 'AbortError')
    if (timeout.aborted) throw new DOMException('The Tripo request timed out.', 'TimeoutError')
    if (error instanceof TripoTransportError) throw error
    // Fetch and JSON errors can contain a signed URL, a raw body, or a request header.
    throw new TripoTransportError('Could not complete the Tripo network request. Check the connection.')
  }
}

export const discard = (response: Response) => { void response.body?.cancel().catch(() => {}) }

export async function readLimited(response: Response, limit: number, signal: AbortSignal): Promise<Uint8Array> {
  if (!response.body) throw new TripoTransportError('Tripo returned an empty response.')
  const length = response.headers.get('content-length')
  const declared = length !== null && /^\d+$/.test(length) ? Number(length) : undefined
  if (declared !== undefined && declared > limit) {
    discard(response)
    throw new TripoTransportError('The Tripo response exceeds the size limit.')
  }
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once: true })
  let total = 0, finished = false
  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) { finished = true; break }
      total += value.byteLength
      if (total > limit) throw new TripoTransportError('The Tripo response exceeds the size limit.')
      if (value.byteLength) chunks.push(value)
    }
    const encoding = response.headers.get('content-encoding')
    if (declared !== undefined && (!encoding || encoding === 'identity') && declared !== total) {
      throw new TripoTransportError('The Tripo response was incomplete.')
    }
    if (total === 0) throw new TripoTransportError('Tripo returned an empty response.')
    const buffer = Buffer.concat(chunks, total)
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!finished) cancel()
    reader.releaseLock()
  }
}

// Do not forward an upstream diagnostic if it looks like request data, a key, or a signed URL.
export function safeDetail(value: unknown, key: string): string {
  if (typeof value !== 'string' || value.length > 400 || value.includes(key) ||
      /[/?#&=@%\\{}\[\]\x00-\x1f]|\bbearer\b|\b(?:file|tsk|tcli|sk)_|\b(?:signature|credential|token)\b|[a-z0-9_+-]{32}/i.test(value)) return ''
  return value.trim()
}

export const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function reason(status: number, code: number | undefined) {
  if (code === 2010) return 'Insufficient Tripo API credits.'
  if (status === 401 || code === 2 || code === 1002) return 'Check the Tripo API key in AI connections.'
  if (status === 429 || code === 1007 || code === 2000) return 'The account reached a rate or concurrency limit.'
  if (code === 2001) return 'The task was not found for this API key.'
  return ''
}

export async function apiRequest(fetchImpl: typeof fetch, key: string, path: string, init: RequestInit, caller?: AbortSignal, ms = 30_000): Promise<Record<string, unknown>> {
  return withDeadline(caller, ms, async signal => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + key)
    const response = await fetchImpl(apiBase + path, { ...privateRequest, ...init, headers, signal })
    if (response.status >= 300 && response.status < 400) {
      discard(response)
      throw new TripoTransportError('Refused a redirect from the authenticated Tripo API.')
    }
    let envelope: unknown
    try { envelope = JSON.parse(new TextDecoder().decode(await readLimited(response, maxJson, signal))) }
    catch (error) {
      if (signal.aborted) throw error
      if (response.ok) throw error instanceof TripoTransportError ? error : new TripoTransportError('Tripo returned an invalid API response.')
    }
    const code = record(envelope) && typeof envelope.code === 'number' && Number.isSafeInteger(envelope.code) ? envelope.code : undefined
    if (!response.ok || (code !== undefined && code !== 0)) {
      const definite = response.status < 500 && (response.status >= 400 || code !== undefined && code !== 0)
      const ErrorClass = definite ? TripoRejectedError : TripoTransportError
      const detail = (record(envelope) && safeDetail(envelope.message, key)) || reason(response.status, code)
      throw new ErrorClass(('Tripo request failed (HTTP ' + response.status + (code !== undefined ? ', code ' + code : '') + '). ' + detail).trimEnd())
    }
    if (code !== 0 || !record(envelope) || !record(envelope.data)) throw new TripoTransportError('Tripo returned an invalid API response.')
    return envelope.data
  })
}

export function storageUrl(value: unknown, base?: URL): URL {
  if (typeof value === 'string' && value.length > 0 && value.length <= 16_384) {
    let url: URL | undefined
    try { url = new URL(value, base) } catch { /* Do not echo a malformed signed URL. */ }
    if (url && url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash) {
      // Current API CDN, Tripo regional data distribution, and Tripo's documented US-West-2 bucket only.
      const host = url.hostname
      if (host === 'cdn.tripo3d.ai' || host === 'tripo-data.rg1.data.tripo3d.com' || host === 'tripo-data.rg1.data.tripo3d.ai' ||
          host === 'tripo-data.s3.us-west-2.amazonaws.com' || host === 'tripo-data.s3.amazonaws.com' ||
          (host === 's3.us-west-2.amazonaws.com' && url.pathname.startsWith('/tripo-data/'))) return url
    }
  }
  throw new TripoTransportError('Tripo returned an unrecognized or insecure storage URL. No request was sent to that destination.')
}

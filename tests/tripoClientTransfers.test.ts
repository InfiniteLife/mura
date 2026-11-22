import { afterEach, expect, test, vi } from 'vitest'
import { TripoClient } from '../src/main/tripo/client'

const key = 'transfer-fixture-key'
const cdn = 'https://cdn.tripo3d.ai/output/model.glb?Signature=fixture'
const object = 'https://tripo-data.s3.us-west-2.amazonaws.com/asset.glb?X-Amz-Signature=fixture'
const ok = (data: unknown) => Response.json({ code: 0, data })
const binary = new Uint8Array([1, 2, 3])
afterEach(() => { vi.restoreAllMocks() })

test('uses the v3 presign flow for original WebP bytes; the API key does not accompany the storage PUT', async () => {
  const requests: Request[] = []
  const client = new TripoClient(key, async (url, init) => {
    const request = new Request(url, init)
    requests.push(request)
    return request.method === 'POST' ? ok({ file_token: 'file_webp', presigned_url: object, expires_in: 1800 }) : new Response(null, { status: 200 })
  })
  expect(await client.upload(binary, 'reference.webp', 'image/webp')).toBe('file_webp')
  expect(requests.map(r => [r.method, r.url])).toEqual([
    ['POST', 'https://openapi.tripo3d.ai/v3/files/presign'], ['PUT', object],
  ])
  expect(await requests[0].json()).toEqual({ format: 'webp' })
  expect(requests[0].headers.get('Authorization')).toBe('Bearer ' + key)
  expect(requests[1].headers.get('Authorization')).toBeNull()
  expect(requests[1].headers.get('Content-Type')).toBe('application/octet-stream')
  expect(requests[1].credentials).toBe('omit')
  expect(requests[1].redirect).not.toBe('follow')
  expect(new Uint8Array(await requests[1].arrayBuffer())).toEqual(binary)
})

test('never PUTs private inputs to an arbitrary presign destination or replays a redirected PUT', async () => {
  for (const target of ['https://another-bucket.s3.amazonaws.com/key', object]) {
    const destinations: string[] = []
    const client = new TripoClient(key, async (url, init) => {
      destinations.push(String(url))
      if (init?.method === 'PUT') return Response.redirect('https://outside.invalid/new', 307)
      return ok({ file_token: 'file_webp', presigned_url: target, expires_in: 1800 })
    })
    await expect(client.upload(binary, 'input.webp', 'image/webp')).rejects.toThrow(/storage|redirect/i)
    expect(destinations).toHaveLength(target === object ? 2 : 1)
  }
})

test('downloads exact bytes through individually checked HTTPS hops with no key, cookies or referrer', async () => {
  const requests: Request[] = []
  const client = new TripoClient(key, async (url, init) => {
    const request = new Request(url, init)
    requests.push(request)
    return requests.length === 1 ? Response.redirect(object, 302) : new Response(binary)
  })
  expect(await client.download(cdn, 3)).toEqual(binary)
  expect(requests.map(r => r.url)).toEqual([cdn, object])
  for (const r of requests) {
    expect(r.method).toBe('GET')
    expect(r.credentials).toBe('omit')
    expect(r.referrerPolicy).toBe('no-referrer')
    expect(r.redirect).toBe('manual')
    expect(r.headers.has('authorization') || r.headers.has('cookie') || r.headers.has('referer')).toBe(false)
  }
})

test('allows Tripo regional object storage but refuses arbitrary domains, buckets, credentials and ports', async () => {
  const sent: string[] = []
  const client = new TripoClient(key, async url => { sent.push(String(url)); return new Response(binary) })
  const regional = 'https://tripo-data.rg1.data.tripo3d.com/output/file'
  expect(await client.download(regional, 10)).toEqual(binary)
  for (const url of ['http://cdn.tripo3d.ai/file', 'file:///C:/Windows/file', 'https://127.0.0.1/blob',
    'https://other.s3.us-west-2.amazonaws.com/file', 'https://s3.us-west-2.amazonaws.com/other/object',
    'https://user:pass@cdn.tripo3d.ai/file', 'https://cdn.tripo3d.ai:444/file', 'https://cdn.tripo3d.ai.outside.invalid/file']) {
    await expect(client.download(url, 10)).rejects.toThrow(/storage|download host/i)
  }
  expect(sent).toEqual([regional])
})

test('refuses an unsafe redirect before issuing the second download, and stops redirect loops', async () => {
  for (const target of ['https://localhost/?X-Amz-Signature=secret-value', cdn]) {
    const sent: string[] = []
    const client = new TripoClient(key, async url => { sent.push(String(url)); return Response.redirect(target, 302) })
    const error = await client.download(cdn, 10).catch(e => e)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).not.toMatch(/signature|secret-value|https:|transfer-fixture/i)
    expect(sent.length).toBeLessThanOrEqual(5)
    if (target.includes('localhost')) expect(sent).toEqual([cdn])
  }
})

test('limits declared and chunked downloads before accumulating oversize content, cancelling the response', async () => {
  for (const declared of [true, false]) {
    let cancelled = false
    const response = new Response(new ReadableStream({
      start(stream) { stream.enqueue(new Uint8Array([1, 2])); stream.enqueue(new Uint8Array([3, 4])) },
      cancel() { cancelled = true },
    }), { headers: declared ? { 'Content-Length': '9000000000' } : {} })
    const client = new TripoClient(key, async () => response)
    await expect(client.download(cdn, 3)).rejects.toThrow(/large|size|limit/i)
    expect(cancelled).toBe(true)
  }
  const network = vi.fn(async () => new Response(binary))
  const client = new TripoClient(key, network)
  for (const limit of [NaN, 0, Infinity, 1024 ** 4]) await expect(client.download(cdn, limit)).rejects.toThrow(/limit|size/i)
  expect(network).not.toHaveBeenCalled()
})

test('reports expired or truncated results, not storage error documents or partial bytes', async () => {
  const expired = new TripoClient(key, async () => new Response(cdn, { status: 403 }))
  const error = await expired.download(cdn, 10).catch(e => e)
  expect(error.message).toMatch(/403/)
  expect(error.message).not.toMatch(/Signature|https:/)
  const truncated = new TripoClient(key, async () => new Response(binary, { headers: { 'Content-Length': '4' } }))
  await expect(truncated.download(cdn, 10)).rejects.toThrow(/truncated|incomplete|length/i)
})

test('honors cancellation before sending, during body streaming, and applies a real deadline without user cancellation', async () => {
  const before = vi.fn(async () => ok({ task_id: 'unexpected' }))
  const early = new TripoClient(key, before)
  await expect(early.submit('/generation/text-to-image', {}, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  expect(before).not.toHaveBeenCalled()
  const realTimeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    expect(ms).toBeGreaterThan(0)
    expect(ms).toBeLessThanOrEqual(15 * 60_000)
    return realTimeout(30)
  })
  for (const stop of ['deadline', 'cancel']) {
    let cancelled = false
    const controller = new AbortController()
    const client = new TripoClient(key, async () => {
      if (stop === 'cancel') setTimeout(() => controller.abort('private cancellation detail'), 1)
      return new Response(new ReadableStream({ start(stream) { stream.enqueue(binary) }, cancel() { cancelled = true } }))
    })
    await expect(client.download(cdn, 10, stop === 'cancel' ? controller.signal : undefined)).rejects.toMatchObject({
      name: stop === 'cancel' ? 'AbortError' : 'TimeoutError',
    })
    expect(cancelled).toBe(true)
  }
})

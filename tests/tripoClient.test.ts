import { expect, test } from 'vitest'
import { TripoClient, TripoRejectedError, tripoUploadPlan } from '../src/main/tripo/client'

const key = 'inert-fixture-key'
const id = '123e4567-e89b-42d3-a456-426614174000'
const imageUrl = 'https://cdn.tripo3d.ai/output/art.png?Signature=fixture-only'
const ok = (data: unknown) => Response.json({ code: 0, data })
function fixture(respond: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = []
  const client = new TripoClient(key, async (url, init) => {
    const request = new Request(url, init)
    requests.push(request)
    return respond(request)
  })
  return { client, requests }
}

test.each([
  ['C:\\private-dir\\board.png', 'board.png', 'image/png'],
  ['model.glb', 'model.glb', 'model/gltf-binary'],
  ['mesh.fbx', 'mesh.fbx', 'application/octet-stream'],
])('multipart upload sends the exact selected bytes of %s without exposing its local path', async (name, expected, mime) => {
  const original = new Uint8Array([9, 4, 7, 8]).subarray(1, 3)
  const { client, requests } = fixture(() => ok({ file_token: 'file_abc123' }))
  expect(await client.upload(original, name, mime)).toBe('file_abc123')
  expect(requests).toHaveLength(1)
  const request = requests[0]
  expect(request.url).toBe('https://openapi.tripo3d.ai/v3/files')
  expect(request.method).toBe('POST')
  expect(request.headers.get('Authorization')).toBe('Bearer ' + key)
  const form = await request.formData()
  const file = form.get('file') as File
  expect([...form.keys()]).toEqual(['file'])
  expect(file.name).toBe(expected)
  expect(file.type).toBe(mime)
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([4, 7]))
})

test('upload refuses empty, oversized, and unsupported inputs before any network request', async () => {
  const { client, requests } = fixture(() => ok({ file_token: 'file_a' }))
  await expect(client.upload(new Uint8Array(), 'empty.png', 'image/png')).rejects.toThrow(/empty/i)
  await expect(client.upload(new Uint8Array(21 * 1024 ** 2), 'large.jpg', 'image/jpeg')).rejects.toThrow(/20 MB/i)
  await expect(client.upload(new Uint8Array(1), 'scene.blend', 'application/octet-stream')).rejects.toThrow(/format|GLB|support/i)
  expect(requests).toHaveLength(0)
})

test('can preflight exact byte limits and transfer method without reading a model into memory', () => {
  expect(tripoUploadPlan('asset.glb', 'model/gltf-binary', 60_000_000).presign).toBe(false)
  expect(tripoUploadPlan('asset.glb', 'model/gltf-binary', 60_000_001).presign).toBe(true)
  expect(tripoUploadPlan('asset.glb', 'model/gltf-binary', 150_000_000).presign).toBe(true)
  expect(() => tripoUploadPlan('asset.glb', 'model/gltf-binary', 150_000_001)).toThrow(/150 MB/i)
})

test('submits one authenticated v3 task, then normalizes its status, actual credits and native result fields', async () => {
  let submitted: unknown
  const { client, requests } = fixture(async request => {
    if (request.method === 'POST') {
      submitted = await request.json()
      return ok({ task_id: id })
    }
    return ok({ task_id: id, type: 'text_to_image', status: 'success', progress: 100, output: { generated_image_url: imageUrl },
      credits_consumed: 5.01, created_at: '2026-04-28T12:00:00Z', completed_at: '2026-04-28T12:01:30Z' })
  })
  expect(requests).toHaveLength(0)
  const task = await client.submit('/generation/text-to-image', { model: 'banana', prompt: 'prop reference' })
  expect(task).toBe(id)
  expect(await client.task(task)).toEqual({ status: 'success', type: 'text_to_image', progress: 100, output: { generated_image_url: imageUrl }, credits: 5.01 })
  expect(requests.map(r => [r.method, r.url])).toEqual([
    ['POST', 'https://openapi.tripo3d.ai/v3/generation/text-to-image'],
    ['GET', 'https://openapi.tripo3d.ai/v3/tasks/' + id],
  ])
  expect(submitted).toEqual({ model: 'banana', prompt: 'prop reference' })
  expect(requests.every(r => r.headers.get('Authorization') === 'Bearer ' + key && r.redirect !== 'follow')).toBe(true)
})

test('refuses unknown submission endpoints, path-injecting task IDs, and cross-task replies', async () => {
  const { client, requests } = fixture(() => ok({ task_id: 'different-task', status: 'success', output: {} }))
  for (const path of ['https://outside.invalid/submit', '//outside.invalid', '/account/usage', '/files', '/generation/../models/convert']) {
    await expect(client.submit(path, {})).rejects.toThrow(/endpoint|operation/i)
  }
  for (const value of ['', '../models/import', 'abc?key=value', 'https://outside.invalid']) await expect(client.task(value)).rejects.toThrow(/task ID/i)
  expect(requests).toHaveLength(0)
  await expect(client.task('expected-task')).rejects.toThrow(/different|mismatch/i)
})

test('surfaces nonzero provider codes and HTTP errors without replaying any POST or exposing secrets', async () => {
  for (const status of [200, 403, 503]) {
    const { client, requests } = fixture(() => Response.json({ code: 2010, message: 'Insufficient credits; ' + key + ' ' + imageUrl }, { status }))
    const error = await client.submit('/generation/text-to-model', {}).catch(e => e)
    expect(error).toBeInstanceOf(Error)
    expect(error instanceof TripoRejectedError).toBe(status < 500)
    expect(error.message).toMatch(/2010/)
    expect(error.message).toMatch(/credit/i)
    expect(error.message).not.toContain(key)
    expect(error.message).not.toMatch(/Signature|fixture-only|https:/i)
    expect(requests).toHaveLength(1)
  }
  const { client, requests } = fixture(() => { throw new Error('socket lost: ' + key + ' ' + imageUrl) })
  const error = await client.submit('/generation/image-to-model', {}).catch(e => e)
  expect(error.message).toMatch(/not retried|not retry|may still/i)
  expect(error).not.toBeInstanceOf(TripoRejectedError)
  expect(error.message).not.toContain(key)
  expect(error.message).not.toContain(imageUrl)
  expect(requests).toHaveLength(1)
})

test('never follows a redirect on an authenticated API call even when the destination looks trusted', async () => {
  const { client, requests } = fixture(() => Response.redirect(imageUrl, 307))
  await expect(client.submit('/generation/text-to-image', {})).rejects.toThrow(/redirect/i)
  expect(requests).toHaveLength(1)
  expect(requests[0].redirect).not.toBe('follow')
})

test('preserves unknown polling states and makes a failed task reason safe for display', async () => {
  const { client } = fixture(() => ok({ task_id: id, status: 'unknown', progress: null }))
  expect(await client.task(id)).toEqual({ status: 'unknown', output: {} })
  const failure = fixture(() => ok({ task_id: id, status: 'failed', error_code: 9001, credits_consumed: 0,
    error_message: 'Invalid input; Bearer ' + key + '; file_private-token; ' + imageUrl }))
  const task = await failure.client.task(id)
  expect(task).toMatchObject({ status: 'failed', output: {}, credits: 0 })
  expect(task.error).toMatch(/9001/)
  expect(task.error).not.toMatch(/inert-fixture|private-token|fixture-only|https:/)
})

test('does not persist arbitrary text, URLs or tokens as task provenance', async () => {
  for (const type of [imageUrl, 'tsk_fixture', 'new\ntype', 'a'.repeat(200)]) {
    const { client } = fixture(() => ok({ task_id: id, status: 'running', type }))
    expect((await client.task(id)).type).toBeUndefined()
  }
  for (const task_id of [key, 'tsk_not-a-task', 'file_not-a-task']) {
    const { client } = fixture(() => ok({ task_id }))
    await expect(client.submit('/generation/text-to-image', {})).rejects.toThrow(/task ID/i)
  }
})

test('rejects missing, malformed and oversized API payloads without exposing raw upstream responses', async () => {
  for (const response of [ok({ task_id: 'https://outside.invalid?Signature=private' }), ok({}), Response.json({ data: { task_id: id } }),
    new Response('not json ' + key), new Response('x'.repeat(1024 * 1024 + 1))]) {
    const { client } = fixture(() => response)
    const error = await client.submit('/generation/text-to-image', {}).catch(e => e)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).not.toMatch(/https:|inert-fixture|Signature|not json/)
  }
  const badUpload = fixture(() => ok({ file_token: 'https://outside.invalid?Signature=private' }))
  await expect(badUpload.client.upload(new Uint8Array([1]), 'a.png', 'image/png')).rejects.toThrow(/token/i)
})

test('credit balance is available only when requested and never guessed for malformed data', async () => {
  const { client, requests } = fixture(() => ok({ balance: 40.5, frozen: 0.25 }))
  expect(requests).toHaveLength(0)
  expect(await client.balance()).toEqual({ balance: 40.5, frozen: 0.25 })
  expect(requests[0].url).toBe('https://openapi.tripo3d.ai/v3/account/balance')
  await expect(fixture(() => ok({ balance: '100' })).client.balance()).rejects.toThrow(/balance/i)
})

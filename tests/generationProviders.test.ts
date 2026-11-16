import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { CodexRpc } from '../src/main/generation/codexProtocol'
import { readCodexImage } from '../src/main/generation/codex'
import { inspectWorkflow, runComfy, unloadComfyModels } from '../src/main/generation/comfyui'
import type { ProviderInput } from '../src/main/generation/types'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=', 'base64')
const cleanup: (() => Promise<unknown>)[] = []
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn() })

describe('Codex protocol', () => {
  it('imports only actual image artifacts inside the generation directory', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mura-codex-output-'))
    cleanup.push(() => rm(directory, { recursive: true, force: true }))
    const path = join(directory, 'result.png'); await writeFile(path, png)
    expect((await readCodexImage({ status: 'completed', savedPath: path }, directory)).data.equals(png)).toBe(true)
    await expect(readCodexImage({ status: 'completed', savedPath: resolve('package.json') }, directory)).rejects.toThrow(/outside/i)
    await expect(readCodexImage({ status: 'failed', failure: { type: 'usageLimitExceeded' } }, directory)).rejects.toThrow(/usageLimitExceeded/)
    await expect(readCodexImage({ status: 'completed', result: Buffer.from('not an image').toString('base64') }, directory)).rejects.toThrow(/image/i)
  })
  it('matches RPC responses and exposes provider errors', async () => {
    const rpc = new CodexRpc(process.execPath, [resolve('tests/fixtures/codex-protocol.cjs')], process.cwd())
    cleanup.push(() => rpc.close())
    expect(await rpc.request('echo', { prompt: 'a lantern' })).toEqual({ received: { prompt: 'a lantern' } })
    await expect(rpc.request('reject', {})).rejects.toThrow(/Invalid request/)
  })
  it('rejects pending work when the owned process exits', async () => {
    const rpc = new CodexRpc(process.execPath, [resolve('tests/fixtures/codex-protocol.cjs')], process.cwd())
    cleanup.push(() => rpc.close())
    await expect(rpc.request('exit', {})).rejects.toThrow(/exit.*7/i)
  })
})

async function fixture(options: { fail?: boolean; paid?: boolean; pending?: boolean; cancelFails?: boolean; queue?: unknown; freeFails?: boolean } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'mura-provider-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const reference = join(directory, 'reference.png'); await writeFile(reference, png)
  let submitted: any, freed: any, uploaded = Buffer.alloc(0)
  const requests: string[] = []
  const catalog = {
    Text: { input: { required: { text: ['STRING', { multiline: true }] } }, api_node: options.paid },
    LoadImage: { input: { required: { image: [['reference.png'], { image_upload: true }] } } },
    SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING'] } }, output_node: true },
  }
  const server: Server = createServer(async (req, res) => {
    requests.push(req.url || '')
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const body = Buffer.concat(chunks)
    const send = (value: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)) }
    if (req.url === '/object_info') send(catalog)
    else if (req.url === '/queue') send(options.queue ?? { queue_running: [], queue_pending: [] })
    else if (req.url === '/free') { freed = { method: req.method, body: JSON.parse(body.toString()) }; res.statusCode = options.freeFails ? 500 : 200; res.end() }
    else if (req.url === '/upload/image') { uploaded = body; send({ name: 'uploaded.png', subfolder: '', type: 'input' }) }
    else if (req.url === '/prompt') { submitted = JSON.parse(body.toString()); if (options.fail) res.statusCode = 400; send(options.fail ? { error: 'Missing model', node_errors: { 1: 'not found' } } : { prompt_id: 'job-one' }) }
    else if (req.url === '/history/job-one') send(options.pending ? {} : { 'job-one': { status: { completed: true, status_str: 'success' }, outputs: { 3: { images: [{ filename: 'result.png', subfolder: '', type: 'output' }] } } } })
    else if (req.url === '/api/jobs/job-one/cancel') { if (options.cancelFails) res.statusCode = 404; send({ cancelled: !options.cancelFails }) }
    else if (req.url?.startsWith('/view?')) { res.setHeader('Content-Type', 'image/png'); res.end(png) }
    else { res.statusCode = 404; res.end() }
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  cleanup.push(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()) }))
  const url = `http://127.0.0.1:${(server.address() as any).port}`
  const graph = { '1': { class_type: 'Text', inputs: { text: 'before' } }, '2': { class_type: 'LoadImage', inputs: { image: 'reference.png' } }, '3': { class_type: 'SaveImage', inputs: { images: ['2', 0], filename_prefix: 'mura' } } }
  const input: ProviderInput = { directory, prompt: 'Warm amber lighting', references: [{ path: reference, name: 'reference.png', mimeType: 'image/png' }],
    config: { version: 1, provider: 'comfyui', prompt: '', workflow: { name: 'test', graph, promptInput: { nodeId: '1', input: 'text' }, imageInputs: [{ nodeId: '2', input: 'image' }] } },
    settings: { codexPath: '', comfyUrl: url }, signal: new AbortController().signal, progress: () => {} }
  return { url, graph, input, requests, submitted: () => submitted, uploaded: () => uploaded, freed: () => freed }
}

describe('ComfyUI adapter', () => {
  it('requests cached model unloading from an idle server and accepts its empty response', async () => {
    const f = await fixture()
    await unloadComfyModels(f.url)
    expect(f.freed()).toEqual({ method: 'POST', body: { unload_models: true, free_memory: true } })
    expect(f.requests).toEqual(['/queue', '/free'])
  })
  it('refuses to unload when the server has work, cannot report its queue, or rejects the request', async () => {
    for (const queue of [{ queue_running: [['job']], queue_pending: [] }, { queue_running: [], queue_pending: [['job']] }, {}]) {
      const f = await fixture({ queue })
      await expect(unloadComfyModels(f.url)).rejects.toThrow(/queue|work/i)
      expect(f.freed()).toBeUndefined()
    }
    const f = await fixture({ freeFails: true })
    await expect(unloadComfyModels(f.url)).rejects.toThrow(/500/)
    await expect(unloadComfyModels('https://example.com')).rejects.toThrow(/localhost|loopback/i)
  })
  it('discovers inputs from the catalog and keeps image paths distinct from text', async () => {
    const f = await fixture()
    const result = await inspectWorkflow(f.url, f.graph, 'Test')
    expect(result.inputs.map(i => [i.nodeId, i.input, i.kind])).toEqual([['1', 'text', 'text'], ['2', 'image', 'image']])
  })
  it('uploads original bytes, binds inputs, and retrieves the exact generated image', async () => {
    const f = await fixture(); const result = await runComfy(f.input)
    expect(result.images[0].data.equals(png)).toBe(true)
    expect(f.uploaded().includes(png)).toBe(true)
    expect(f.submitted().prompt['1'].inputs.text).toBe('Warm amber lighting')
    expect(f.submitted().prompt['2'].inputs.image).toBe('uploaded.png')
    expect(f.graph['1'].inputs.text).toBe('before')
  })
  it('surfaces validation errors instead of polling forever', async () => {
    const f = await fixture({ fail: true })
    await expect(runComfy(f.input)).rejects.toThrow(/Missing model/)
  })
  it('rejects paid nodes and extra reference images rather than silently dropping them', async () => {
    const f = await fixture({ paid: true })
    await expect(runComfy(f.input)).rejects.toThrow(/paid|partner/i)
    f.input.references.push(f.input.references[0])
    await expect(runComfy(f.input)).rejects.toThrow(/reference|input/i)
  })
  it('cancels by exact job ID and never interrupts unrelated work', async () => {
    const f = await fixture({ pending: true }), controller = new AbortController()
    f.input.signal = controller.signal
    f.input.progress = message => { if (message === 'Queued in ComfyUI...') controller.abort(new DOMException('Cancelled', 'AbortError')) }
    await expect(runComfy(f.input)).rejects.toMatchObject({ name: 'AbortError' })
    expect(f.requests).toContain('/api/jobs/job-one/cancel')
    expect(f.requests).not.toContain('/interrupt')
  })
  it('reports unsupported targeted cancellation instead of claiming the remote job stopped', async () => {
    const f = await fixture({ pending: true, cancelFails: true }), controller = new AbortController()
    f.input.signal = controller.signal
    f.input.progress = message => { if (message === 'Queued in ComfyUI...') controller.abort() }
    await expect(runComfy(f.input)).rejects.toThrow(/may still be running/i)
    expect(f.requests).not.toContain('/interrupt')
  })
})

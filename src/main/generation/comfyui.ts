import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { object, validateComfyWorkflow, validateGenerationSettings, type ComfyWorkflow, type WorkflowImport } from '../../shared/generation'
import type { ProviderInput, ProviderResult } from './types'
import { imageMime, responseBytes } from './images'
import { workflowReadiness } from './workflowLibrary'

async function json(url: string, path: string, options: RequestInit = {}): Promise<any> {
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000)
  const response = await fetch(url + path, { ...options, signal, redirect: 'error' })
  const data = await responseBytes(response, 32 * 1024 * 1024, false)
  let result: any
  try { result = JSON.parse(data.toString('utf8')) } catch { throw new Error('ComfyUI returned invalid JSON. Check the server address.') }
  if (!response.ok) throw new Error(`ComfyUI request failed (${response.status}): ${JSON.stringify(result)}`)
  return result
}
export async function comfyCatalog(url: string, signal?: AbortSignal): Promise<Record<string, any>> {
  validateGenerationSettings({ codexPath: '', comfyUrl: url })
  const catalog = await json(url, '/object_info', { signal })
  if (!object(catalog)) throw new Error('ComfyUI node catalog is unavailable.')
  return catalog
}
export async function unloadComfyModels(url: string): Promise<void> {
  validateGenerationSettings({ codexPath: '', comfyUrl: url })
  const queue = await json(url, '/queue')
  if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) throw new Error('ComfyUI could not report its queue. No models were unloaded.')
  if (queue.queue_running.length || queue.queue_pending.length) throw new Error('ComfyUI has running or queued work. Wait for it to finish before unloading models.')
  // ComfyUI acknowledges this with an empty response and frees memory in its worker.
  const response = await fetch(url + '/free', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(30000), redirect: 'error' })
  await response.body?.cancel()
  if (!response.ok) throw new Error(`ComfyUI model unload request failed (${response.status}).`)
}
function inspect(graph: ComfyWorkflow, name: string, catalog: Record<string, any>): WorkflowImport {
  const inputs: WorkflowImport['inputs'] = [], parameters: WorkflowImport['parameters'] = []
  for (const [nodeId, node] of Object.entries(graph)) {
    const definition = catalog[node.class_type]
    if (!object(definition)) throw new Error(`ComfyUI is missing node ${node.class_type}. Install its required node pack explicitly.`)
    if (definition.api_node) throw new Error('Paid partner nodes are not enabled in this local ComfyUI connector.')
    const fields = { ...definition.input?.required, ...definition.input?.optional }
    for (const [input, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value)) continue
      const field = fields[input]
      if (!Array.isArray(field)) continue
      const image = field[1]?.image_upload || node.class_type === 'LoadImage' && input === 'image'
      if (image || field[0] === 'STRING' && (field[1]?.multiline || /prompt|text/i.test(input))) inputs.push({ nodeId, input, kind: image ? 'image' : 'text', title: `${node._meta?.title || node.class_type} / ${input}` })
      if (!image && ['string', 'number', 'boolean'].includes(typeof value)) {
        const kind = Array.isArray(field[0]) ? 'choice' : typeof value as 'string' | 'number' | 'boolean'
        parameters.push({ nodeId, input, title: `${node._meta?.title || node.class_type} / ${input}`, kind,
          choices: kind === 'choice' ? field[0].filter((v: unknown) => typeof v === 'string' || typeof v === 'number') : undefined,
          min: field[1]?.min, max: field[1]?.max, step: field[0] === 'INT' ? 1 : field[1]?.step })
      }
    }
  }
  return { name, graph, inputs, parameters }
}
export async function inspectWorkflow(url: string, value: ComfyWorkflow, name: string): Promise<WorkflowImport> {
  const graph = validateComfyWorkflow(value)
  return inspect(graph, name, await comfyCatalog(url))
}
export async function runComfy(input: ProviderInput): Promise<ProviderResult> {
  const { workflow } = input.config
  if (!workflow) throw new Error('Choose an API-format ComfyUI workflow first.')
  if (input.references.length !== workflow.imageInputs.length) throw new Error(`This workflow has ${workflow.imageInputs.length} connected image input slots, but the node has ${input.references.length} reference images.`)
  const graph = validateComfyWorkflow(workflow.graph), url = input.settings.comfyUrl
  const catalog = await comfyCatalog(url, input.signal), readiness = workflowReadiness(graph, catalog)
  if (readiness.state !== 'ready') throw new Error(readiness.message)
  const inspected = inspect(graph, workflow.name, catalog)
  const bind = (binding: { nodeId: string; input: string }, kind: 'text' | 'image', value: string) => {
    if (!inspected.inputs.some(field => field.nodeId === binding.nodeId && field.input === binding.input && field.kind === kind)) throw new Error('A workflow input is no longer available. Re-select its binding in Details.')
    graph[binding.nodeId].inputs[binding.input] = value
  }
  if (workflow.promptInput) bind(workflow.promptInput, 'text', input.prompt)
  else if (input.prompt.trim()) throw new Error('Select the workflow text input that should receive the connected prompt.')
  for (let index = 0; index < input.references.length; index++) {
    const ref = input.references[index], data = await readFile(ref.path), form = new FormData()
    imageMime(data)
    form.set('image', new Blob([new Uint8Array(data)], { type: ref.mimeType }), `${randomUUID()}.${ref.mimeType.split('/')[1]}`)
    form.set('overwrite', 'false')
    const uploaded = await json(url, '/upload/image', { method: 'POST', body: form, signal: input.signal })
    if (typeof uploaded.name !== 'string' || uploaded.type !== 'input') throw new Error('ComfyUI did not confirm the uploaded reference.')
    bind(workflow.imageInputs[index], 'image', uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name)
  }
  const clientId = randomUUID()
  let promptId = '', socket: WebSocket | undefined
  const send = (path: string, body: unknown, signal?: AbortSignal) => json(url, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  try {
    socket = new WebSocket(`${url.replace(/^http/, 'ws')}/ws?clientId=${clientId}`)
    socket.onmessage = event => {
      if (typeof event.data !== 'string') return
      try {
        const message = JSON.parse(event.data), data = message.data
        if (!promptId || data?.prompt_id !== promptId) return
        if (message.type === 'progress' && Number.isFinite(data.value) && data.max > 0) input.progress(`Sampling ${data.value} / ${data.max}`, Math.max(0, Math.min(1, data.value / data.max)))
        else if (message.type === 'executing' && data.node) input.progress(`Running ${graph[data.node]?._meta?.title || graph[data.node]?.class_type || 'workflow'}...`)
      } catch { /* Binary previews and unrelated server events are not outputs. */ }
    }
    socket.onerror = () => {} // History remains the authoritative completion path if progress disconnects.
    input.signal.throwIfAborted()
    input.progress('Submitting workflow...')
    // Do not abort the submission transport: retain its returned ID so cancellation can target it.
    const queued = await send('/prompt', { prompt: graph, client_id: clientId })
    if (queued.error || !queued.prompt_id) throw new Error(`ComfyUI rejected the workflow: ${JSON.stringify(queued.error || queued.node_errors)}`)
    promptId = queued.prompt_id
    input.progress('Queued in ComfyUI...')
    while (true) {
      input.signal.throwIfAborted()
      const history = await json(url, `/history/${encodeURIComponent(promptId)}`, { signal: input.signal })
      const result = history[promptId]
      if (result?.status?.status_str === 'error') throw new Error(`ComfyUI workflow failed: ${JSON.stringify(result.status.messages)}`)
      if (result?.status?.completed) {
        const images: ProviderResult['images'] = []
        for (const output of Object.values(result.outputs || {}) as any[]) for (const file of output.images || []) {
          if (typeof file.filename !== 'string' || !['output', 'temp'].includes(file.type)) continue
          const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder || '', type: file.type })
          const response = await fetch(`${url}/view?${query}`, { signal: AbortSignal.any([input.signal, AbortSignal.timeout(60000)]), redirect: 'error' })
          const data = await responseBytes(response), mimeType = imageMime(data)
          images.push({ name: file.filename.split(/[\\/]/).pop()!, data, mimeType })
        }
        if (!images.length) throw new Error('Workflow completed without image outputs. Add a Save Image or Preview Image output.')
        return { images }
      }
      await delay(1000, undefined, { signal: input.signal })
    }
  } catch (error) {
    if (input.signal.aborted && promptId) {
      try { await send(`/api/jobs/${encodeURIComponent(promptId)}/cancel`, {}) }
      catch { throw new Error('Stopped waiting. ComfyUI could not confirm targeted cancellation; its job may still be running. Other jobs were not interrupted.') }
    }
    throw error
  } finally { if (socket && socket.readyState < WebSocket.CLOSING) socket.close() }
}

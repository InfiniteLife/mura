import { downloadTripoFile, tripoUploadPlan, type TripoRemoteTask } from './client'
import { discard, privateRequest, record, storageUrl, TripoRejectedError, TripoTransportError, withDeadline } from './clientHttp'
import type { StudioConnection, StudioTool } from './studioConnection'

type Call = StudioConnection['call']
const uuid = (s: unknown): s is string => typeof s === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
const creationTool = (s: string) => {
  if (s === 'tripo_text_to_model' || s === 'tripo_image_to_model') return s
  throw new Error('Unsupported Studio modeling tool.')
}

function unpack(result: unknown): Record<string, unknown> {
  if (!record(result)) throw new Error('Missing Studio tool response.')
  let data = result.structuredContent
  if (!record(data) && Array.isArray(result.content) && result.content.length === 1 && result.content[0]?.type === 'text') {
    try { data = JSON.parse(result.content[0].text) } catch { /* Never log raw tool content or signed URLs. */ }
  }
  if (result.isError) {
    const error = record(data) && record(data.error) ? data.error : data
    if (record(error) && error.action === 'correct_input') throw new TripoRejectedError('Tripo Studio rejected the inputs. Review the model and settings')
    throw new Error('Tripo Studio reported a tool error. Check your connection, permissions and plan.')
  }
  if (!record(data)) throw new Error('Unrecognized Studio tool response.')
  return data
}

export class StudioClient {
  constructor(private call: Call, private fetchImpl: typeof fetch) {}
  private async read(tool: StudioTool, args: Record<string, unknown>, signal?: AbortSignal) {
    return unpack(await this.call(tool, args, signal))
  }

  async upload(bytes: Buffer, name: string, mime: string, signal?: AbortSignal) {
    tripoUploadPlan(name, mime, bytes.byteLength)
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('Unsupported Studio reference image.')
    const { upload_grant: grant } = await this.read('tripo_create_image_upload_grant', { content_type: mime, size_bytes: bytes.length }, signal)
    if (!record(grant) || typeof grant.object_key !== 'string' || !grant.object_key.length || grant.object_key.length > 1024 ||
        !record(grant.required_headers) || typeof grant.expire_time !== 'string' || !(Date.parse(grant.expire_time) > Date.now())) throw new Error('Invalid or expired Studio upload grant.')
    const target = storageUrl(grant.upload_url), headers = new Headers({ 'Content-Type': mime })
    for (const [key, value] of Object.entries(grant.required_headers)) {
      const k = key.toLowerCase()
      if (typeof value !== 'string' || /[\x00-\x1f]/.test(value) || value.length > 2048 ||
          !(k === 'content-type' && value === mime || k === 'content-length' && value === String(bytes.length) ||
            /^(content-md5|x-amz-checksum-(crc32c?|crc64nvme|sha1|sha256)|x-amz-content-sha256)$/.test(k))) {
        throw new Error('Unsupported required header in the Studio upload grant. No image was sent.')
      }
      if (k !== 'content-length') headers.set(key, value)
    }
    await withDeadline(signal, 120_000, async deadline => {
      const response = await this.fetchImpl(target, { ...privateRequest, method: 'PUT', body: new Blob([Uint8Array.from(bytes)], {type:mime}), headers, signal: deadline })
      discard(response)
      if (!response.ok) throw new TripoTransportError('Studio reference upload failed (HTTP ' + response.status + '). No modeling task was submitted.')
    })
    return grant.object_key
  }

  async submit(path: string, body: Record<string, unknown>, signal?: AbortSignal, key?: string) {
    if (!uuid(key)) throw new Error('Missing Studio submission identity.')
    const result = await this.read(creationTool(path), { ...body, idempotency_key: key }, signal)
    if (result.idempotency_key !== key || !record(result.task) || !uuid(result.task.task_id)) throw new Error('Studio submission was not confirmed.')
    return result.task.task_id
  }

  async recover(path: string, key: string, signal?: AbortSignal) {
    const result = await this.read('tripo_get_model_task_by_idempotency_key', { creation_tool: creationTool(path), idempotency_key: key }, signal)
    if (result.found !== true || result.admission_unconfirmed === true || !record(result.task) || !uuid(result.task.task_id)) {
      throw new Error('Studio could not confirm the original task. Acceptance and charging remain unknown. Nothing was resubmitted.')
    }
    return result.task.task_id
  }

  async task(id: string, signal?: AbortSignal): Promise<TripoRemoteTask> {
    if (!uuid(id)) throw new Error('Invalid Studio task identity.')
    const { task } = await this.read('tripo_get_model_task', { task_id: id }, signal)
    if (!record(task) || task.task_id !== id) throw new Error('Studio returned a different or unreadable task.')
    if (task.status === 'success') {
      if (!Array.isArray(task.model_ids) || task.model_ids.length !== 1 || !uuid(task.model_ids[0])) throw new Error('Studio did not return a single model for this task.')
      const modelId = task.model_ids[0]
      const { model } = await this.read('tripo_get_model_asset', { model_id: modelId }, signal)
      if (!record(model) || model.model_id !== modelId || model.source_task_id !== id || !model.model_url) throw new Error('Studio did not return the requested model download.')
      return { status: 'success', output: { model_url: storageUrl(model.model_url).href } }
    }
    const states: Record<string,string> = { fail:'failed', failed:'failed', expire:'expired', cancel:'cancelled',
      admitting:'admitting', accept:'queued', queued:'queued', pending:'queued', submit:'running', running:'running', processing:'running', finalizing:'finalizing' }
    if (typeof task.status !== 'string' || !Object.hasOwn(states, task.status)) throw new Error('Unrecognized Studio task state. The task ID is kept.')
    return { status: states[task.status], output: {} }
  }

  download(raw: string, limit: number, signal?: AbortSignal) { return downloadTripoFile(this.fetchImpl, raw, limit, signal) }
}

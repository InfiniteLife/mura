import { extname } from 'node:path'
import { downloadTripoFile, type TripoRemoteTask } from './client'
import { discard, privateRequest, record, storageUrl, TripoRejectedError, TripoTransportError, withDeadline } from './clientHttp'
import type { StudioConnection, StudioTool } from './studioConnection'
import { isCreationTool, isStudioImageTask, type CreationTool } from '../../shared/tripoStudioSteps'
import { studioSchema, validateStudioValue } from '../../shared/tripoStudioSchema'

type Call = StudioConnection['call']
export function studioUploadPlan(name:string,mime:string,size:number) {
  const image=mime.startsWith('image/'), grantTool=image?'tripo_create_image_upload_grant':'tripo_create_model_upload_grant'
  const args=image?{content_type:mime,size_bytes:size}:{format:extname(name).slice(1).toLowerCase(),size_bytes:size}
  validateStudioValue(studioSchema(grantTool),args,'Upload')
  return {grantTool,args,image} as const
}
const uuid = (s: unknown): s is string => typeof s === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
const creationTool = (s: string) => {
  if (isCreationTool(s)) return s
  throw new Error('Unsupported Studio modeling tool.')
}

export function unpackStudio(result: unknown): Record<string, unknown> {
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
  constructor(private call: Call, private fetchImpl: typeof fetch, private operation:CreationTool='tripo_text_to_model') {}
  private async read(tool: StudioTool, args: Record<string, unknown>, signal?: AbortSignal) {
    return unpackStudio(await this.call(tool, args, signal))
  }

  async upload(bytes: Buffer, name: string, mime: string, signal?: AbortSignal) {
    const {grantTool,args,image}=studioUploadPlan(name,mime,bytes.length)
    if (!image) mime='application/octet-stream'
    const { upload_grant: grant } = await this.read(grantTool,args,signal)
    if (!record(grant) || typeof grant.object_key !== 'string' || !grant.object_key.length || grant.object_key.length > 1024 ||
        !record(grant.required_headers) || typeof grant.expire_time !== 'string' || !(Date.parse(grant.expire_time) > Date.now())) throw new Error('Invalid or expired Studio upload grant.')
    const target = storageUrl(grant.upload_url), headers = new Headers({ 'Content-Type': mime })
    for (const [key, value] of Object.entries(grant.required_headers)) {
      const k = key.toLowerCase()
      if (typeof value !== 'string' || /[\x00-\x1f]/.test(value) || value.length > 2048 ||
          !(k === 'content-type' && value === mime || k === 'content-length' && value === String(bytes.length) ||
            k === 'if-none-match' && value === '*' ||
            k === 'x-amz-meta-owner-user-id' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) ||
            /^(content-md5|x-amz-checksum-(crc32c?|crc64nvme|sha1|sha256)|x-amz-content-sha256)$/.test(k))) {
        throw new Error('Unsupported required header in the Studio upload grant. No file was sent.')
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
    const tool=creationTool(path), args={...body,idempotency_key:key}
    validateStudioValue(studioSchema(tool),args,'Studio task')
    if(tool==='tripo_complete_model' || Array.isArray(body.part_names)) {
      const source=await this.read('tripo_get_model_asset',{model_id:body.source_model_id},signal).catch(()=>{
        throw new TripoRejectedError('Could not verify the source model parts. No task was submitted')
      })
      if(!record(source.model)||source.model.model_id!==body.source_model_id||source.parts_known!==true||!Array.isArray(source.part_names)||
          (Array.isArray(body.part_names)&&body.part_names.some(p=>!(source.part_names as unknown[]).includes(p))))
        throw new TripoRejectedError('Choose part names from the Studio source model. No task was submitted')
    }
    const result = await this.read(tool,args,signal)
    if (result.idempotency_key !== key || !record(result.task) || !uuid(result.task.task_id)) throw new Error('Studio submission was not confirmed.')
    return result.task.task_id
  }

  async recover(path: string, key: string, signal?: AbortSignal) {
    const result = await this.read(isStudioImageTask(path)?'tripo_get_image_task_by_idempotency_key':'tripo_get_model_task_by_idempotency_key', { creation_tool: creationTool(path), idempotency_key: key }, signal)
    if (result.found !== true || result.admission_unconfirmed === true || !record(result.task) || !uuid(result.task.task_id)) {
      throw new Error('Studio could not confirm the original task. Acceptance and charging remain unknown. Nothing was resubmitted.')
    }
    return result.task.task_id
  }

  async animation(task: unknown, id: string, signal?: AbortSignal) {
    if (!record(task) || task.task_id !== id || task.status !== 'success' || !record(task.retarget_result)) {
      throw new Error('Studio has no completed animation clip for this task. Check the retarget task ID.')
    }
    const result = task.retarget_result, name = result.animation_clip, modelId = result.model_id
    if (!uuid(modelId) || typeof name !== 'string' || !name || name.length > 256 || /[\\/:\x00-\x1f]/.test(name)) {
      throw new Error('Studio returned an unreadable animation clip identity.')
    }
    let url = result.download_url
    if (!url) {
      const source = await this.read('tripo_get_model_asset', { model_id: modelId }, signal)
      if (record(source.model) && source.model.model_id === modelId && Array.isArray(source.animations)) {
        url = source.animations.find(a => a?.task_id === id && a.animation_clip === name)?.download_url
      }
    }
    if (!url) throw new Error('The animation clip is not available to download yet. Resume the existing task, not a new retarget.')
    return { kind:'motion', assetId:modelId, label:'Animation clip',
      format:extname(name).slice(1).toLowerCase(), url:storageUrl(url).href }
  }

  async task(id: string, signal?: AbortSignal): Promise<TripoRemoteTask> {
    if (!uuid(id)) throw new Error('Invalid Studio task identity.')
    const image=isStudioImageTask(this.operation)
    const { task } = await this.read(image?'tripo_get_image_task':'tripo_get_model_task', { task_id: id }, signal)
    if (!record(task) || task.task_id !== id) throw new Error('Studio returned a different or unreadable task.')
    if (task.status === 'success') {
      if (this.operation === 'tripo_retarget_model') {
        // The source model and its exports do not contain the retargeted animation.
        return {status:'success',output:{studioAssets:[await this.animation(task,id,signal)]}}
      }
      const kind=image?'image':this.operation==='tripo_text_to_motion'?'motion':this.operation==='tripo_export_model'?'export':'model'
      const ids=image?task.image_ids:kind==='motion'?[task.motion_id]:kind==='export'?[task.export_id]:task.model_ids
      if(!Array.isArray(ids)||!ids.length||ids.length>128||!ids.every(uuid)||new Set(ids).size!==ids.length) throw new Error('Studio returned no usable asset identities for this task.')
      const assets=[]
      for(const assetId of ids) {
        const key=kind+'_id',lookup:StudioTool=kind==='export'?'tripo_get_model_export':kind==='motion'?'tripo_get_motion_asset':kind==='image'?'tripo_get_image_asset':'tripo_get_model_asset'
        const payload=await this.read(lookup,{[key]:assetId},signal)
        const asset=payload[kind]
        if(!record(asset)||asset[key]!==assetId||asset[kind==='export'?'task_id':'source_task_id']!==id)
          throw new Error('Studio did not return the requested '+kind+' download.')
        const url=asset[kind==='model'?'model_url':'download_url']
        if(!url) throw new Error('No download available for Studio '+kind+' '+assetId+'. The task is kept.')
        const label=image && typeof asset.result_key==='string' && /^[\w -]{1,64}$/.test(asset.result_key)?asset.result_key:kind
        assets.push({assetId,kind,label,url:storageUrl(url).href,format:typeof asset.format==='string'?asset.format:undefined})
      }
      return {status:'success',output:{studioAssets:assets}}
    }
    const states: Record<string,string> = { fail:'failed', failed:'failed', expire:'expired', expired:'expired', cancel:'cancelled', cancelled:'cancelled', canceled:'cancelled', banned:'banned',
      admitting:'admitting', accept:'queued', queued:'queued', pending:'queued', submit:'running', running:'running', processing:'running', finalizing:'finalizing' }
    if (typeof task.status !== 'string' || !Object.hasOwn(states, task.status)) throw new Error('Unrecognized Studio task state. The task ID is kept.')
    return { status: states[task.status], output: {} }
  }

  download(raw: string, limit: number, signal?: AbortSignal) { return downloadTripoFile(this.fetchImpl, raw, limit, signal) }
}

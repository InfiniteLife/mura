import type { TripoConfig } from './tripoCatalog'
import type { MeshPrepared } from './mesh'
import type { ImageFile } from './project'
import type { GenerationStackTarget } from './generation'

export type TripoBinding = { role: string; elementId: string }
export interface TripoNode {
  version: 1
  config: TripoConfig
  prompt: string
  inputs: TripoBinding[]
}
export type TripoSetup = Omit<TripoNode, 'version'|'inputs'> & {
  generatorId: string
  stackTarget?: GenerationStackTarget
  inputs: (TripoBinding & { hash?: string; taskId?: string; name?: string })[]
}
export type TripoOutput = {
  studioAssetId?: string
  id: string; taskId: string; taskType: string; role: string; name: string; kind: 'image'|'mesh'|'file'|'report'
  extension: string; hash: string; mime?: string; report?: string; attempt: number
}
export type TripoAttempt = {
  status: 'submitting'|'waiting'|'done'|'failed'|'unconfirmed'; taskId?: string; progress?: number; credits?: number
}
export type TripoRun = TripoSetup & {
  id: string; boardId: string; created: number; status: 'running'|'interrupted'|'failed'|'done'; message: string
  attempts: TripoAttempt[]; outputs: TripoOutput[]
}
export interface TripoMarker { runId: string; generatorId: string; outputId: string; taskId: string; taskType: string; role: string; kind: TripoOutput['kind']; model?:string; extension?:string }
export function isStudioMotion(output: Pick<TripoOutput, 'taskType' | 'role'>) {
  return output.taskType === 'studio_text_to_motion' ||
    output.taskType === 'studio_retarget_model' && output.role !== 'model'
}
export function isStudioModel(output: Pick<TripoOutput, 'taskType' | 'role' | 'kind'> | undefined) {
  return !!output && (output.kind === 'mesh' || output.kind === 'file') && output.taskType?.startsWith('studio_') &&
    output.taskType !== 'studio_export_model' && !isStudioMotion(output)
}
export function compatibleMeshFormat(extension:string,operation:string) {
  const allowed=operation==='smartsegment-model' ? ['glb'] : ['rig','rig-check'].includes(operation) ? ['glb','fbx','obj','stl'] : ['glb','gltf','fbx','obj','stl']
  return allowed.includes(extension)
}
export interface TripoApi {
  studioLookup(tool:import('./tripoStudioSchema').StudioTool,args:Record<string,unknown>,save:boolean):Promise<unknown>
  studioUploadFile(kind:'image'|'model'):Promise<string|null>
  studioStatus(): Promise<StudioStatus>
  studioConnect(): Promise<StudioStatus>
  studioDisconnect(): Promise<void>
  credentials(): Promise<{ configured:boolean; source:string }>
  saveKey(key:string):Promise<void>
  clearKey():Promise<void>
  start(token:string,nodeId:string):Promise<TripoRun>
  list(token:string):Promise<TripoRun[]>
  resume(token:string,runId:string):Promise<void>
  stop(token:string,runId:string):Promise<void>
  image(token:string,runId:string,outputId:string):Promise<ImageFile>
  mesh(token:string,runId:string,outputId:string):Promise<MeshPrepared>
  export(token:string,runId:string,outputId:string):Promise<boolean>
  onChanged(listener:()=>void):()=>void
}
export interface StudioStatus { signedIn:boolean; textToMesh:boolean; imageToMesh:boolean; fullAccess?:boolean; availableTools?:number }
export function tripoNode(item: {id?:string;customData?:unknown}): TripoNode | undefined {
  const v = (item.customData as {muraTripoNode?:TripoNode}|undefined)?.muraTripoNode
  return v?.version === 1 && typeof v.config?.operation === 'string' && v.config.settings && typeof v.config.settings==='object' &&
    typeof v.prompt === 'string' && Array.isArray(v.inputs) && v.inputs.every(b=>typeof b?.role==='string' && typeof b.elementId==='string') ? v : undefined
}
export function tripoMarker(item: {id?:string;customData?:unknown}): TripoMarker | undefined {
  const v = (item.customData as {muraTripoOutput?:TripoMarker}|undefined)?.muraTripoOutput
  return v && typeof v.runId === 'string' && typeof v.outputId === 'string' && typeof v.taskId === 'string' ? v : undefined
}

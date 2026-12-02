import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { buildTripoRequest, describeTripo, validateTripoConfig, type TripoInputs } from '../../shared/tripoCatalog'
import { compatibleMeshFormat, isStudioModel, isStudioMotion, tripoMarker, type TripoOutput, type TripoSetup } from '../../shared/tripo'
import { resolveTripoNode } from '../../shared/tripoGeneration'
import { meshCard } from '../../shared/mesh'
import { imageMime } from '../generation/images'
import { extensions, record } from '../projectFormat'
import type { ProjectSession } from '../projectStore'
import { MeshSources, regular } from '../mesh/sources'
import { tripoHash, type Origin, type TripoRuns } from './runs'
import { tripoUploadPlan } from './client'
import { checkEditImage } from './imageSize'
import { isStudioStep } from '../../shared/tripoStudioSteps'
import { studioUploadPlan } from './studioClient'
import { isGenerationStackTarget } from '../../shared/generation'
import { hasImageStack } from '../../shared/imageStack'
import { boundNoteText } from '../../shared/noteText'

export const originOf = (s:ProjectSession):Origin => ({root:s.root,projectId:s.project.id,boardId:s.boardId})
type Asset = {bytes:Buffer; mime:string; filename:string}
type Prepared = {role:string; kind:'mesh'|'image'; value:string; asset?:Asset; hash?:string}
export async function prepareTripo(session:ProjectSession,profile:string,nodeId:string,runs:TripoRuns,credentialId?:string) {
  const live=session.savedElements.filter(e=>!e.isDeleted), byId=new Map(live.map(e=>[e.id,e]))
  const generator=byId.get(nodeId), node=resolveTripoNode(live,nodeId)
  if (!node || !generator || generator.type!=='rectangle') throw new Error('Save the Tripo step on this board before running it.')
  if (node.inputs.length>32 || node.prompt.length>16384) throw new Error('Too many inputs or prompt too long for a Tripo step.')
  const config=validateTripoConfig(node.config), descriptor=describeTripo(config)
  const studio=isStudioStep(config.operation), uploadPlan=studio?studioUploadPlan:tripoUploadPlan
  const prompts=node.prompt.trim() ? [studio ? node.prompt : node.prompt.trim()] : []
  const inputs:Prepared[]=[], seen=new Set<string>()
  const setup:TripoSetup={generatorId:nodeId,config,prompt:'',inputs:[]}
  const target=record(generator.customData) && generator.customData.muraEditStack
  const cover=isGenerationStackTarget(target) && node.inputs.some(i=>i.role==='image' && i.elementId===target.coverId) ? byId.get(target.coverId) : undefined
  if (cover?.type==='image' && hasImageStack(cover) && record(cover.customData) &&
      (cover.customData.muraStack.collectionId || cover.id)===target.collectionId) setup.stackTarget={...target}
  const sources=new MeshSources(session.root,session.project.id,profile), origin=originOf(session)
  for (const binding of node.inputs) {
    if (!binding || typeof binding.role!=='string' || typeof binding.elementId!=='string') throw new Error('Invalid Tripo input binding.')
    const {role,elementId}=binding, slot=descriptor.slots.find(s=>s.role===role), el=byId.get(elementId)
    if (!slot || !el || el===generator || seen.has(role+':'+elementId)) throw new Error('An input was removed, duplicated or is not accepted. Review the named inputs.')
    seen.add(role+':'+elementId)
    const name=String(record(el.customData) && el.customData.name || slot.label).slice(0,100)
    if (slot.kind==='prompt') {
      const text=el.type==='text' && !el.containerId ? el.originalText ?? el.text : record(el.customData) && el.customData.muraNote
        ? boundNoteText(live,el) : undefined
      if (typeof text!=='string' || !text.trim()) throw new Error('Choose a board note or a text item for '+slot.label+'.')
      prompts.push(studio ? text : text.trim()); setup.inputs.push({role,elementId,name}); continue
    }
    const marker=tripoMarker(el)
    let owned:TripoOutput|undefined, previous:TripoOutput|undefined
    if (marker) {
      // Board customData is portable, not authority to reuse a remote task.
      try { owned=await runs.output(origin,marker.runId,marker.outputId) } catch { /* A copied board can still upload its own originals. */ }
      if (owned && owned.taskId!==marker.taskId) owned=undefined
      if (owned && slot.source!=='file' && (!slot.taskTypes?.length || slot.taskTypes.includes(owned.taskType))) previous=owned
      if (previous && credentialId && !await runs.canReuseTask(origin,marker.runId,credentialId)) previous=undefined
      if (previous && studio && (!previous.studioAssetId || !isStudioModel(previous))) previous=undefined
      if (previous && (slot.kind==='image' ? previous.kind!=='image' : !['mesh','file'].includes(previous.kind))) previous=undefined
      if (previous && slot.kind==='image' && slot.role!=='views' && !['image','reference'].includes(previous.role)) previous=undefined
      if (owned && slot.kind==='mesh' && (isStudioMotion(owned) || !compatibleMeshFormat(owned.extension,config.operation))) throw new Error('This output format is not a compatible mesh for '+slot.label+'.')
      if (previous && config.operation==='edit-multiview') {
        const parent=await runs.get(origin,marker.runId)
        for (const view of ['front','left','back','right']) if (config.settings[view+'_prompt'] &&
          !parent.outputs.some(o=>o.taskId===previous!.taskId && o.attempt===previous!.attempt && o.role===view))
          throw new Error('The source turnaround has no '+view+' view to edit.')
      }
    }
    let asset:Asset|undefined, hash:string|undefined
    if (slot.kind==='image' && el.type==='image' && !meshCard(el) && !(record(el.customData) && el.customData.muraPdf) && typeof el.fileId==='string') {
      const bytes=await session.savedImage(el.fileId, previous ? undefined : studio?20*1024*1024:20_000_000)
      if (!bytes) throw new Error('The saved original is unavailable for '+name+'.')
      const mime=imageMime(bytes)
      if (config.operation==='image-to-image') checkEditImage(bytes,mime)
      asset={bytes,mime,filename:'reference.'+extensions[mime]}; hash=tripoHash(bytes)
    } else if (slot.kind==='mesh' && meshCard(el)) {
      const card=meshCard(el)!, path=await sources.path(card.sourceId), entry=await sources.entry(card.sourceId)
      if (entry.kind!=='glb') throw new Error('Export a self-contained GLB and add it to the board. Mura does not upload Blender project files.')
      const fileSize=(await regular(path)).size
      if (!previous || fileSize>256*1024*1024) uploadPlan('model.glb','model/gltf-binary',fileSize)
      const bytes=await readFile(path); hash=tripoHash(bytes)
      if (hash!==card.posterRevision) throw new Error('The selected mesh changed on disk. Refresh its board preview before submitting.')
      asset={bytes,mime:'model/gltf-binary',filename:'model.glb'}
    } else if (slot.kind==='mesh' && marker && owned && ['file','mesh'].includes(owned.kind) && el.type==='text') {
      hash=owned.hash
      if (!previous && slot.source!=='task') asset={bytes:await runs.read(origin,marker.runId,marker.outputId),mime:'application/octet-stream',filename:'model.'+owned.extension}
    } else throw new Error('Choose a compatible board item for '+slot.label+'.')
    if (previous && hash && previous.hash!==hash) previous=undefined
    if (!previous && slot.source==='task') throw new Error(isStudioStep(config.operation)?'Choose a Studio result with a recorded model ID, or switch Source model to Studio model ID.':
      slot.label+' needs a compatible original Tripo task from this board and machine, using the original API key.')
    if (!previous && !asset) throw new Error('No original file is available for '+slot.label+'.')
    if (!previous && asset) uploadPlan(asset.filename,asset.mime,asset.bytes.length)
    inputs.push({kind:slot.kind,role,value:(isStudioStep(config.operation)?previous?.studioAssetId:previous?.taskId) ?? 'file_'+randomUUID(),asset:previous ? undefined : asset,hash})
    setup.inputs.push({role,elementId,name,hash,taskId:previous?.taskId})
  }
  setup.prompt=prompts.join('\n\n')
  const build=(values:Prepared[])=>{
    const refs:TripoInputs={prompt:setup.prompt,images:values.filter(v=>v.kind==='image').map(v=>({role:v.role,value:v.value})),mesh:values.find(v=>v.kind==='mesh')?.value}
    return buildTripoRequest(config,refs)
  }
  for (const slot of descriptor.slots) if (slot.kind!=='prompt') {
    const count=inputs.filter(i=>i.role===slot.role).length
    if (count<slot.min || count>slot.max) throw new Error('Review the number of inputs for '+slot.label+'.')
  }
  build(inputs) // Validate every setting and required slot before transmitting the first byte.
  return {setup,uploads:new Set(inputs.filter(v=>v.asset).map(v=>v.hash)).size,async upload(send:(bytes:Buffer,name:string,mime:string)=>Promise<string>) {
    const resolved:Prepared[]=[], tokens=new Map<string,string>()
    for (const v of inputs) {
      if (!v.asset) { resolved.push(v); continue }
      const hash=v.hash!
      let token=tokens.get(hash)
      if (!token) { token=await send(v.asset.bytes,v.asset.filename,v.asset.mime); tokens.set(hash,token) }
      resolved.push({...v,value:token})
    }
    return build(resolved)
  }}
}

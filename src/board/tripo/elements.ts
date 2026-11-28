import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement as Element } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { defaultTripoConfig, describeTripo, type TripoSlot } from '../../shared/tripoCatalog'
import { compatibleMeshFormat, tripoMarker, type TripoMarker, type TripoNode, type TripoRun } from '../../shared/tripo'
import { meshCard, type MeshPrepared } from '../../shared/mesh'
import { insertCard } from '../mesh/meshElements'
import { makeMeshPoster } from '../mesh/poster'
import { layoutGenerationStrip } from '../generationLayout'

export const tripoName = (e:Element) => String(e.customData?.name || (e.type==='text' ? e.text.slice(0,50) : e.customData?.muraNote ? 'Note' : e.type))
export function fits(slot:TripoSlot,e:Element,operation='') {
  const m=tripoMarker(e), hasTask=!!m && (!slot.taskTypes?.length || slot.taskTypes.includes(m.taskType))
  if(slot.source==='task' && operation.startsWith('studio-') && (!m?.taskType?.startsWith('studio_') ||
      ['studio_export_model','studio_text_to_motion'].includes(m.taskType)))return false
  if (slot.source==='task' && !hasTask) return false
  if (slot.kind==='prompt') return (e.type==='text' && !e.containerId && !m) || !!e.customData?.muraNote
  if (slot.kind==='image') return e.type==='image' && !meshCard(e)
  return !!meshCard(e) || (!!m && ['mesh','file'].includes(m.kind) && (!m.extension || compatibleMeshFormat(m.extension,operation)))
}
export function addTripoNode(api:API) {
  const state=api.getAppState(), selected=api.getSceneElements().filter(e=>state.selectedElementIds[e.id])
  const images=selected.filter(e=>e.type==='image' && !meshCard(e))
  const config=defaultTripoConfig(selected.some(e=>meshCard(e)) ? 'texture' : images.length>1 ? 'image-to-image' : images.length ? 'image-to-model' : 'text-to-image')
  const slots=describeTripo(config).slots
  const node:TripoNode={version:1,config,prompt:'',inputs:slots.flatMap(slot=>selected.filter(e=>fits(slot,e)).slice(0,slot.max).map(e=>({role:slot.role,elementId:e.id})))}
  const p=selected.length ? {x:Math.min(...selected.map(e=>e.x)),y:Math.max(...selected.map(e=>e.y+e.height))+86} :
    viewportCoordsToSceneCoords({clientX:state.offsetLeft+state.width/2-150,clientY:state.offsetTop+state.height/2-35},state)
  const [el]=convertToExcalidrawElements([{type:'rectangle',...p,width:320,height:64,roughness:0,opacity:0,backgroundColor:'#28292c',fillStyle:'solid',
    roundness:{type:3},customData:{muraTripoNode:node}}])
  api.setActiveTool({type:'selection'})
  api.updateScene({elements:[...api.getSceneElementsIncludingDeleted(),el],appState:{selectedElementIds:{[el.id]:true}},captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  return el.id
}
export function setTripoNode(api:API,id:string,node:TripoNode) {
  api.updateScene({elements:api.getSceneElementsIncludingDeleted().map(e=>e.id===id ? newElementWith(e,{customData:{...e.customData,muraTripoNode:node}}) : e),
    captureUpdate:CaptureUpdateAction.IMMEDIATELY})
}
type Ready = { marker:TripoMarker; name:string; size:{width:number;height:number}; mesh?:MeshPrepared; poster?:string; file?:BinaryFileData; original?:{sourceWidth:number;sourceHeight:number}; text?:string }
export async function placeTripoResults(api:API,token:string,run:TripoRun,signal:AbortSignal,current:()=>boolean) {
  const ready:Ready[]=[], issues:string[]=[]
  function check() { signal.throwIfAborted(); if (!current()) throw new Error('The board changed. Tripo results remain in the run history.') }
  const present=()=>new Set(api.getSceneElements().map(e=>tripoMarker(e)).filter(m=>m?.runId===run.id).map(m=>m!.outputId))
  const existing=present()
  for (const o of run.outputs) {
    check()
    if (existing.has(o.id)) continue
    const r:Ready={marker:{runId:run.id,outputId:o.id,generatorId:run.generatorId,taskId:o.taskId,taskType:o.taskType,role:o.role,kind:o.kind,model:run.config.model,extension:o.extension},name:o.name,size:{width:240,height:240}}
    if (o.kind==='image') {
      try {
        const file=await window.desktop.tripo.image(token,run.id,o.id)
        const bitmap=await createImageBitmap(await (await fetch(file.dataURL)).blob())
        try {
          const ratio=Math.min(1,240/bitmap.height,300/bitmap.width)
          Object.assign(r,{file,original:{sourceWidth:bitmap.width,sourceHeight:bitmap.height},size:{width:bitmap.width*ratio,height:bitmap.height*ratio}})
        } finally { bitmap.close() }
      } catch(error) {
        check(); issues.push(r.name+': '+String(error))
        r.text='Tripo image: '+o.name+'\nPreview unavailable. Save original in Details.'
      }
    } else if (o.kind==='mesh') {
      try {
        const mesh=await window.desktop.tripo.mesh(token,run.id,o.id); check()
        r.poster=await makeMeshPoster(mesh.glb,{shading:'material'},signal); r.mesh=mesh
      } catch (error) {
        check(); issues.push(String(error))
        r.text='Tripo GLB: '+o.name+'\nPreview unavailable. Save original in Details.'
      }
    } else r.text=o.kind==='report' ? (o.report ?? 'Tripo report') : o.extension.toUpperCase()+' file: '+o.name+'\nSave original in Details'
    if (r.text) r.size={width:340,height:70}
    ready.push(r)
  }
  check()
  const live=api.getSceneElements(), seen=present(), missing=ready.filter(r=>!seen.has(r.marker.outputId))
  const positions=layoutGenerationStrip(live.filter(e=>e.type!=='arrow'),live.find(e=>e.id===run.generatorId) ?? {x:0,y:0,width:0,height:0},missing.map(r=>r.size))
  for (const [i,r] of missing.entries()) {
    const pos=positions[i], data={muraTripoOutput:r.marker,name:r.name}
    if (r.mesh && r.poster) insertCard(api,r.name,{sourceId:r.mesh.source.id,posterRevision:r.mesh.revision,shading:'material'},r.poster,undefined,
      {id:r.marker.outputId,scene:{...pos,side:r.size.width},select:false,customData:data})
    else {
      if (r.file) api.addFiles([r.file])
      const elements=convertToExcalidrawElements(r.file ? [{type:'image',...pos,fileId:r.file.id,status:'saved',scale:[1,1],customData:{...data,...r.original}}] :
        [{type:'text',...pos,text:r.text!,fontSize:16,fontFamily:2,strokeColor:'#ded1b6',customData:data}])
      api.updateScene({elements:[...api.getSceneElementsIncludingDeleted(),...elements],captureUpdate:CaptureUpdateAction.IMMEDIATELY})
    }
  }
  return {count:missing.length,warning:issues.join('\n')}
}

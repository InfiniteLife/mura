import { extname } from 'node:path'
import type { TripoOutput } from '../../shared/tripo'
import { record } from '../projectFormat'

type Artifact = Pick<TripoOutput,'role'|'kind'|'extension'|'studioAssetId'> & { url?: string; report?:string; taskId?:string; taskType?:string }
const taskTypes: Record<string,string> = { texture:'texture_model',segment:'mesh_segmentation',complete:'mesh_completion',retopology:'highpoly_to_lowpoly',
  'smart-uv':'mesh_uv','import-model':'import_model','rig-check':'animate_prerigcheck',rig:'animate_rig',retarget:'animate_retarget',export:'convert_model' }
export const taskTypeFor = (operation:string) => taskTypes[operation] ?? operation.replaceAll('-','_')
const allowed = new Set(['glb','gltf','fbx','obj','stl','usdz','usd','ply','splat','spz','zip','png','webp','jpg','jpeg','3mf','dae','bvh'])
function extension(url:string, fallback:string) {
  let ext = ''
  try { ext = extname(new URL(url).pathname).slice(1).toLowerCase() } catch { /* The transport validates the download URL. */ }
  return allowed.has(ext) ? ext : allowed.has(fallback) ? fallback : 'bin'
}
export function tripoArtifacts(operation:string, output:Record<string,unknown>, fallback = 'glb'): Artifact[] {
  const result: Artifact[] = []
  if(operation.startsWith('studio-') && Array.isArray(output.studioAssets)) {
    for(const asset of output.studioAssets) {
      if(!record(asset)||typeof asset.url!=='string'||typeof asset.assetId!=='string') throw new Error('Unreadable Studio result.')
      const ext=extension(asset.url,typeof asset.format==='string'?asset.format:asset.kind==='image'?'png':asset.kind==='motion'?'fbx':fallback)
      result.push({studioAssetId:asset.assetId,role:String(asset.label),extension:ext,url:asset.url,
        kind:asset.kind==='image'?'image':ext==='glb'?'mesh':'file'})
    }
    if(operation==='studio-retarget-model' && typeof output.studioClip==='string')result.push({role:'Animation clip',kind:'report',extension:'txt',
      report:'Animation clip: '+output.studioClip+'\nStudio model ID: '+output.studioClipModelId+(result.length?'':'\nNo model download was available; use Studio assets & tasks to check the model.')})
    if(!result.length)throw new Error('No Studio result files.')
    return result
  }
  const image = (role:string, value:unknown) => { if (typeof value === 'string' && value) result.push({role,kind:'image',url:value,extension:extension(value,'png')}) }
  if (operation === 'rig-check') {
    const rigType=output.rig_type ?? output.topology
    if (typeof output.riggable === 'boolean') result.push({role:'Rig compatibility',kind:'report',extension:'txt',
      report:(output.riggable ? 'Riggable' : 'Not riggable') + (typeof rigType === 'string' ? ': ' + rigType.slice(0,80) : '')})
  } else if (operation === 'text-to-image' || operation === 'image-to-image') image('image',output.generated_image_url)
  else if (operation === 'image-to-multiview' || operation === 'edit-multiview') {
    const views = output.generate_multiview_image ?? output.edit_multiview_image
    if (record(views)) for (const view of ['front','left','back','right']) image(view,views[view+'_view_url'])
  } else {
    const smart = operation.startsWith('smartsegment-'), url = smart ? output.seg_model_url : output.model_url
    if (typeof url === 'string' && url) {
      const ext = extension(url, operation === 'image-to-splat' ? 'splat' : fallback)
      const segment = smart && typeof output.seg_task_id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(output.seg_task_id)
        ? {taskType:'mesh_segmentation',taskId:output.seg_task_id} : {}
      result.push({role:'model',kind:ext === 'glb' ? 'mesh' : 'file',extension:ext,url,...segment})
    }
    image('mask',output.mask_url)
    image('UV layout',output.uv_render_url)
    image('reference',output.generated_image_url)
    image('preview',output.rendered_image_url)
    if (smart && typeof output.prompt==='string' && output.prompt.trim()) {
      const base=typeof output.model_task_id==='string' && /^[a-f\d-]{36}$/i.test(output.model_task_id) ? '\nSource model task: '+output.model_task_id : ''
      result.push({role:'Segmentation report',kind:'report',extension:'txt',report:output.prompt.slice(0,4096)+base})
    }
  }
  if (!result.length) throw new Error('Tripo completed the task but returned no recognized output. The task ID is kept.')
  return result
}

import { dialog, net, type BrowserWindow } from 'electron'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { regular } from '../mesh/sources'
import { imageMime } from '../generation/images'
import { atomicWrite } from '../projectStore'
import { studioQueryTools } from '../../shared/tripoStudioSteps'
import { studioLabel, studioSchema, validateStudioValue, type StudioTool } from '../../shared/tripoStudioSchema'
import { StudioConnection } from './studioConnection'
import { StudioClient, unpackStudio } from './studioClient'
import { record, storageUrl } from './clientHttp'
import { downloadTripoFile } from './client'
import { extension } from './artifacts'
import { prompt } from '../fileDialog'

const transfer:typeof fetch=(url,init)=>net.fetch(url instanceof URL?url.href:url,init)
const downloads:Partial<Record<StudioTool,[string,string,string]>>={
  tripo_get_model_asset:['model','model_id','model_url'],tripo_get_image_asset:['image','image_id','download_url'],
  tripo_get_model_export:['export','export_id','download_url'],tripo_get_motion_asset:['motion','motion_id','download_url'],
}
const metadata=new Set('model models image images motion motions export exports task tasks task_id model_id source_model_id image_id motion_id export_id model_ids image_ids source_task_id status task_type source_task_type model_version model_family format result_key title action_type topology create_time finish_time update_time progress estimated_remaining_seconds deadline_time expires_at image_expires_at model_expires_at preview_expires_at next_page_token width height byte_size part_names parts_known found admission_unconfirmed retarget_result animations animations_truncated animation_clip risk_level file_name operation idempotency_key'.split(' '))
export function studioMetadata(value:unknown):unknown {
  if(Array.isArray(value))return value.slice(0,512).map(studioMetadata)
  if(record(value))return Object.fromEntries(Object.entries(value).filter(([k])=>metadata.has(k)).map(([k,v])=>[k,studioMetadata(v)]))
  if(typeof value==='string')return /https?:\/\/|X-Amz-(?:Credential|Signature)/i.test(value)?'[remote address omitted]':value.slice(0,512)
  return typeof value==='number'||typeof value==='boolean'?value:null
}
export async function studioLookup(profile:string,window:BrowserWindow,tool:StudioTool,args:Record<string,unknown>,save:boolean,signal:AbortSignal) {
  if(!studioQueryTools.includes(tool)||typeof save!=='boolean'||(save&&tool!=='tripo_get_model_task'&&!Object.hasOwn(downloads,tool)))throw new Error('Unsupported Studio account action.')
  validateStudioValue(studioSchema(tool),args,studioLabel(tool))
  if(tool==='tripo_cancel_model_task') {
    const {response}=await dialog.showMessageBox(window,{type:'warning',title:'Cancel cloud task?',message:'Cancel this Tripo Studio task?',detail:String(args.task_id)+'\nThis is a remote cancellation, not Stop watching. A refund is not guaranteed.',
      buttons:['Keep task','Cancel cloud task'],defaultId:0,cancelId:0})
    if(response!==1)return {message:'Task left unchanged.'}
  }
  const conn=await StudioConnection.open(profile)
  try {
    const {tools}=await conn.catalog(true)
    if(!tools[tool])throw new Error('Studio does not offer this action. Check the connection and grant full Studio access.')
    const data=unpackStudio(await conn.call(tool,args,signal))
    if(save) {
      const [kind,key,urlKey]=downloads[tool]??['animation','task_id','download_url']
      const clip=kind==='animation' ? await new StudioClient(conn.call.bind(conn),transfer).animation(data.task,String(args.task_id),signal) : undefined
      const asset=data[kind]
      const address=clip?.url ?? (record(asset) && asset[key]===args[key] ? asset[urlKey] : undefined)
      if(!address)throw new Error('No download is available for the requested asset.')
      const url=storageUrl(address),format=clip?.format ?? (record(asset) ? String(asset.format??'') : '')
      const choice=await dialog.showSaveDialog(window,{...prompt('Save Studio original'),defaultPath:kind+'-'+args[key]+'.'+extension(url.href,format)})
      if(choice.canceled||!choice.filePath)return {message:'Save cancelled.'}
      const bytes=await downloadTripoFile(transfer,url.href,kind==='image'?32*1024*1024:256*1024*1024,signal)
      signal.throwIfAborted();await atomicWrite(choice.filePath,Buffer.from(bytes))
    }
    return studioMetadata(data)
  }finally{await conn.close()}
}

export async function studioUploadFile(profile:string,window:BrowserWindow,kind:'image'|'model',signal:AbortSignal) {
  if(kind!=='image'&&kind!=='model')throw new Error('Unsupported Studio upload.')
  const image=kind==='image',extensions=image?['png','jpg','jpeg','webp']:['glb','obj','stl','fbx']
  const choice=await dialog.showOpenDialog(window,{...prompt('Choose a Studio '+kind+' input'),properties:['openFile'],filters:[{name:kind,extensions}]})
  if(choice.canceled||!choice.filePaths[0])return null
  const path=choice.filePaths[0],name=basename(path),size=(await regular(path)).size
  if(!extensions.includes(extname(name).slice(1).toLowerCase())||size<=0||size>(image?20:100)*1024*1024)throw new Error('Unsupported file type or size for Studio.')
  const {response}=await dialog.showMessageBox(window,{message:'Upload this file to Tripo Studio?',detail:name+' ('+size+' bytes). No generation task will be submitted.',
    buttons:['Cancel','Upload original'],defaultId:0,cancelId:0})
  if(response!==1)return null
  const bytes=await readFile(path,{signal})
  if(bytes.length!==size)throw new Error('File size changed. Choose it again.')
  const conn=await StudioConnection.open(profile)
  try {
    const {tools}=await conn.catalog(true)
    if(!tools[image?'tripo_create_image_upload_grant':'tripo_create_model_upload_grant'])throw new Error('Studio upload permission is unavailable.')
    const client=new StudioClient(conn.call.bind(conn),transfer)
    return await client.upload(bytes,name,image?imageMime(bytes):'application/octet-stream',signal)
  }finally{await conn.close()}
}

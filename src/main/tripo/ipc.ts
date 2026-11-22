import { dialog, safeStorage, type BrowserWindow } from 'electron'
import { createHmac } from 'node:crypto'
import type { MeshPrepared } from '../../shared/mesh'
import type { ProjectSession } from '../projectStore'
import { atomicWrite } from '../projectStore'
import type { ToolPreferences } from '../toolSettings'
import { TripoClient } from './client'
import { TripoCredentials } from './credentials'
import { originOf, prepareTripo } from './inputs'
import { TripoRuns } from './runs'

export function registerTripoIpc(window:BrowserWindow,profile:string,active:(token:string)=>ProjectSession,
  handle:(name:string,action:(...args:any[])=>unknown)=>void, tools:ToolPreferences,
  adopt:(token:string,path:string,hash:string)=>Promise<MeshPrepared>) {
  let credentialStore:TripoCredentials|undefined
  const keys=()=>credentialStore ??= new TripoCredentials(profile,safeStorage)
  async function connection() {
    const key=await keys().get()
    return {client:new TripoClient(key),credentialId:createHmac('sha256',key).update('Mura Tripo task ownership').digest('hex')}
  }
  const runs=new TripoRuns(profile,()=>{ if (!window.isDestroyed()) window.webContents.send('mura:tripo-changed') })
  const on=(name:string,action:(...args:any[])=>unknown)=>handle('tripo-'+name,(...args)=>tools.useTripo(()=>action(...args)))
  let preparing:AbortController|undefined, closing=false
  async function exclusive<T>(fn:(signal:AbortSignal)=>Promise<T>) {
    if (preparing || runs.busy || closing) throw new Error('Another Tripo action is in progress.')
    preparing=new AbortController()
    try { return await fn(preparing.signal) } finally { preparing=undefined }
  }
  on('credentials',()=>keys().status())
  on('save-key',(value:unknown)=>keys().save(value as string))
  on('clear-key',()=>keys().clear())
  on('list',(token:string)=>runs.list(originOf(active(token))))
  on('start',(token:string,nodeId:string)=>exclusive(async signal=>{
    const s=active(token); await s.settle()
    const {client,credentialId}=await connection(), prepared=await prepareTripo(s,profile,nodeId,runs,credentialId), count=prepared.setup.config.count ?? 1
    active(token); signal.throwIfAborted()
    const {response}=await dialog.showMessageBox(window,{type:'question',title:'Submit to Tripo API?',message:'Send '+count+' API task'+(count===1?'':'s')+' to Tripo?',
      detail:[prepared.setup.config.operation+' | '+(prepared.setup.config.model || 'provider default'),
        prepared.uploads+' board file(s) to upload. '+(prepared.setup.prompt ? 'The step includes a prompt. ' : '')+'Only this step runs.',
        prepared.setup.inputs.map(i=>i.role+': '+i.name+(i.taskId?' (existing task)':'')).join('\n'),
        'Your Tripo API account may be charged for each task. Studio retries are separate.'].filter(Boolean).join('\n\n'),
      buttons:['Cancel','Submit '+count+' task'+(count===1?'':'s')],defaultId:0,cancelId:0})
    if (response!==1) throw new Error('Cancelled. No files or requests were sent to Tripo.')
    const request=await prepared.upload((bytes,name,mime)=>{ active(token); signal.throwIfAborted(); return client.upload(bytes,name,mime,signal) })
    active(token); signal.throwIfAborted()
    return runs.start(originOf(s),prepared.setup,request,client,credentialId)
  }))
  on('resume',(token:string,id:string)=>exclusive(async signal=>{
    const {client,credentialId}=await connection(); signal.throwIfAborted()
    await runs.resume(originOf(active(token)),id,client,credentialId)
  }))
  on('stop',(token:string,id:string)=>runs.stop(originOf(active(token)),id))
  on('image',async (token:string,id:string,outputId:string)=>{
    const origin=originOf(active(token)), o=await runs.output(origin,id,outputId)
    if (o.kind!=='image' || !o.mime) throw new Error('This result is not an image.')
    const bytes=await runs.read(origin,id,outputId); active(token)
    return {id:o.id,mimeType:o.mime,dataURL:'data:'+o.mime+';base64,'+bytes.toString('base64'),created:Date.now()}
  })
  on('mesh',async (token:string,id:string,outputId:string)=>{
    const o=await runs.output(originOf(active(token)),id,outputId)
    if (o.kind!=='mesh' || o.extension!=='glb') throw new Error('This result is not an inspectable GLB. Use Save original.')
    return adopt(token,runs.outputPath(id,o),o.hash)
  })
  on('export',async (token:string,id:string,outputId:string)=>{
    const origin=originOf(active(token)), o=await runs.output(origin,id,outputId)
    const bytes=await runs.read(origin,id,outputId); active(token)
    const choice=await dialog.showSaveDialog(window,{title:'Save original Tripo output',defaultPath:o.name+'.'+o.extension})
    if (choice.canceled || !choice.filePath) return false
    active(token); await atomicWrite(choice.filePath,bytes); return true
  })
  return {assertIdle:()=>{ if (runs.busy || preparing) throw new Error('Stop watching the active Tripo run before turning this tool off.') },
    shutdown:async ()=>{ closing=true; preparing?.abort(); await runs.shutdown() }}
}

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
import { resolveTripoNode } from '../../shared/tripoGeneration'
import type { TripoConfig } from '../../shared/tripoCatalog'
import { isStudioStep } from '../../shared/tripoStudioSteps'
import { checkStudio, openStudioClient, signInStudio } from './studioAccess'
import { disconnectStudio } from './studioConnection'
import type { StudioClient } from './studioClient'
import { studioLookup, studioUploadFile } from './studioLibrary'
import type { StudioTool } from './studioConnection'
import { prompt } from '../fileDialog'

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
  let preparationDone:Promise<void>|undefined
  let checking:ReturnType<typeof checkStudio>|undefined
  const closingClients=new Set<Promise<void>>()
  async function exclusive<T>(fn:(signal:AbortSignal)=>Promise<T>,duringRun=false) {
    // Closing and reopening Connections can overlap discovery. Finish that
    // read before starting work rather than rejecting the user's next action.
    if (checking) await checking.catch(()=>{})
    if (preparing || (!duringRun && runs.busy) || closing) throw new Error('Another Tripo action is in progress.')
    preparing=new AbortController()
    let finished!:()=>void
    preparationDone=new Promise<void>(r=>{finished=r})
    try { return await fn(preparing.signal) } finally { preparing=undefined; preparationDone=undefined; finished() }
  }
  async function withStudio<T>(config:TripoConfig,mode:'start'|'resume'|'recover',fn:(client:StudioClient)=>Promise<T>) {
    const {client,close}=await openStudioClient(profile,config,mode)
    try { return await fn(client) } finally {
      // Polling continues after the IPC returns. Keep this RPC session alive for exactly that run.
      const cleanup=runs.settle().then(close,close)
      closingClients.add(cleanup)
      void cleanup.finally(()=>closingClients.delete(cleanup)).catch(()=>{})
    }
  }
  on('credentials',()=>keys().status())
  on('save-key',(value:unknown)=>keys().save(value as string))
  on('clear-key',()=>keys().clear())
  on('studio-status',()=>checking ??= exclusive(()=>checkStudio(profile),true).finally(()=>{checking=undefined}))
  on('studio-connect',()=>exclusive(signal=>signInStudio(profile,signal)))
  on('studio-disconnect',()=>exclusive(()=>disconnectStudio(profile)))
  on('studio-lookup',(tool:StudioTool,args:Record<string,unknown>,save:boolean)=>exclusive(signal=>studioLookup(profile,window,tool,args,save,signal),true))
  on('studio-upload-file',(kind:'image'|'model')=>exclusive(signal=>studioUploadFile(profile,window,kind,signal)))
  on('list',(token:string)=>runs.list(originOf(active(token))))
  on('start',(token:string,nodeId:string)=>exclusive(async signal=>{
    const s=active(token); await s.settle()
    const operation=resolveTripoNode(s.savedElements,nodeId)?.config.operation
    if (!operation) throw new Error('Save the Tripo step before running it.')
    const studio=isStudioStep(operation), api=studio ? undefined : await connection()
    const prepared=await prepareTripo(s,profile,nodeId,runs,api?.credentialId), count=prepared.setup.config.count ?? 1
    if (prepared.setup.config.operation!==operation) throw new Error('The Tripo step changed. Review its settings before submitting.')
    active(token); signal.throwIfAborted()
    const {response}=await dialog.showMessageBox(window,{type:'question',title:studio?'Use Tripo Studio credits?':'Submit to Tripo API?',message:studio?'Submit this step to Tripo Studio?':'Send '+count+' API task'+(count===1?'':'s')+' to Tripo?',
      detail:[prepared.setup.config.operation+' | '+(prepared.setup.config.model || 'provider default'),
        prepared.uploads+' board file(s) to upload. '+(prepared.setup.prompt ? 'The step includes a prompt. ' : '')+'Only this step runs.',
        prepared.setup.inputs.map(i=>i.role+': '+i.name+(i.taskId?' (existing task)':'')).join('\n'),
        studio ? 'Uses your Studio credit balance. Free trials and creative retries do not apply. No API credits are used.' :
          'Your Tripo API account may be charged for each task. Studio retries are separate.'].filter(Boolean).join('\n\n'),
      buttons:['Cancel','Submit '+count+' task'+(count===1?'':'s')],defaultId:0,cancelId:0})
    if (response!==1) throw new Error('Cancelled. No files or requests were sent to Tripo.')
    const start=async (client:StudioClient|TripoClient)=>{
      const request=await prepared.upload((bytes,name,mime)=>{ active(token); signal.throwIfAborted(); return client.upload(bytes,name,mime,signal) })
      active(token); signal.throwIfAborted()
      return runs.start(originOf(s),prepared.setup,request,client,api?.credentialId)
    }
    return api ? start(api.client) : withStudio(prepared.setup.config,'start',start)
  }))
  on('resume',(token:string,id:string)=>exclusive(async signal=>{
    const run=await runs.get(originOf(active(token)),id)
    if (isStudioStep(run.config.operation)) {
      return withStudio(run.config,run.attempts.at(-1)?.status==='unconfirmed'?'recover':'resume',client=>{
        signal.throwIfAborted()
        return runs.resume(originOf(active(token)),id,client,undefined,signal)
      })
    }
    const {client,credentialId}=await connection(); signal.throwIfAborted()
    await runs.resume(originOf(active(token)),id,client,credentialId,signal)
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
    const choice=await dialog.showSaveDialog(window,{...prompt('Save original Tripo output'),defaultPath:o.name+'.'+o.extension})
    if (choice.canceled || !choice.filePath) return false
    active(token); await atomicWrite(choice.filePath,bytes); return true
  })
  return {assertIdle:()=>{ if (runs.busy || preparing) throw new Error('Stop watching the active Tripo run before turning this tool off.') },
    shutdown:async ()=>{ closing=true; preparing?.abort(); await runs.shutdown(); await preparationDone; await Promise.allSettled(closingClients) }}
}

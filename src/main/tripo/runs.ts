import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isStudioMotion, type TripoAttempt, type TripoOutput, type TripoRun, type TripoSetup } from '../../shared/tripo'
import { TRIPO_OPERATIONS } from '../../shared/tripoCatalog'
import { isStudioStep } from '../../shared/tripoStudioSteps'
import { meshId, meshHash } from '../../shared/mesh'
import { extensions } from '../projectFormat'
import { atomicWrite, optionalText } from '../projectStore'
import { imageMime } from '../generation/images'
import { taskTypeFor, tripoArtifacts } from './artifacts'
import { TripoRejectedError } from './clientHttp'

export type Origin = { root:string; projectId:string; boardId:string }
type Stored = { version:1; origin:Origin; run:TripoRun; credentialId?:string }
type Submission = {path:string;body:Record<string,unknown>}
type Client = {
  submit(path:string,body:Record<string,unknown>,signal?:AbortSignal,key?:string):Promise<string>
  recover?(path:string,key:string,signal?:AbortSignal):Promise<string>
  task(id:string,signal?:AbortSignal):Promise<{status:string;type?:string;progress?:number;output:Record<string,unknown>;credits?:number;error?:string}>
  download(url:string,limit:number,signal?:AbortSignal):Promise<Uint8Array>
}
export const tripoHash = (bytes:Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const same = (a:Origin,b:Origin) => a.root === b.root && a.projectId === b.projectId && a.boardId === b.boardId
function cleanError(error:unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(/https?:\/\/[^\s]+/gi,'[remote address]').slice(0,480)
}
export class TripoRuns {
  private active?: { id:string; abort:AbortController; promise:Promise<void> }
  private reservation?:Promise<void>
  private closing=false
  private reservedId?:string
  private directory: string
  private journalLocks=new Map<string,Promise<void>>()
  private failedWrites=new Map<string,Stored>()
  constructor(profile:string, private changed:()=>void) { this.directory = join(profile,'tripo-runs') }
  get busy() { return !!this.active || !!this.reservation }
  private reserve() {
    if (this.closing) throw new Error('Mura is closing. No Tripo task was submitted.')
    if (this.busy) throw new Error('A Tripo action is already running.')
    let release!:()=>void
    this.reservation=new Promise<void>(resolve=>{release=resolve})
    return ()=>{ this.reservedId=undefined; this.reservation=undefined; release() }
  }
  manifestPath(id:string) {
    if (!meshId(id)) throw new Error('Invalid Tripo run identifier.')
    return join(this.directory,id,'run.json')
  }
  private async journal<T>(id:string,fn:()=>Promise<T>) {
    const result=(this.journalLocks.get(id) ?? Promise.resolve()).then(fn)
    const settled=result.then(()=>{},()=>{})
    this.journalLocks.set(id,settled)
    try { return await result } finally { if (this.journalLocks.get(id)===settled) this.journalLocks.delete(id) }
  }
  private async save(saved:Stored) {
    const id=saved.run.id, data=JSON.stringify(saved)
    await this.journal(id,async ()=>{
      // Windows may briefly lock the previous manifest. Only retry the local
      // replacement, never repeat the cloud operation or unlink the good file.
      for (let attempt=0;;attempt++) {
        try { await atomicWrite(this.manifestPath(id),data); break } catch (error) {
          if (attempt>=5 || !['EPERM','EBUSY','EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
          await delay(20*2**attempt)
        }
      }
    })
    this.failedWrites.delete(id)
    this.changed()
  }
  private async load(id:string):Promise<Stored|null> {
    if (this.failedWrites.has(id)) return structuredClone(this.failedWrites.get(id)!)
    const data = await this.journal(id,()=>optionalText(this.manifestPath(id)))
    if (data===null) return null
    const value = JSON.parse(data) as Stored
    if (value.version !== 1 || value.run?.id !== id || !value.origin || !Array.isArray(value.run.attempts) || !Array.isArray(value.run.outputs)) throw new Error('Unreadable Tripo run: '+id)
    if (value.run.status === 'running' && this.active?.id !== id && this.reservedId!==id) {
      if (value.run.attempts.length && value.run.attempts.every(a=>a.status==='done')) {
        value.run.status='done'
        value.run.message=value.run.attempts.length<(value.run.config.count??1) ? 'Results recovered; remaining candidates were not submitted.' : 'Results ready'
        return value
      }
      value.run.status = 'interrupted'
      for (const a of value.run.attempts) if (a.status === 'submitting' && !a.taskId) a.status = 'unconfirmed'
      value.run.message = 'Mura stopped watching. No request has been repeated. Resume only a confirmed task.'
    }
    return value
  }
  async get(origin:Origin,id:string) {
    const saved = await this.load(id)
    if (!saved) throw new Error('This Tripo run is not stored on this computer.')
    if (!same(saved.origin,origin)) throw new Error('This Tripo run belongs to another project or board.')
    return saved.run
  }
  async canReuseTask(origin:Origin,id:string,credentialId:string) {
    const saved=await this.load(id)
    return !!saved && same(saved.origin,origin) && saved.credentialId===credentialId
  }
  async list(origin:Origin) {
    let entries
    try { entries = await readdir(this.directory,{withFileTypes:true}) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error }
    const result:TripoRun[] = []
    for (const e of entries) if (e.isDirectory() && meshId(e.name)) {
      const value = await this.load(e.name)
      if (value && same(value.origin,origin)) result.push(value.run)
    }
    return result.sort((a,b)=>b.created-a.created)
  }
  private launch(saved:Stored, work:(signal:AbortSignal)=>Promise<void>) {
    const abort = new AbortController()
    if (this.closing) abort.abort()
    const promise = Promise.resolve().then(()=>work(abort.signal)).catch(async error=>{
      const a = saved.run.attempts.at(-1)
      if (a?.status === 'submitting' && !a.taskId) a.status = 'unconfirmed'
      saved.run.status = 'interrupted'
      saved.run.message = (abort.signal.aborted ? 'Stopped watching. The remote task may still run.' : cleanError(error)) +
        (a?.status === 'unconfirmed' ? ' Submission not confirmed; check Tripo before starting another paid task.' : ' No new request was submitted as a retry.')
      await this.save(saved)
    }).finally(()=>{ this.active = undefined; this.changed() })
    this.active = {id:saved.run.id,abort,promise}
    // Surface disk failures even when no renderer is currently attached.
    void promise.catch(error=>{
      saved.run.status='interrupted'
      saved.run.message='Could not save Tripo run history: '+cleanError(error)+'. Keep Mura open and note the task ID before retrying.'
      this.failedWrites.set(saved.run.id,structuredClone(saved)); this.changed()
      console.error('Could not persist Tripo run:',cleanError(error))
    })
  }
  async start(origin:Origin, setup:TripoSetup, submission:Submission, client:Client, credentialId?:string) {
    const release=this.reserve()
    try {
      const count = setup.config.count ?? 1
      if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error('Invalid candidate count.')
      const run:TripoRun = {...structuredClone(setup),id:randomUUID(),boardId:origin.boardId,created:Date.now(),status:'running',message:'Starting',attempts:[],outputs:[]}
      const saved:Stored = {version:1,origin,run,credentialId}
      this.reservedId=run.id
      await mkdir(join(this.directory,run.id),{recursive:true})
      await this.save(saved)
      this.launch(saved,async signal=>{
        for (let i=0;i<count;i++) {
          signal.throwIfAborted()
          const a:TripoAttempt = {status:'submitting'}
          run.attempts.push(a); run.message = 'Submitting task '+(i+1)+' of '+count
          // Write the intent first. A lost POST response is never safe to replay.
          await this.save(saved)
          signal.throwIfAborted()
          try { a.taskId = await client.submit(submission.path,submission.body,signal,isStudioStep(run.config.operation) ? run.id : undefined) }
          catch (error) {
            if (!(error instanceof TripoRejectedError)) throw error
            a.status='failed'; run.status='failed'; run.message=cleanError(error)+'. No further candidates submitted.'
            await this.save(saved); return
          }
          a.status = 'waiting'; await this.save(saved)
          if (!await this.collect(saved,a,client,signal)) return
        }
        run.status = 'done'; run.message = 'Results ready'; await this.save(saved)
      })
      return structuredClone(run)
    } finally { release() }
  }
  private async collect(saved:Stored,a:TripoAttempt,client:Client,signal:AbortSignal) {
    const run = saved.run, started = Date.now(), index = run.attempts.indexOf(a)
    while (Date.now()-started < 5*60_000) {
      signal.throwIfAborted()
      const task = await client.task(a.taskId!,signal)
      if (task.credits !== undefined) a.credits = task.credits
      if (task.status === 'success') {
        const fallback=run.config.operation==='export' && run.config.settings.texture_packaging==='zip' ? 'zip' :
          String(run.config.settings.format ?? run.config.settings.out_format ?? (run.config.operation==='export'?'fbx':'glb')).toLowerCase()
        const artifacts = tripoArtifacts(run.config.operation,task.output,fallback)
        for (const part of artifacts) {
          if (run.outputs.some(o=>o.attempt===index && (part.studioAssetId?o.studioAssetId===part.studioAssetId:o.role===part.role))) continue
          const limit = part.kind === 'image' ? 32*1024*1024 : 256*1024*1024
          const bytes = part.report !== undefined ? Buffer.from(part.report) : Buffer.from(await client.download(part.url!,limit,signal))
          if (!bytes.length) throw new Error('Tripo returned an empty result.')
          const mime = part.kind === 'image' ? imageMime(bytes) : undefined
          const magic=bytes.toString('latin1',0,4)
          const ext = mime ? extensions[mime] : magic==='glTF' ? 'glb' : magic==='PK\x03\x04' ? 'zip' : part.extension
          const taskType = part.taskType ?? task.type ?? taskTypeFor(run.config.operation)
          const kind = ['file','mesh'].includes(part.kind) ? (ext==='glb' && !isStudioMotion({taskType,role:part.role}) ? 'mesh' : 'file') : part.kind
          const label=TRIPO_OPERATIONS.find(op=>op.id===run.config.operation)?.label ?? run.config.operation
          const name=part.role==='image' ? label+' - Candidate '+(index+1) : part.role==='model' ? label : label+' - '+part.role
          const output:TripoOutput = { id:randomUUID(),kind,role:part.role,name,
            attempt:index,extension:ext,mime,hash:tripoHash(bytes),taskId:part.taskId ?? a.taskId!,taskType,report:part.report,
            ...(part.studioAssetId && {studioAssetId:part.studioAssetId}) }
          await atomicWrite(this.outputPath(run.id,output),bytes)
          run.outputs.push(output); await this.save(saved)
        }
        a.status = 'done'; a.progress = 100; await this.save(saved); return true
      }
      if (['failed','cancelled','canceled','banned','expired'].includes(task.status)) {
        a.status='failed'; run.status='failed'; run.message=cleanError(task.error || 'Tripo task '+task.status)+'. No further candidates submitted.'
        await this.save(saved); return false
      }
      if (a.progress!==task.progress || run.message!==task.status) {
        a.progress=task.progress; run.message=task.status; await this.save(saved)
      }
      await delay(1800,undefined,{signal})
    }
    throw new Error('Stopped polling after five minutes. Resume the existing task to check again.')
  }
  async resume(origin:Origin,id:string,client:Client,credentialId?:string,signal?:AbortSignal) {
    const release=this.reserve()
    try {
      const run=await this.get(origin,id), a=run.attempts.at(-1)
      if (run.status!=='interrupted' || !a) throw new Error('No interrupted task to resume. No request was sent.')
      if (credentialId && !await this.canReuseTask(origin,id,credentialId)) throw new Error('Resume this task with the original API key. No request was sent.')
      if (a.status==='unconfirmed' && !a.taskId && isStudioStep(run.config.operation) && client.recover) {
        const path=TRIPO_OPERATIONS.find(op=>op.id===run.config.operation)!.path
        a.taskId=await client.recover(path,id,signal)
        a.status='waiting'
      }
      if (a.status!=='waiting' || !a.taskId) throw new Error('No confirmed task to resume. No request was sent.')
      const saved:Stored={version:1,origin,run,credentialId}
      this.reservedId=id
      run.status='running'; run.message='Resuming existing task'; await this.save(saved)
      this.launch(saved,async signal=>{
        if (!await this.collect(saved,a,client,signal)) return
        run.status='done'; run.message=run.attempts.length<(run.config.count??1) ? 'Recovered this task; remaining candidates were not submitted.' : 'Results ready'
        await this.save(saved)
      })
    } finally { release() }
  }
  async stop(origin:Origin,id:string) {
    await this.get(origin,id)
    if (this.active?.id===id) { this.active.abort.abort(); await this.active.promise }
  }
  async settle() { await this.active?.promise }
  async shutdown() {
    this.closing=true; this.active?.abort.abort()
    await this.reservation
    this.active?.abort.abort(); await this.settle()
  }
  outputPath(id:string,o:TripoOutput) {
    this.manifestPath(id)
    if (!meshId(o.id) || !/^[a-z0-9]{1,6}$/.test(o.extension) || !meshHash(o.hash)) throw new Error('Invalid Tripo output identity.')
    return join(this.directory,id,o.id+'.'+o.extension)
  }
  async output(origin:Origin,id:string,outputId:string) {
    const run=await this.get(origin,id), output=run.outputs.find(o=>o.id===outputId)
    if (!output) throw new Error('Tripo result unavailable on this board.')
    return output
  }
  async read(origin:Origin,id:string,outputId:string) {
    const o=await this.output(origin,id,outputId), data=await readFile(this.outputPath(id,o))
    if (tripoHash(data)!==o.hash) throw new Error('The stored Tripo result changed. It was not imported.')
    return data
  }
}

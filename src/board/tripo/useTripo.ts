import { useEffect, useLayoutEffect, useMemo, useState, type MutableRefObject } from 'react'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import type { TripoRun } from '../../shared/tripo'
import type { useProject } from '../useProject'
import { placeTripoResults } from './elements'
import { rememberEditingConfig } from '../generationEditing'

const empty:TripoRun[]=[]
export function useTripo(api:API|null,workspace:ReturnType<typeof useProject>,importing:MutableRefObject<boolean>,enabled:boolean,connectionsOpen:boolean) {
  const {project,revision}=workspace
  const [apiReady,setApiReady]=useState(false)
  useEffect(()=>{
    if (!enabled || connectionsOpen) { setApiReady(false); return }
    let active=true
    void window.desktop.tripo.credentials().then(status=>{if(active)setApiReady(status.configured)})
      .catch(error=>{if(active)workspace.setError(String(error))})
    return ()=>{active=false}
  },[enabled,connectionsOpen])
  const session=useMemo(()=>({abort:new AbortController(),fresh:new Set<string>(),listing:0}),[enabled,project?.token,revision])
  useLayoutEffect(()=>{
    session.abort=new AbortController()
    return ()=>session.abort.abort()
  },[session])
  const [listing,setListing]=useState<{session:typeof session;runs:TripoRun[]}>(), [pending,setPending]=useState(false)
  const runs=listing?.session===session ? listing.runs : empty
  const current=()=>enabled && !session.abort.signal.aborted && workspace.isCurrent(revision)
  async function refresh() {
    if (!current() || !project) return
    const n=++session.listing, next=await window.desktop.tripo.list(project.token)
    if (current() && session.listing===n) setListing({session,runs:next})
  }
  useEffect(()=>{
    if (!enabled || !project) return
    const load=()=>{void refresh().catch(e=>{if(current()) workspace.setError(String(e))})}
    load(); return window.desktop.tripo.onChanged(load)
  },[session])
  async function flush() {
    const {scrollX,scrollY,zoom,theme,viewBackgroundColor}=api!.getAppState()
    await workspace.flush(revision,{elements:api!.getSceneElements(),files:api!.getFiles(),appState:{scrollX,scrollY,zoom,theme,viewBackgroundColor}})
  }
  async function action(fn:(token:string)=>Promise<void>) {
    if (!enabled || importing.current || workspace.busy) return
    if (!api || !project) {workspace.setError('Save this board in a Mura project before using Tripo.');return}
    if (!current()) return
    importing.current=true; setPending(true); workspace.setError('')
    try { await fn(project.token) } catch (e) { if(current()) workspace.setError(String(e)) }
    finally { importing.current=false; setPending(false) }
  }
  async function start(nodeId:string) { await action(async token=>{
    await flush(); if (!current()) return
    const config=api!.getSceneElements().find(e=>e.id===nodeId)?.customData?.muraGenerator
    const run=await window.desktop.tripo.start(token,nodeId)
    session.fresh.add(run.id); await refresh()
    if (current() && config?.provider==='tripo' && run.inputs.some(i=>i.role==='image')) {
      try { rememberEditingConfig(config) } catch (error) { workspace.setError('Could not remember these editing settings: '+String(error)) }
    }
  }) }
  async function resume(run:TripoRun) { await action(async token=>{
    await window.desktop.tripo.resume(token,run.id); session.fresh.add(run.id); await refresh()
  }) }
  async function stop(run:TripoRun) { await action(async token=>{ await window.desktop.tripo.stop(token,run.id); await refresh() }) }
  async function add(run:TripoRun) { await action(async token=>{
    const placed=await placeTripoResults(api!,token,run,session.abort.signal,current)
    await flush()
    if (current()) { workspace.setMessage(placed.count ? 'Added '+placed.count+' Tripo result(s) to the board' : 'Tripo results are already on the board')
      const warning=[run.status==='interrupted' || run.status==='failed' ? run.message : '',placed.warning].filter(Boolean).join('\n')
      if (warning) workspace.setError(warning) }
  }) }
  useEffect(()=>{
    if (!current() || pending || workspace.busy || importing.current || !api) return
    const run=runs.find(r=>r.status!=='running' && session.fresh.has(r.id))
    if (!run) return
    session.fresh.delete(run.id)
    if (run.outputs.length) void add(run)
    else if (run.status!=='done') workspace.setError(run.message)
  },[session,runs,pending,workspace.busy,api])
  async function save(runId:string,outputId:string) { await action(async token=>{
    if (await window.desktop.tripo.export(token,runId,outputId) && current()) workspace.setMessage('Saved the original Tripo output')
  }) }
  return {runs,pending,apiReady,start,resume,stop,add,save}
}
export type TripoActions=ReturnType<typeof useTripo>

import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { meshCard, type MeshCandidate, type MeshCard, type MeshIndex, type MeshPolicy, type MeshStatus } from '../../shared/mesh'
import { tripoMeshResult } from '../../shared/tripoStudio'
import { itemAtPoint } from '../generationEditing'
import { placeGenerationOutput } from '../generationLayout'
import { insertCard, replacePoster } from './meshElements'
import { makeMeshPoster } from './poster'
import { MeshInspector } from './MeshInspector'
import { TripoMeshDetails } from './TripoMeshDetails'
import './mesh.css'

type Point={clientX:number;clientY:number}
export interface MeshBoardHandle { open():void; drop(at:Point):void }
type Props={ref:Ref<MeshBoardHandle>;api:API;host:HTMLElement;token?:string;selected:readonly ExcalidrawElement[];details:HTMLElement|null;
  importing:RefObject<boolean>;busy:boolean;error:(s:string)=>void;message:(s:string)=>void}
export function MeshBoard({ref,api,host,token,selected,details,importing,busy,error,message}:Props) {
  const [active,setActive]=useState<string|null>(null), [open,setOpen]=useState(false), [candidate,setCandidate]=useState<MeshCandidate|null>(null)
  const [policy,setPolicy]=useState<MeshPolicy>('follow'), [index,setIndex]=useState<MeshIndex|null>(null)
  const [working,setWorking]=useState(false), [status,setStatus]=useState<Record<string,string>>({}), [problem,setProblem]=useState('')
  const dialog=useRef<HTMLDialogElement>(null), point=useRef<Point|undefined>(undefined)
  const lifecycle=useRef(new AbortController()), inspecting=useRef<string|null>(null)
  const scanning=useRef<AbortController|null>(null), rescan=useRef<string|true|null>(null)
  const card=selected.length===1 ? meshCard(selected[0]) : undefined, source=card && index?.sources[card.sourceId]
  const tripo=card && tripoMeshResult(selected[0])
  const reload=async()=>{if(token){const next=await window.desktop.mesh.index(token);if(!lifecycle.current.signal.aborted)setIndex(next)}}
  function fail(e:unknown){const msg=String(e);setProblem(msg);error(msg)}
  function closeInspect(){inspecting.current=null;setActive(null);host.querySelector<HTMLElement>('.excalidraw')?.focus({preventScroll:true})}
  const closeInspector=useCallback(closeInspect,[host])
  function inspect(id:string){
    if(busy || importing.current || !token)return
    inspecting.current=id
    if(scanning.current) scanning.current.abort()
    else setActive(id)
  }
  async function run(fn:()=>Promise<void>){
    if(busy || importing.current)return
    scanning.current?.abort()
    importing.current=true;setWorking(true);setProblem('')
    try {await fn()}catch(e){if(!lifecycle.current.signal.aborted)fail(e)}finally{importing.current=false;if(!lifecycle.current.signal.aborted)setWorking(false)}
  }
  function menu(){
    if(!token){error('Save or open a project before adding a mesh. Your draft is unchanged.');return false}
    closeInspect();setCandidate(null);setPolicy('follow');setProblem('');setOpen(true);return true
  }
  async function choose(drop:boolean){
    if(!token)return
    const result=await (drop ? window.desktop.mesh.takeDrop(token) : window.desktop.mesh.pick(token))
    if(drop && !result)throw new Error('Could not read the dropped file. Use Choose mesh file instead.')
    if(result&&!lifecycle.current.signal.aborted)setCandidate(result)
  }
  useImperativeHandle(ref,()=>({ open(){point.current=undefined;menu()},drop(at){if(menu()){point.current=at;void run(()=>choose(true))}} }))
  useEffect(()=>{if(open)dialog.current?.showModal()},[open])
  useEffect(()=>{lifecycle.current=new AbortController();void reload().catch(fail);return ()=>lifecycle.current.abort()},[token])
  useEffect(()=>{if(card && !index?.sources[card.sourceId]) void reload().catch(fail)},[card?.sourceId])
  async function prepareFile(token:string, file:MeshCandidate, policy:MeshPolicy, sig:AbortSignal, beforeCommit?:()=>void) {
    message('Preparing mesh preview...')
    const result=await window.desktop.mesh.prepareImport(token,file.id);sig.throwIfAborted()
    const poster=await makeMeshPoster(result.glb,{shading:'material'},sig);sig.throwIfAborted()
    beforeCommit?.()
    const source=await window.desktop.mesh.finishImport(token,file.id,policy,result.revision);sig.throwIfAborted()
    const marker:MeshCard={sourceId:source.id,posterRevision:result.revision,shading:'material'}
    return {source,marker,poster}
  }
  async function add(){
    if(!token||!candidate)return
    const {source,marker,poster}=await prepareFile(token,candidate,policy,lifecycle.current.signal)
    insertCard(api,source.name,marker,poster,point.current)
    await reload();setOpen(false);message('Mesh added')
  }
  async function importEdit(id:string) {
    if(!token)return
    const sig=lifecycle.current.signal, file=await window.desktop.mesh.pickEditedGlb(token)
    sig.throwIfAborted()
    if(!file)return
    const target=()=>{
      const item=api.getSceneElements().find(e=>e.id===id), result=item && tripoMeshResult(item)
      if(!item || !result)throw new Error('The selected mesh result is no longer on this board.')
      return {item,result}
    }
    const {source,marker,poster}=await prepareFile(token,file,'copy',sig,target), {item,result}=target()
    const side=item.width, scene=placeGenerationOutput(api.getSceneElements().filter(e=>e.type!=='arrow'),{x:item.x+side+32,y:item.y,width:side,height:side})
    const ids=api.getAppState().selectedElementIds
    insertCard(api,source.name,marker,poster,undefined,{scene:{...scene,side},select:!!ids[id] && Object.keys(ids).length===1,
      customData:{muraTripoMeshVersion:result.origin}})
    await reload();message('Edited mesh added as a separate version')
  }
  const scan=useEffectEvent(async(force?:string)=>{
    if(!token || busy || inspecting.current || importing.current || open || lifecycle.current.signal.aborted)return
    if(scanning.current){rescan.current=force||rescan.current||true;return}
    const state=api.getAppState(), z=state.zoom.value
    const cards=api.getSceneElements().filter(e=>{const m=meshCard(e);if(!m)return false
      if(force)return m.sourceId===force
      const x=(e.x+state.scrollX)*z,y=(e.y+state.scrollY)*z
      return x+e.width*z>=0 && x<=state.width && y+e.height*z>=0 && y<=state.height})
    if(!cards.length)return
    const controller=new AbortController(), sig=AbortSignal.any([lifecycle.current.signal,controller.signal])
    scanning.current=controller
    try{
      const states=await window.desktop.mesh.check(token,cards.map(e=>({id:meshCard(e)!.sourceId,revision:meshCard(e)!.posterRevision})))
      sig.throwIfAborted()
      const pending=new Map<string, string[]>(), changes:Record<string,string>={}
      cards.forEach((e,i)=>{const m=meshCard(e)!,s:MeshStatus=states[i]
        changes[m.sourceId]=s==='missing'?'Missing mesh source. Restore the project copy or locate the external link.':''
        if(s==='changed'||force&&s!=='missing'){const ids=pending.get(m.sourceId)??[];ids.push(e.id);pending.set(m.sourceId,ids)} })
      for(const [id,ids] of pending){
        if(inspecting.current)break
        try{
          const requestId=crypto.randomUUID()
          const cancel=()=>{void window.desktop.mesh.cancelInspect(token,requestId).catch(()=>{})}
          sig.addEventListener('abort',cancel,{once:true})
          const result=await window.desktop.mesh.inspect(token,id,requestId).finally(()=>sig.removeEventListener('abort',cancel));sig.throwIfAborted()
          const staged:{id:string;marker:MeshCard;png:string}[]=[]
          for(const cardId of ids){
            const e=api.getSceneElements().find(e=>e.id===cardId), m=e&&meshCard(e)
            if(m && m.sourceId===id && (force || m.posterRevision!==result.revision)){const marker={...m,posterRevision:result.revision};staged.push({id:cardId,marker,png:await makeMeshPoster(result.glb,marker,sig)})}
          }
          sig.throwIfAborted()
          await window.desktop.mesh.acknowledge(token,id,result.revision);sig.throwIfAborted()
          for(const p of staged)replacePoster(api,p.id,p.marker,p.png,false)
        }catch(e){if(sig.aborted)return;changes[id]='Preview stale: '+String(e);error(changes[id])}
      }
      sig.throwIfAborted();setStatus(s=>({...s,...changes}));if(pending.size)await reload()
    }catch(e){if(!sig.aborted)fail(e)}finally{
      scanning.current=null
      const pending=rescan.current;rescan.current=null
      if(!lifecycle.current.signal.aborted){
        if(inspecting.current)setActive(inspecting.current)
        else if(pending)queueMicrotask(()=>void scan(pending===true?undefined:pending))
      }
    }
  })
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>void scan(),350)}
    const dbl=(event:MouseEvent)=>{
      if(!(event.target instanceof Element)||!event.target.matches('canvas.interactive'))return
      const hit=itemAtPoint(api.getSceneElements(),viewportCoordsToSceneCoords(event,api.getAppState()))
      if(hit && meshCard(hit)){event.preventDefault();event.stopImmediatePropagation();inspect(hit.id)}
    }
    host.addEventListener('dblclick',dbl,true);window.addEventListener('focus',schedule);const off=api.onScrollChange(schedule);schedule()
    return ()=>{clearTimeout(timer);off();host.removeEventListener('dblclick',dbl,true);window.removeEventListener('focus',schedule)}
  },[api,host,token,busy,active,open,working])
  const storage=<label>Project mesh storage <select aria-label="Project mesh storage" disabled={working || !index} value={index?.mode??'link'}
    onChange={e=>{const mode=e.target.value as 'copy'|'link';void run(async()=>{await window.desktop.mesh.mode(token!,mode);await reload()})}}>
    <option value="link">Link to source</option><option value="copy">Copy into project</option></select></label>
  const policies=<><option value="follow">Follow project</option><option value="link">Always link</option><option value="copy">Always copy</option></>
  return <>
    {open&&<dialog ref={dialog} className="entry-dialog mesh-dialog" aria-label="Mesh files" onCancel={e=>{if(working)e.preventDefault();else setOpen(false)}}>
      <span className="eyebrow">PROJECT ASSETS</span><h2>Mesh files</h2>{storage}
      <p>Choose a self-contained GLB or a Blender scene you trust. Blender may read linked local files when opening the scene. Linked meshes follow saved edits.</p>
      <button disabled={working} onClick={()=>void run(()=>choose(false))}>{candidate?'Choose another file':'Choose mesh file'}</button>
      {candidate&&<><strong>{candidate.name}</strong><label>This mesh <select aria-label="Import storage" value={policy} disabled={working} onChange={e=>setPolicy(e.target.value as MeshPolicy)}>{policies}</select></label></>}
      {problem&&<p role="alert">{problem}</p>}
      <div className="dialog-actions"><button disabled={working} onClick={()=>setOpen(false)}>Close</button>
        <button className="primary" disabled={!candidate||working} onClick={()=>void run(add)}>{working?'Working...':'Add to board'}</button></div>
    </dialog>}
    {active&&token&&<MeshInspector key={active} api={api} host={host} id={active} token={token} close={closeInspector} error={error} ready={()=>{void reload().catch(fail);message('Mesh preview saved')}}/>}
    {details&&card&&createPortal(<div className={'details-body mesh-details' + (tripo?' tripo-result-details':'')}><span className="eyebrow">{tripo ? (tripo.edited?'TRIPO / EDITED VERSION':'TRIPO / MESH RESULT') : '3D MESH'}</span><h2>{selected[0]?.customData?.name}</h2>
      {tripo&&<TripoMeshDetails key={selected[0].id} api={api} item={selected[0]} result={tripo} busy={busy||working||!token||!!active}
        open={url=>void run(()=>window.desktop.mesh.openTripoStudio(token!,card.sourceId,url))}
        importEdit={()=>void run(()=>importEdit(selected[0].id))}/>}
      <p>{status[card.sourceId] || (source ? source.location==='copy'?'Project copy':'External link' : 'Checking mesh storage...')}</p>
      <button disabled={working} onClick={()=>inspect(selected[0].id)}>Inspect 3D</button>
      <button disabled={working||!!active} onClick={()=>void scan(card.sourceId)}>Refresh now</button>
      {source&&<label>Asset storage <select aria-label="Asset storage" disabled={working} value={source.policy} onChange={e=>{const policy=e.target.value as MeshPolicy;void run(async()=>{await window.desktop.mesh.policy(token!,source.id,policy);await reload()})}}>{policies}</select></label>}
      {source?.location==='link'&&<button disabled={working} onClick={()=>void run(async()=>{await window.desktop.mesh.locate(token!,source.id);await reload();setTimeout(()=>void scan(source.id),0)})}>Locate source</button>}
      <p>Double-click the card to orbit. Escape returns to the board.</p></div>,details)}
  </>
}

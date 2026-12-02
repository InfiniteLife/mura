import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { meshCard, type MeshCard } from '../../shared/mesh'
import type { MeshViewer } from './viewer'
import { replacePoster } from './meshElements'

export function MeshInspector({api,id,token,host,close,error,ready}: {api:API; id:string; token:string; host:HTMLElement; close:()=>void; error:(s:string)=>void; ready:()=>void}) {
  const area=useRef<HTMLDivElement>(null), panel=useRef<HTMLDivElement>(null), live=useRef<MeshViewer|null>(null)
  const [loaded,setLoaded]=useState(false), [shading,setShading]=useState<MeshCard['shading']>('material'), [revision,setRevision]=useState('')
  const [saving,setSaving]=useState(false)
  const item=api.getSceneElements().find(e=>e.id===id), marker=item && meshCard(item)
  useLayoutEffect(()=>{
    function place(){
      const el=api.getSceneElements().find(e=>e.id===id), state=api.getAppState(), box=panel.current
      if (!el || !box) return
      const rect=host.getBoundingClientRect(), z=state.zoom.value
      const w=Math.min(host.clientWidth,Math.max(300,el.width*z)), h=Math.min(host.clientHeight,Math.max(290,el.height*z))
      const cx=state.offsetLeft-rect.left+(state.scrollX+el.x+el.width/2)*z, cy=state.offsetTop-rect.top+(state.scrollY+el.y+el.height/2)*z
      Object.assign(box.style,{left:Math.max(0,Math.min(cx-w/2,rect.width-w))+'px',top:Math.max(0,Math.min(cy-h/2,rect.height-h))+'px',width:w+'px',height:h+'px'})
    }
    place(); const off=api.onChange(place), observer=new ResizeObserver(place); observer.observe(host)
    return ()=>{off();observer.disconnect()}
  },[id,api,host])
  useEffect(()=>{
    const controller=new AbortController()
    if (!marker || !area.current) return
    const container=area.current, requestId=crypto.randomUUID()
    void (async()=>{
      const [result,{openMeshViewer}]=await Promise.all([window.desktop.mesh.inspect(token,marker.sourceId,requestId,true),import('./viewer')])
      controller.signal.throwIfAborted()
      live.current=await openMeshViewer(container,result.glb,marker,controller.signal)
      setRevision(result.revision);setShading(marker.shading);setLoaded(true); panel.current?.focus({preventScroll:true})
    })().catch(e=>{if (!controller.signal.aborted) {error(String(e));close()}})
    return ()=>{controller.abort();live.current=null;void window.desktop.mesh.cancelInspect(token,requestId).catch(()=>{})}
  },[id,token])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close()}}
    window.addEventListener('keydown',key,true);return ()=>window.removeEventListener('keydown',key,true)
  },[close])
  async function savePreview() {
    const viewer=live.current
    if(!marker || !viewer || saving)return
    setSaving(true)
    try {
      const next={...marker,posterRevision:revision,camera:viewer.getCamera(),shading}, poster=viewer.capturePoster()
      await window.desktop.mesh.acknowledge(token,marker.sourceId,revision)
      if(live.current!==viewer)return
      replacePoster(api,id,next,poster,true);ready()
    } catch(e){if(live.current===viewer)error(String(e))}
    finally{if(live.current===viewer)setSaving(false)}
  }
  return <div className="mesh-inspector" ref={panel} role="region" aria-label="3D mesh inspector" tabIndex={-1}>
    <header><strong>{item?.customData?.name || 'Mesh'}</strong><button onClick={close}>Done</button></header>
    <div className="mesh-surface" ref={area}>{!loaded && <span>Loading mesh...</span>}</div>
    <footer><button disabled={!loaded} onClick={()=>live.current?.frame()}>Frame model</button>
      <button disabled={!loaded} aria-pressed={shading==='clay'} onClick={()=>{const v=shading==='clay'?'material':'clay';live.current?.setShading(v);setShading(v)}}>Clay</button>
      <button disabled={!loaded||saving} onClick={()=>void savePreview()}>Use view as preview</button></footer>
    <small>{loaded && <span className="mesh-count">{live.current?.triangles.toLocaleString()} triangles · </span>}Drag to orbit · Wheel to zoom · Double-click a point to focus</small>
  </div>
}

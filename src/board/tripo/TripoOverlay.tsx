import { useLayoutEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, getSceneVersion } from '@excalidraw/excalidraw'
import type { ExcalidrawElement as Element } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { TRIPO_OPERATIONS } from '../../shared/tripoCatalog'
import { tripoNode, tripoMarker, type TripoRun } from '../../shared/tripo'

export function TripoOverlay({api,enabled,runs,details}:{api:API;enabled:boolean;runs:TripoRun[];details:()=>void}) {
  const layer=useRef<HTMLDivElement>(null),[scene,setScene]=useState<readonly Element[]>([])
  useLayoutEffect(()=>{
    let version=-1, previous:readonly Element[]|undefined, related:readonly Element[]=[]
    const sync=()=>{
      const elements=api.getSceneElements()
      if (elements!==previous) {
        previous=elements
        const ids=new Set<string>()
        for (const e of elements) {
          const node=tripoNode(e)
          if (node) { ids.add(e.id); for (const b of node.inputs) ids.add(b.elementId) }
          else if (tripoMarker(e)) { ids.add(e.id); ids.add(tripoMarker(e)!.generatorId) }
        }
        related=ids.size ? elements.filter(e=>ids.has(e.id)) : []
      }
      const now=getSceneVersion(related)
      if (now!==version) {version=now;setScene([...related])}
      if (layer.current && related.length) {
        const {scrollX,scrollY,zoom}=api.getAppState()
        layer.current.style.transform='translate('+scrollX*zoom.value+'px,'+scrollY*zoom.value+'px) scale('+zoom.value+')'
      }
    }
    sync(); return api.onChange(sync)
  },[api])
  const nodes=scene.filter(e=>tripoNode(e)), byId=new Map(scene.map(e=>[e.id,e]))
  const wires:{source:Element;target:Element;key:string}[]=[]
  for (const node of nodes) for (const b of tripoNode(node)!.inputs) {
    if (!b || typeof b.elementId!=='string') continue
    const source=byId.get(b.elementId); if (source) wires.push({source,target:node,key:node.id+':'+b.role+':'+b.elementId})
  }
  for (const e of scene) { const m=tripoMarker(e),source=m && byId.get(m.generatorId)
    if (source && !(source.customData?.muraGenerator && e.groupIds.some(id=>id.startsWith('mura-results:')))) wires.push({source,target:e,key:e.id}) }
  return <div className="generation-overlay tripo-overlay"><div ref={layer} className="generation-scene">
    {wires.length>0 && <svg className="tripo-lines" aria-hidden="true">{wires.map(({source,target,key})=>{
      const x=source.x+source.width/2,y=source.y+source.height,tx=target.x+target.width/2,ty=target.y,mid=(ty+y)/2
      return <path key={key} d={'M '+x+' '+y+' C '+x+' '+mid+', '+tx+' '+mid+', '+tx+' '+ty}/>
    })}</svg>}
    {nodes.map(el=>{
      const node=tripoNode(el)!, op=TRIPO_OPERATIONS.find(o=>o.id===node.config.operation), run=runs.find(r=>r.generatorId===el.id)
      return <div key={el.id} className="generation-node tripo-pill" style={{left:el.x,top:el.y,width:el.width,height:el.height,transform:'rotate('+el.angle+'rad)'}}>
        <button className="generation-title" onClick={()=>{api.updateScene({appState:{selectedElementIds:{[el.id]:true}},captureUpdate:CaptureUpdateAction.NEVER});details()}}>
          <span>{op?.label || 'Tripo step'}</span></button><span className="generation-provider">{op?.group.startsWith('Studio MCP') ? 'Studio MCP' : 'Tripo API'}</span>
        <span className="generation-node-status">{enabled ? (run ? run.status+' · '+run.outputs.length+' output'+(run.outputs.length===1?'':'s') : node.inputs.length+' input'+(node.inputs.length===1?'':'s')+' · configure') : 'Tool off'}</span>
      </div>
    })}
  </div></div>
}

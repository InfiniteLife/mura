import { useState } from 'react'
import type { ExcalidrawElement as Element } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { buildTripoRequest, defaultTripoConfig, describeTripo, reconcileTripoSettings, TRIPO_OPERATIONS, type TripoConfig, type TripoInputs as RequestInputs, type TripoSlot } from '../../shared/tripoCatalog'
import { boundNoteText } from '../../shared/noteText'
import { tripoNode, type TripoNode, type TripoRun } from '../../shared/tripo'
import { isStudioStep, studioModelLabel } from '../../shared/tripoStudioSteps'
import { Control } from './StudioFields'
import { StudioLibrary } from './StudioLibrary'
import { fits, setTripoNode } from './elements'
import { TripoInputs } from './TripoInputs'
import type { TripoActions } from './useTripo'
import { isTripoImageOperation } from '../../shared/tripoGeneration'
import { convertTripoImageGenerator } from './imageGenerator'

// Show missing inputs and incompatible settings before Run. The main process
// still verifies originals, model ownership and real identifiers before upload.
function studioSetupProblem(node:TripoNode, slots:readonly TripoSlot[], elements:readonly Element[]) {
  const inputs:RequestInputs={prompt:node.prompt,images:[]}
  try {
    for (const binding of node.inputs) {
      const slot=slots.find(s=>s.role===binding.role), source=elements.find(e=>e.id===binding.elementId)
      if (!slot || !source || !fits(slot,source,node.config.operation)) return 'Reconnect or remove the '+(slot?.label ?? binding.role)+' input.'
      if (slot.kind==='image') inputs.images.push({role:slot.role,value:'board-reference'})
      if (slot.kind==='mesh') inputs.mesh='00000000-0000-4000-8000-000000000001'
      if (slot.kind==='prompt') {
        const text=source.type==='text' ? source.originalText : boundNoteText(elements,source)
        if (!text?.trim()) return 'The connected prompt is empty.'
        inputs.prompt=[inputs.prompt,text].filter(s=>s.trim()).join('\n\n')
      }
    }
    buildTripoRequest(node.config,inputs)
  } catch (error) { return error instanceof Error ? error.message : String(error) }
}

export function TripoHistory({runs,actions,busy}:{runs:TripoRun[];actions:TripoActions;busy:boolean}) {
  if (!runs.length) return <p className="tripo-hint">No runs yet. Changing settings never starts a task.</p>
  return <div className="tripo-history">{runs.map((r,i)=>{
    const a=r.attempts.at(-1)
    return <details key={r.id} open={i===0}><summary>{r.config.operation} · {r.status}{r.status==='running' && a?.progress!==undefined ? ' '+a.progress+'%' : ''}</summary>
      <small>{new Date(r.created).toLocaleString()} · {r.attempts.length} of {r.config.count??1} attempted</small><p>{r.message}</p>
      {r.status==='running' && <button disabled={busy} onClick={()=>void actions.stop(r)}>Stop watching</button>}
      {r.status==='interrupted' && a?.taskId && a.status==='waiting' && <button disabled={busy} onClick={()=>void actions.resume(r)}>Resume existing task / download</button>}
      {r.status==='interrupted' && a?.status==='unconfirmed' && isStudioStep(r.config.operation) && <button disabled={busy} onClick={()=>void actions.resume(r)}>Look up original Studio task</button>}
      {r.outputs.length>0 && <button disabled={busy} onClick={()=>void actions.add(r)}>Add results to board ({r.outputs.length})</button>}
      {r.outputs.map(o=><div className="tripo-output" key={o.id}><span>{o.name} · {o.extension.toUpperCase()}</span>
        <button disabled={busy} aria-label={'Save original '+o.name} onClick={()=>void actions.save(r.id,o.id)}>Save original</button></div>)}
      <details><summary>Inputs, settings &amp; task IDs</summary><pre>{JSON.stringify({model:r.config.model,settings:r.config.settings,prompt:r.prompt,inputs:r.inputs,attempts:r.attempts,
        ...(isStudioStep(r.config.operation)&&{idempotency_key:r.id,assets:r.outputs.map(o=>({role:o.role,asset_id:o.studioAssetId}))})},null,2)}</pre></details>
    </details>
  })}</div>
}
export function TripoPanel({item,api,actions,busy,enabled,settings,connections}:{item:Element;api:API;actions:TripoActions;busy:boolean;enabled:boolean;settings:()=>void;connections:()=>void}) {
  const node=tripoNode(item)!, [retry,setRetry]=useState(false), [conversionError,setConversionError]=useState('')
  let descriptor
  try { descriptor=describeTripo(node.config) } catch { return <section className="details-body"><h2>Unknown Tripo step</h2><p>This board item is preserved. Its model or settings are not recognized by this Mura version.</p></section> }
  const d=descriptor, runs=actions.runs.filter(r=>r.generatorId===item.id), count=node.config.count??1
  const patch=(next:TripoNode)=>setTripoNode(api,item.id,next)
  const elements=api.getSceneElements().filter(e=>e.id!==item.id)
  function change(config:TripoConfig) {
    config=reconcileTripoSettings(config)
    const slots=describeTripo(config).slots
    const next={...node,config,prompt:slots.some(s=>s.kind==='prompt') ? node.prompt : '',
      inputs:slots.flatMap(slot=>node.inputs.filter(b=>b.role===slot.role && elements.some(e=>e.id===b.elementId && fits(slot,e,config.operation))).slice(0,slot.max))}
    if (isTripoImageOperation(config.operation) && !isTripoImageOperation(node.config.operation)) convertTripoImageGenerator(api,item.id,next)
    else patch(next)
  }
  const running=actions.runs.some(r=>r.status==='running'), editable=enabled && !busy
  const studio=isStudioStep(d.id)
  const problem=studio && enabled ? studioSetupProblem(node,d.slots,elements) : undefined
  return <section className="details-body tripo-panel"><span className="eyebrow">TRIPO STEP · {studio?'Studio MCP':'Developer API'}</span><h2>{d.label}</h2>
    {!enabled ? <><p>This step and its inputs are preserved. Turn on Tripo in Tools to edit or run it.</p><button onClick={settings}>Open settings</button></> : <>
    <button className="generation-connection-settings" aria-haspopup="dialog" onClick={connections}>AI connections...</button>
    {!studio && !actions.apiReady && <p role="status">This step requires a developer API key. To use your Studio account, choose an operation under Studio MCP below.</p>}
    {isTripoImageOperation(d.id) && <button className="tripo-help" disabled={!editable || running} onClick={()=>{
      try { convertTripoImageGenerator(api,item.id) } catch (error) { setConversionError(String(error)) }
    }}>Use shared Image Generation node</button>}
    {conversionError && <p role="alert">{conversionError}</p>}
    <fieldset disabled={!editable}>
      <label className="tripo-field">Operation<select value={d.id} onChange={e=>{setRetry(false);change(defaultTripoConfig(e.target.value))}}>
        {[...new Set(TRIPO_OPERATIONS.map(o=>o.group))].map(group=><optgroup key={group} label={group.startsWith('Studio MCP')?group:'Developer API: '+group}>{TRIPO_OPERATIONS.filter(o=>o.group===group).map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>)}
      </select></label>
      {d.models.length>0 && <label className="tripo-field">Model<select aria-label="Model" value={node.config.model??d.models[0]} onChange={e=>change({...node.config,model:e.target.value})}>
        {d.models.map(m=><option key={m} value={m}>{studio?studioModelLabel(m):m}</option>)}</select></label>}
      {d.maxCount>1 && <div className="tripo-field"><span>Output images</span><div role="group" aria-label="Output image count" className="tripo-count">
        {[1,2,3,4].map(n=><button type="button" key={n} aria-pressed={count===n} onClick={()=>change({...node.config,count:n})}>{n}</button>)}</div></div>}
      <TripoInputs api={api} item={item} node={node} descriptor={d} selected={[item]}/>
      {d.fields.length>0 && <details key={d.id} className="tripo-options" open={studio || d.id==='edit-multiview' || undefined}><summary>{d.id==='edit-multiview'?'Per-view instructions':'Step settings'} ({d.fields.length})</summary>
        {d.fields.map(field=><Control key={d.id+field.key} field={field} value={node.config.settings[field.key]} set={v=>{
          const settings={...node.config.settings}; if (v===undefined) delete settings[field.key]; else settings[field.key]=v
          change({...node.config,settings})
        }}/>)}</details>}
      {d.note && <p className="tripo-hint">{d.note}</p>}
    </fieldset>
    <p className="tripo-charge">{studio ? '1 Studio MCP task · uses Studio credits, not API credits.' : <>{count} API task{count===1?'':'s'} · billed separately from Studio. {count>1?'Successful candidates are kept.':''}</>}</p>
    {problem && <p role="status" className="tripo-hint">{problem}</p>}
    <button className="tripo-submit" disabled={!editable || running || !!problem || !studio && !actions.apiReady} onClick={event=>{
      const invalid=event.currentTarget.parentElement?.querySelector<HTMLInputElement>(':scope > fieldset input:invalid')
      if (invalid) { invalid.reportValidity(); return }
      void actions.start(item.id)
    }}>
      {studio?(d.id.endsWith('-to-model')?'Generate mesh with Studio…':'Run '+d.label+'…'):d.maxCount>1?'Generate '+count+' image'+(count===1?'':'s'):runs.length && d.id.endsWith('-to-model')?'New API generation…':'Run '+d.label}
    </button>
    {!studio && d.id.endsWith('-to-model') && <><button className="tripo-help" aria-expanded={retry} onClick={()=>setRetry(!retry)}>How do mesh retries work?</button>
      {retry && <p className="tripo-hint">Where your Studio plan includes three creative retries, use them on the mesh in Studio. Mura cannot read that balance. A new API generation is separately billed and keeps the previous mesh.</p>}</>}
    {studio && <StudioLibrary/>}
    <h3>Run history</h3><TripoHistory runs={runs} actions={actions} busy={busy}/></>}
  </section>
}

import { useState } from 'react'
import type { ExcalidrawElement as Element } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { defaultTripoConfig, describeTripo, reconcileTripoSettings, TRIPO_OPERATIONS, type TripoConfig, type TripoField, type TripoSetting } from '../../shared/tripoCatalog'
import { tripoNode, type TripoNode, type TripoRun } from '../../shared/tripo'
import { isStudioStep } from '../../shared/tripoStudioSteps'
import { fits, setTripoNode, tripoName } from './elements'
import type { TripoActions } from './useTripo'

function Control({field,value,set}:{field:TripoField;value?:TripoSetting;set:(v?:TripoSetting)=>void}) {
  const {label,kind}=field, hint=field.default===undefined ? 'Provider default' : 'Default: '+field.default
  return <label className="tripo-field"><span>{label}{field.required && ' *'}</span>
    {kind==='select' || kind==='boolean' ? <select value={value===undefined?'':String(value)} onChange={e=>set(e.target.value==='' ? undefined : kind==='boolean' ? e.target.value==='true' : e.target.value)}>
      <option value="">{hint}</option>{(kind==='boolean'?['true','false']:field.options || []).map(opt=><option key={opt} value={opt}>{opt==='true'?'On':opt==='false'?'Off':opt}</option>)}</select>
    : kind==='text' ? <textarea rows={2} value={String(value??'')} placeholder={String(field.default??'')} maxLength={field.maxLength} onChange={e=>set(e.target.value||undefined)} />
    : <input type="number" key={String(value)} defaultValue={value===undefined?'':Number(value)} placeholder={hint} min={field.min} max={field.max} step={kind==='integer'?1:'any'}
        onBlur={e=>{const el=e.currentTarget; if (el.value==='') set(undefined); else if (el.reportValidity()) set(el.valueAsNumber)}} />}
    {field.help && <small>{field.help}</small>}
  </label>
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
      <details><summary>Inputs, settings &amp; task IDs</summary><pre>{JSON.stringify({model:r.config.model,settings:r.config.settings,prompt:r.prompt,inputs:r.inputs,attempts:r.attempts},null,2)}</pre></details>
    </details>
  })}</div>
}
export function TripoPanel({item,api,actions,busy,enabled,settings}:{item:Element;api:API;actions:TripoActions;busy:boolean;enabled:boolean;settings:()=>void}) {
  const node=tripoNode(item)!, [retry,setRetry]=useState(false)
  let descriptor
  try { descriptor=describeTripo(node.config) } catch { return <section className="details-body"><h2>Unknown Tripo step</h2><p>This board item is preserved. Its model or settings are not recognized by this Mura version.</p></section> }
  const d=descriptor, runs=actions.runs.filter(r=>r.generatorId===item.id), count=node.config.count??1
  const patch=(next:TripoNode)=>setTripoNode(api,item.id,next)
  const elements=api.getSceneElements().filter(e=>e.id!==item.id)
  function change(config:TripoConfig) {
    config=reconcileTripoSettings(config)
    const slots=describeTripo(config).slots
    patch({...node,config,prompt:slots.some(s=>s.kind==='prompt') ? node.prompt : '',
      inputs:slots.flatMap(slot=>node.inputs.filter(b=>b.role===slot.role && elements.some(e=>e.id===b.elementId && fits(slot,e,config.operation))).slice(0,slot.max))})
  }
  const running=actions.runs.some(r=>r.status==='running'), editable=enabled && !busy
  const studio=isStudioStep(d.id)
  return <section className="details-body tripo-panel"><span className="eyebrow">TRIPO STEP</span><h2>{d.label}</h2>
    {!enabled ? <><p>This step and its inputs are preserved. Turn on Tripo in Tools to edit or run it.</p><button onClick={settings}>Open settings</button></> : <>
    <fieldset disabled={!editable}>
      <label className="tripo-field">Operation<select value={d.id} onChange={e=>{setRetry(false);change(defaultTripoConfig(e.target.value))}}>
        {[...new Set(TRIPO_OPERATIONS.map(o=>o.group))].map(group=><optgroup key={group} label={group}>{TRIPO_OPERATIONS.filter(o=>o.group===group).map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</optgroup>)}
      </select></label>
      {d.models.length>0 && <label className="tripo-field">Model<select value={node.config.model??d.models[0]} onChange={e=>change({...node.config,model:e.target.value})}>{d.models.map(m=><option key={m}>{m}</option>)}</select></label>}
      {d.maxCount>1 && <div className="tripo-field"><span>Output images</span><div role="group" aria-label="Output image count" className="tripo-count">
        {[1,2,3,4].map(n=><button type="button" key={n} aria-pressed={count===n} onClick={()=>change({...node.config,count:n})}>{n}</button>)}</div></div>}
      <h3>Inputs</h3>{d.slots.map(slot=>{
        const bound=node.inputs.filter(b=>b.role===slot.role), choices=elements.filter(e=>fits(slot,e,d.id))
        const replace=(old:string|undefined,id:string)=>patch({...node,inputs:
          old ? node.inputs.flatMap(b=>b.role===slot.role && b.elementId===old ? id ? [{role:slot.role,elementId:id}] : [] : [b])
              : [...node.inputs,{role:slot.role,elementId:id}]})
        return <div key={slot.role} className="tripo-slot"><strong>{slot.label}</strong><small>{slot.min ? 'Required' : 'Optional'}{slot.max>1?' · up to '+slot.max:''}</small>
          {slot.kind==='prompt' && <textarea aria-label="Tripo prompt" value={node.prompt} placeholder="Describe what you want..." rows={3} onChange={e=>patch({...node,prompt:e.target.value})}/>}
          {[...bound.map(b=>b.elementId),...(bound.length<slot.max?['']:[])].map((id,i)=>{
            const chosen=elements.find(e=>e.id===id), options=choices.filter(e=>e.id===id || !bound.some(b=>b.elementId===e.id))
            return <label key={id || 'add'} className="tripo-binding">
              {chosen?.type==='image' && chosen.fileId && <img alt="" crossOrigin="anonymous" src={api.getFiles()[chosen.fileId]?.dataURL}/>}
              <select aria-label={slot.label+' board input '+(i+1)} value={id} onChange={e=>replace(id,e.target.value)}>
                <option value="">{id?'Remove input':slot.kind==='prompt'?'Connect board text…':'Choose board item…'}</option>
                {id && !options.some(e=>e.id===id) && <option value={id}>Missing input</option>}
                {options.map(e=><option value={e.id} key={e.id}>{tripoName(e)} · {e.id.slice(0,5)}</option>)}
              </select></label>
          })}
        </div>
      })}
      {d.fields.length>0 && <details key={d.id} className="tripo-options" open={d.id==='edit-multiview' || undefined}><summary>{d.id==='edit-multiview'?'Per-view instructions':'Step settings'} ({d.fields.length})</summary>
        {d.fields.map(field=><Control key={d.id+field.key} field={field} value={node.config.settings[field.key]} set={v=>{
          const settings={...node.config.settings}; if (v===undefined) delete settings[field.key]; else settings[field.key]=v
          change({...node.config,settings})
        }}/>)}</details>}
      {d.note && <p className="tripo-hint">{d.note}</p>}
    </fieldset>
    <p className="tripo-charge">{studio ? '1 Studio MCP task · uses Studio credits, not API credits.' : <>{count} API task{count===1?'':'s'} · billed separately from Studio. {count>1?'Successful candidates are kept.':''}</>}</p>
    <button className="tripo-submit" disabled={!editable || running} onClick={()=>void actions.start(item.id)}>
      {studio?'Generate mesh with Studio…':d.maxCount>1?'Generate '+count+' image'+(count===1?'':'s'):runs.length && d.id.endsWith('-to-model')?'New API generation…':'Run '+d.label}
    </button>
    {!studio && d.id.endsWith('-to-model') && <><button className="tripo-help" aria-expanded={retry} onClick={()=>setRetry(!retry)}>How do mesh retries work?</button>
      {retry && <p className="tripo-hint">Where your Studio plan includes three creative retries, use them on the mesh in Studio. Mura cannot read that balance. A new API generation is separately billed and keeps the previous mesh.</p>}</>}
    <h3>Run history</h3><TripoHistory runs={runs} actions={actions} busy={busy}/></>}
  </section>
}

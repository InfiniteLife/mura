import { studioLabel, type StudioSchema } from '../../shared/tripoStudioSchema'
import type { TripoField, TripoSetting } from '../../shared/tripoCatalog'

function initial(s:StudioSchema):unknown {
  if(s.type==='array')return Array.from({length:s.minItems??0},()=>initial(s.items!))
  if(s.type==='object')return Object.fromEntries((s.required??[]).map(k=>[k,initial(s.properties![k])]))
  return s.type==='string'?'':s.type==='boolean'?false:s.minimum??0
}
function Structure({label,s,value,set}:{label:string;s:StudioSchema;value:unknown;set:(v:unknown)=>void}) {
  if(s.type==='array') {
    const list=Array.isArray(value)?value:[]
    return <fieldset className="studio-structure"><legend>{label}</legend>{list.map((v,i)=><div key={i}>
      <Structure label={label+' '+(i+1)} s={s.items!} value={v} set={x=>set(list.map((a,j)=>i===j?x:a))}/>
      {list.length>(s.minItems??0) && <button type="button" onClick={()=>set(list.filter((_,j)=>i!==j))}>Remove {i+1}</button>}
    </div>)}{list.length<(s.maxItems??128) && <button type="button" onClick={()=>set([...list,initial(s.items!)])}>Add to {label.toLowerCase()}</button>}</fieldset>
  }
  if(s.type==='object') {
    const obj=(value??{}) as Record<string,unknown>
    return <fieldset className="studio-structure"><legend>{label}</legend>{Object.entries(s.properties??{}).map(([k,child])=><div key={k}>
      {Object.hasOwn(obj,k)||s.required?.includes(k)?<>
        <Structure label={studioLabel(k)} s={child} value={obj[k]} set={v=>set({...obj,[k]:v})}/>
        {!s.required?.includes(k)&&<button type="button" onClick={()=>{const n={...obj};delete n[k];set(n)}}>Remove {studioLabel(k)}</button>}
      </>:<button type="button" onClick={()=>set({...obj,[k]:initial(child)})}>Add {studioLabel(k)}</button>}
    </div>)}</fieldset>
  }
  return <label className="tripo-field">{label}{s.type==='string'?<textarea value={String(value??'')} rows={2} onChange={e=>set(e.target.value)}/>:
    <input type="number" key={String(value)} step="any" min={s.minimum} max={s.maximum} defaultValue={typeof value==='number'?value:''}
      onBlur={e=>set(e.target.value===''?null:e.target.valueAsNumber)}/>}</label>
}
export function Control({field,value,set}:{field:TripoField;value?:TripoSetting;set:(v?:TripoSetting)=>void}) {
  const {label,kind}=field, hint=field.default===undefined ? (field.required?'Choose a value':'Provider default') : 'Default: '+field.default
  if(field.structured) {
    let draft
    try { draft=value===undefined?undefined:JSON.parse(String(value)) } catch { /* An invalid setting can be replaced explicitly. */ }
    if(draft===undefined)return <div><button type="button" onClick={()=>set(JSON.stringify(initial(field.structured!)))}>Set {label.toLowerCase()}{field.required?' *':''}</button>{field.help && <small>{field.help}</small>}</div>
    return <div><Structure s={field.structured} label={label} value={draft} set={v=>set(JSON.stringify(v))}/><button type="button" onClick={()=>set(undefined)}>Clear {label.toLowerCase()}</button>{field.help && <small>{field.help}</small>}</div>
  }
  return <label className="tripo-field"><span>{label}{field.required && ' *'}</span>
    {kind==='select' || kind==='boolean' ? <select aria-label={label} value={value===undefined?'':String(value)} onChange={e=>set(e.target.value==='' ? undefined : kind==='boolean' ? e.target.value==='true' : e.target.value)}>
      <option value="">{hint}</option>{(kind==='boolean'?['true','false']:field.options || []).map(opt=><option key={opt} value={opt}>{opt==='true'?'On':opt==='false'?'Off':opt}</option>)}</select>
    : kind==='text' ? <textarea aria-label={label} rows={2} value={String(value??'')} placeholder={String(field.default??'')} maxLength={field.unicodeLength?undefined:field.maxLength}
        onChange={e=>{if(!field.unicodeLength || Array.from(e.target.value).length<=(field.maxLength??10000))set(e.target.value||undefined)}} />
    : <input aria-label={label} type="number" key={String(value)} defaultValue={value===undefined?'':Number(value)} placeholder={hint} min={field.min} max={field.max} step={kind==='integer'?1:'any'}
        onBlur={e=>{const el=e.currentTarget; if (el.value==='') set(undefined); else if (el.reportValidity()) set(el.valueAsNumber)}} />}
    {field.help && <small>{field.help}</small>}
  </label>
}

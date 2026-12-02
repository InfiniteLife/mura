import { useState } from 'react'
import { studioField, studioLabel, studioSchema, studioWireValue, type StudioTool } from '../../shared/tripoStudioSchema'
import { studioQueryTools } from '../../shared/tripoStudioSteps'
import type { TripoSetting } from '../../shared/tripoCatalog'
import { Control } from './StudioFields'
import { object } from '../../shared/generation'

export function StudioLibrary() {
  const [tool,setTool]=useState<StudioTool>('tripo_list_model_assets'),[values,setValues]=useState<Record<string,TripoSetting>>({})
  const [result,setResult]=useState<unknown>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const schema=studioSchema(tool), props=schema.properties??{}
  async function run(action:'lookup'|'save'|'image'|'model',params=values) {
    setBusy(true);setError('');setResult(undefined)
    try {
      if(action==='image'||action==='model') {
        const key=await window.desktop.tripo.studioUploadFile(action)
        if(key)setResult({uploaded_object_key:key})
      } else setResult(await window.desktop.tripo.studioLookup(tool,Object.fromEntries(Object.entries(params).map(([k,v])=>[k,studioWireValue(props[k],v)])),action==='save'))
    }catch(e){setError(String(e))}finally{setBusy(false)}
  }
  const next=result && typeof result==='object' && 'next_page_token' in result?result.next_page_token:undefined
  return <details className="tripo-options studio-library"><summary>Studio assets &amp; tasks</summary>
    <fieldset disabled={busy}><p>Look up Studio IDs, check progress, or save an original. Nothing runs until you choose an action.</p>
      <label className="tripo-field">Account action<select aria-label="Studio account action" value={tool} onChange={e=>{setTool(e.target.value as StudioTool);setValues({});setResult(undefined);setError('')}}>
        {studioQueryTools.map(k=><option key={k} value={k}>{studioLabel(k)}</option>)}</select></label>
      {Object.entries(props).map(([k,s])=><Control key={tool+k} field={studioField(k,s,schema.required?.includes(k)??false)} value={values[k]}
        set={v=>{const n={...values};if(v===undefined)delete n[k];else n[k]=v;setValues(n);setResult(undefined)}}/>)}
      <button type="button" onClick={()=>void run('lookup')}>{tool==='tripo_cancel_model_task'?'Review cloud cancellation…':'Look up in Studio'}</button>
      {typeof next==='string'&&next && <button type="button" onClick={()=>{const n={...values,page_token:next};setValues(n);void run('lookup',n)}}>Next page</button>}
      {['tripo_get_model_asset','tripo_get_image_asset','tripo_get_model_export','tripo_get_motion_asset'].includes(tool) && <button type="button" onClick={()=>void run('save')}>Save original file…</button>}
      {tool==='tripo_get_model_task' && object(result) && object(result.task?.retarget_result) &&
        <button type="button" onClick={()=>void run('save')}>Save animation clip…</button>}
      {tool==='tripo_get_model_asset' && object(result) && !!result.animations?.length &&
        <p>To save a standalone animation, look up its task ID with Get model task, then choose Save animation clip.</p>}
      <div><button type="button" onClick={()=>void run('image')}>Upload image…</button> <button type="button" onClick={()=>void run('model')}>Upload model…</button></div>
    </fieldset>
    {busy&&<small role="status">Working…</small>}{error&&<p role="alert">{error}</p>}
    {result!==undefined && <pre tabIndex={0} aria-label="Studio results">{JSON.stringify(result,null,2)}</pre>}
  </details>
}

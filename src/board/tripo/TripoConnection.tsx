import { useEffect, useState } from 'react'
import type { StudioStatus } from '../../shared/tripo'
import { StudioLibrary } from './StudioLibrary'

function StudioAccount() {
  const [status,setStatus]=useState<StudioStatus>(), [pending,setPending]=useState('check'), [error,setError]=useState('')
  useEffect(()=>{ void act('check') },[])
  async function act(action:'check'|'connect'|'disconnect') {
    setPending(action);setError('')
    try {
      const api=window.desktop.tripo
      if (action==='disconnect') { await api.studioDisconnect(); setStatus({signedIn:false,textToMesh:false,imageToMesh:false}) }
      else setStatus(await (action==='check' ? api.studioStatus() : api.studioConnect()))
    } catch(e) { setError(String(e)); setStatus(undefined) } finally { setPending('') }
  }
  return <section className="connection-group" aria-label="Tripo Studio MCP"><h3>Tripo Studio MCP</h3>
    <p>Studio MCP can generate turnaround views, upscale or split an image. It cannot edit images with a prompt. Modeling, animation and export also use Studio steps.</p>
    <p role="status">{pending==='connect' ? 'Complete sign-in in your browser.' : pending ? 'Checking connection...' : !status ? 'Could not verify your Studio sign-in. Retry the connection check.' :
      !status.signedIn ? 'Not connected.' : status.textToMesh && status.imageToMesh ? 'Connected. Both modeling tools are available.' : 'Signed in, but one or more modeling tools are unavailable.'}</p>
    {status?.signedIn && <small>{status.availableTools} Studio tools available to this connection.</small>}
    <div className="connection-actions">
    {status?.signedIn===false && <button type="button" disabled={!!pending} onClick={()=>void act('connect')}>Connect Studio account</button>}
    {status?.signedIn && !status.fullAccess && <button type="button" disabled={!!pending} onClick={()=>void act('connect')}>Authorize editing and task cancellation</button>}
    <button type="button" disabled={!!pending} onClick={()=>void act('check')}>Check Studio connection</button>
    {status?.signedIn && <button type="button" disabled={!!pending} onClick={()=>void act('disconnect')}>Disconnect Studio account</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    <StudioLibrary/>
  </section>
}

export function TripoConnection({ draftChanged }: { draftChanged: (dirty: boolean) => void }) {
  const [source,setSource]=useState(''),[key,setKey]=useState(''),[pending,setPending]=useState(false),[error,setError]=useState('')
  function editKey(value: string) { setKey(value); draftChanged(!!value) }
  useEffect(()=>{
    let alive=true
    void window.desktop.tripo.credentials().then(s=>{if(alive)setSource(s.source)}).catch(e=>{if(alive)setError(String(e))})
    return ()=>{alive=false}
  },[])
  async function change(clear:boolean) {
    setPending(true);setError('')
    try { if(clear) await window.desktop.tripo.clearKey(); else await window.desktop.tripo.saveKey(key)
      editKey('');setSource((await window.desktop.tripo.credentials()).source)
    } catch(e){setError(String(e))} finally {setPending(false)}
  }
  return <><StudioAccount/><section className="connection-group" aria-label="Tripo developer API"><h3>Tripo developer API</h3>
    <p>Image generation, prompt edits and Developer API steps require a key. API credits are billed separately from Studio.</p>
    {source && <p role="status">{source==='environment' ? 'Using TRIPO_API_KEY from this computer.' : source==='stored' ? 'A key is saved in OS-protected storage.' : 'No API key saved.'}</p>}
    {source!=='environment' && (source || error) && <form onSubmit={event=>{event.preventDefault();if(!pending && key.trim())void change(false)}}>
      <div className="connection-actions">
        <input aria-label="Tripo API key" type="password" autoComplete="off" spellCheck="false" disabled={pending} value={key}
          placeholder={source==='stored'?'Enter replacement key':'Enter Tripo API key'} onChange={e=>editKey(e.target.value)}/>
        <button type="submit" disabled={pending || !key.trim()}>Save key</button>
        {key ? <button type="button" disabled={pending} onClick={()=>editKey('')}>Discard edit</button>
          : source==='stored' && <button type="button" disabled={pending} onClick={()=>void change(true)}>Clear saved key</button>}
      </div>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section></>
}

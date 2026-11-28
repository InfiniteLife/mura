import { useEffect, useState } from 'react'
import type { StudioStatus } from '../../shared/tripo'
import { StudioLibrary } from './StudioLibrary'

function StudioAccount() {
  const [status,setStatus]=useState<StudioStatus>(), [pending,setPending]=useState(''), [error,setError]=useState('')
  async function act(action:'check'|'connect'|'disconnect') {
    setPending(action);setError('')
    try {
      const api=window.desktop.tripo
      if (action==='disconnect') { await api.studioDisconnect(); setStatus({signedIn:false,textToMesh:false,imageToMesh:false}) }
      else setStatus(await (action==='check' ? api.studioStatus() : api.studioConnect()))
    } catch(e) { setError(String(e)); setStatus(undefined) } finally { setPending('') }
  }
  return <div className="tripo-connection"><strong>Tripo Studio MCP</strong>
    <small>Use a personal Studio account for reference images, models, materials, animation and export. Text-to-image uses the separate developer API below.</small>
    <small role="status">{pending==='connect' ? 'Complete sign-in in your browser.' : pending ? 'Checking connection...' : !status ? 'Connection not checked.' :
      !status.signedIn ? 'Not connected.' : status.textToMesh && status.imageToMesh ? 'Connected. Both modeling tools are available.' : 'Signed in, but one or more modeling tools are unavailable.'}</small>
    {!status?.signedIn && <button type="button" disabled={!!pending} onClick={()=>void act('connect')}>Connect Studio account</button>}
    {status?.signedIn && !status.fullAccess && <button type="button" disabled={!!pending} onClick={()=>void act('connect')}>Authorize editing and task cancellation</button>}
    {status?.signedIn && <small>{status.availableTools} Studio tools available to this connection.</small>}
    <button type="button" disabled={!!pending} onClick={()=>void act('check')}>Check Studio connection</button>
    {status?.signedIn && <button type="button" disabled={!!pending} onClick={()=>void act('disconnect')}>Disconnect Studio account</button>}
    {error && <p role="alert">{error}</p>}
    <StudioLibrary/>
  </div>
}

export function TripoConnection() {
  const [source,setSource]=useState(''),[key,setKey]=useState(''),[pending,setPending]=useState(false),[error,setError]=useState('')
  useEffect(()=>{
    let alive=true
    void window.desktop.tripo.credentials().then(s=>{if(alive)setSource(s.source)}).catch(e=>{if(alive)setError(String(e))})
    return ()=>{alive=false}
  },[])
  async function change(clear:boolean) {
    setPending(true);setError('')
    try { if(clear) await window.desktop.tripo.clearKey(); else await window.desktop.tripo.saveKey(key)
      setKey('');setSource((await window.desktop.tripo.credentials()).source)
    } catch(e){setError(String(e))} finally {setPending(false)}
  }
  return <><StudioAccount/><div className="tripo-connection"><strong>Tripo API connection</strong><small>{source==='environment' ? 'Using TRIPO_API_KEY from this computer.' : source==='stored' ? 'A key is saved in OS-protected storage.' : 'Use a developer API key for the other steps. API credits are separate from Studio credits.'}</small>
    {source!=='environment' && <><input aria-label="Tripo API key" type="password" autoComplete="off" spellCheck="false" value={key} placeholder={source==='stored'?'Enter replacement key':'API key'} onChange={e=>setKey(e.target.value)}/>
      <button type="button" disabled={pending || !key.trim()} onClick={()=>void change(false)}>Save key</button>
      {source==='stored' && <button type="button" disabled={pending} onClick={()=>void change(true)}>Clear saved key</button>}</>}
    {error && <p role="alert">{error}</p>}
  </div></>
}

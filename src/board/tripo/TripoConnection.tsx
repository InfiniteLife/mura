import { useEffect, useState } from 'react'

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
  return <div className="tripo-connection"><strong>Tripo API connection</strong><small>{source==='environment' ? 'Using TRIPO_API_KEY from this computer.' : source==='stored' ? 'A key is saved in OS-protected storage.' : 'Use your own API key. Nothing is sent until you run a step.'}</small>
    {source!=='environment' && <><input aria-label="Tripo API key" type="password" autoComplete="off" spellCheck="false" value={key} placeholder={source==='stored'?'Enter replacement key':'API key'} onChange={e=>setKey(e.target.value)}/>
      <button type="button" disabled={pending || !key.trim()} onClick={()=>void change(false)}>Save key</button>
      {source==='stored' && <button type="button" disabled={pending} onClick={()=>void change(true)}>Clear saved key</button>}</>}
    {error && <p role="alert">{error}</p>}
  </div>
}

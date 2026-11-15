import { useEffect, useRef, useState } from 'react'
import { defaultGenerationSettings } from '../shared/generation'

export function GenerationSettingsDialog({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), [value, setValue] = useState(defaultGenerationSettings)
  const [pending, setPending] = useState(true), [error, setError] = useState('')
  const [status, setStatus] = useState('')
  useEffect(() => {
    dialog.current?.showModal(); let alive = true
    void window.desktop.getGenerationSettings().then(result => { if (alive) { setValue(result.settings); setError(result.warning || '') } })
      .catch(error => { if (alive) setError(String(error)) }).finally(() => { if (alive) setPending(false) })
    return () => { alive = false }
  }, [])
  return <dialog ref={dialog} className="entry-dialog cache-settings-dialog" aria-label="AI connections" onCancel={event => { if (pending) event.preventDefault(); else close() }}>
    <form onSubmit={async event => {
      event.preventDefault(); setPending(true); setError('')
      try { await window.desktop.setGenerationSettings(value); close() } catch (error) { setError(String(error)) } finally { setPending(false) }
    }}><span className="eyebrow">THIS COMPUTER</span><h2>AI connections</h2>
      <p>Generation runs separately from the board. Nothing is sent until you press Generate.</p>
      {error && <p role="alert" className="entry-error">{error}</p>}
      <label>Local ComfyUI address<input required type="url" disabled={pending} value={value.comfyUrl} onChange={event => setValue({ ...value, comfyUrl: event.target.value })} /></label>
      <button type="button" className="details-copy" disabled={pending} onClick={async () => {
        setPending(true); setError(''); setStatus('Starting the prepared local server...')
        try { const result = await window.desktop.startLocalComfy(); setValue({ ...value, comfyUrl: result.url }); setStatus(result.message + ' Press Apply to use it.') }
        catch (error) { setStatus(''); setError(String(error)) } finally { setPending(false) }
      }}>Start prepared local ComfyUI</button>
      {status && <p role="status">{status}</p>}
      <p>Start your local ComfyUI server first. API-format workflows and their required models must already be installed. Remote servers and paid partner nodes are not enabled.</p>
      <label>Codex executable (optional)<input readOnly disabled={pending} placeholder="Automatically find installed Codex" value={value.codexPath} /></label>
      <div className="dialog-actions"><button type="button" disabled={pending} onClick={async () => {
        setPending(true); setError('')
        try { const path = await window.desktop.chooseCodexExecutable(); if (path) setValue({ ...value, codexPath: path }) }
        catch (error) { setError(String(error)) } finally { setPending(false) }
      }}>Choose Codex executable...</button><button type="button" disabled={pending} onClick={() => setValue({ ...value, codexPath: '' })}>Use automatic location</button></div>
      <p>Uses a separate Codex session with your existing ChatGPT login and Codex usage limits, not this chat. No separate paid API is used. Sign in through Codex before generating.</p>
      <div className="dialog-actions"><button type="button" disabled={pending} onClick={close}>Cancel</button><button className="primary" disabled={pending}>Apply</button></div>
    </form>
  </dialog>
}

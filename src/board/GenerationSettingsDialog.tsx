import { useEffect, useRef, useState } from 'react'
import { defaultGenerationSettings, type ComfyInstallation, type GenerationProvider, type GenerationSettings } from '../shared/generation'
import { useComfyStatus } from './useComfyStatus'
import { ComfySetup } from './ComfySetup'
import { TripoConnection } from './tripo/TripoConnection'
import { isMac } from './platform'
import './connections.css'

const providers = [
  { id: 'comfyui', name: 'ComfyUI', detail: 'Local server' },
  { id: 'codex', name: 'Codex', detail: 'ChatGPT login' },
  { id: 'tripo', name: 'Tripo', detail: 'API key & Studio' },
] as const

export function GenerationSettingsDialog({ initialProvider, generationEnabled, tripoEnabled, settings, close }: {
  initialProvider: GenerationProvider; generationEnabled: boolean; tripoEnabled: boolean
  settings: () => void; close: (provider: GenerationProvider) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null), [value, setValue] = useState(defaultGenerationSettings)
  const [provider, setProvider] = useState(initialProvider)
  const [keyDraft, setKeyDraft] = useState(false)
  // Mount on first visit, then retain drafts, connection checks and scroll positions across tabs.
  const [visited, setVisited] = useState(() => new Set([initialProvider]))
  const loadGeneration = generationEnabled && (visited.has('comfyui') || visited.has('codex'))
  function select(id: GenerationProvider) {
    setProvider(id)
    if (!visited.has(id)) setVisited(previous => new Set(previous).add(id))
    dialog.current?.querySelector<HTMLButtonElement>('#connection-tab-' + id)?.focus()
  }
  function finish() {
    if (!dialog.current?.open) return
    dialog.current.close()
    close(provider)
  }
  const lastSaved = useRef(defaultGenerationSettings)
  const [pending, setPending] = useState(true), [error, setError] = useState('')
  const [installations, setInstallations] = useState<ComfyInstallation[]>([])
  const status = useComfyStatus(loadGeneration), alive = useRef(true)
  useEffect(() => {
    dialog.current?.showModal(); alive.current = true
    dialog.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus()
    return () => { alive.current = false }
  }, [])
  useEffect(() => {
    if (!loadGeneration) return
    void Promise.all([window.desktop.getGenerationSettings(), window.desktop.listComfyInstallations()])
      .then(([result, entries]) => { if (alive.current) { lastSaved.current = result.settings; setValue(result.settings); setError(result.warning || ''); setInstallations(entries) } })
      .catch(error => { if (alive.current) setError(String(error)) }).finally(() => { if (alive.current) setPending(false) })
  }, [loadGeneration])
  async function save(next: Partial<GenerationSettings>) {
    // Done, Start and Open can all be pressed without editing any settings.
    const edits = Object.entries(next).filter(([key, value]) => value !== lastSaved.current[key as keyof GenerationSettings])
    if (!edits.length) return
    const current = await window.desktop.getGenerationSettings()
    const saved = await window.desktop.setGenerationSettings({ ...current.settings, ...Object.fromEntries(edits) })
    const draftUrl = next.comfyUrl === undefined && value.comfyUrl !== lastSaved.current.comfyUrl
    lastSaved.current = saved
    if (alive.current) setValue(draftUrl ? { ...saved, comfyUrl: value.comfyUrl } : saved)
    return saved
  }
  async function perform(action: () => Promise<unknown>) {
    setPending(true); setError('')
    try { await action() } catch (error) { if (alive.current) setError(String(error)) }
    finally { if (alive.current) setPending(false) }
  }
  const selected = installations.find(entry => entry.id === value.comfyInstallationId)
  const starting = status?.state === 'starting', disabled = pending || starting
  const saving = loadGeneration && pending && !starting
  function done(openTools = false) {
    if (saving) return
    if (keyDraft) { select('tripo'); return }
    void perform(async () => {
      if (loadGeneration && !pending) {
        try { await save(value) }
        catch (reason) {
          select('comfyui')
          const address = dialog.current?.querySelector<HTMLDetailsElement>('.connection-address')
          if (address) address.open = true
          throw reason
        }
      }
      if (!alive.current) return
      finish()
      if (openTools) settings()
    })
  }
  const enabled = (id: GenerationProvider) => id === 'tripo' ? tripoEnabled : generationEnabled
  const comfy = <>
      <label>ComfyUI installation<select aria-label="ComfyUI installation" disabled={disabled} value={value.comfyInstallationId || ''} onChange={event => {
        const id = event.target.value, entry = installations.find(item => item.id === id)
        void perform(async () => { await save({ ...value, comfyInstallationId: id, comfyUrl: entry?.suggestedUrl || value.comfyUrl, comfyAutoStart: id ? value.comfyAutoStart : false }) })
      }}><option value="">Running server (manual address)</option>
        {value.comfyInstallationId && !selected && <option value={value.comfyInstallationId}>Selected installation unavailable</option>}
        {installations.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>
      <div className="connection-actions"><button type="button" disabled={disabled} onClick={() => void perform(async () => {
        const entry = await window.desktop.chooseComfyInstallation()
        if (!entry || !alive.current) return
        setInstallations(await window.desktop.listComfyInstallations())
        await save({ ...value, comfyInstallationId: entry.id, comfyUrl: entry.id === value.comfyInstallationId ? value.comfyUrl : entry.suggestedUrl })
      })}>Choose another installation...</button>
      {!isMac && <ComfySetup disabled={disabled} useInstallation={entry => perform(async () => {
        setInstallations(await window.desktop.listComfyInstallations())
        await save({ ...value, comfyInstallationId: entry.id, comfyUrl: entry.suggestedUrl, comfyAutoStart: false })
      })} />}</div>
      {selected && <p className="comfy-path">Models stay in <span>{selected.modelDirectory}</span></p>}
      {!pending && !installations.length && <p>{isMac ? 'Connect to a running server or choose a ComfyUI folder. Mura can only install ComfyUI for you on Windows.'
        : 'Connect to a running server, choose a ComfyUI folder or install one here.'}</p>}
      <details className="connection-address" open={!value.comfyInstallationId}><summary>Connection address</summary>
        <label>Local ComfyUI address<input required type="url" disabled={disabled} value={value.comfyUrl} onChange={event => setValue({ ...value, comfyUrl: event.target.value })}
          onKeyDown={event => { if (event.key === 'Enter') done() }} /></label>
      </details>
      <div className="comfy-actions"><button type="button" className="primary" disabled={disabled} onClick={() => void perform(async () => {
        await save(value); await window.desktop.startLocalComfy()
      })}>{starting ? 'Starting ComfyUI...' : 'Start ComfyUI'}</button>
        <button type="button" disabled={pending || keyDraft || status?.state !== 'ready'} onClick={() => void perform(async () => { await save(value); await window.desktop.openComfyUI(); finish() })}>Open ComfyUI</button></div>
      {starting && <progress aria-label="ComfyUI startup progress" />}
      {status && <p role="status" className={status.state === 'failed' ? 'entry-error' : ''}>{status.message}</p>}
      <label className="comfy-autostart"><input type="checkbox" disabled={disabled || !selected} checked={!!value.comfyAutoStart} onChange={event => {
        const next = { ...value, comfyAutoStart: event.target.checked }
        setValue(next)
        void perform(async () => {
          try { await save(next) }
          catch (error) { if (alive.current) setValue(value); throw error }
        })
      }} />Start automatically when Mura opens</label>
      <p>Generate can also start the selected installation. Startup continues after you close this window.</p>
  </>
  const codex = <>
        <h3>Codex connection</h3>
        <p>Uses your existing ChatGPT login in a separate Codex session. No separate paid API is used.</p>
        <label>Codex executable (optional)<input readOnly disabled={pending} placeholder="Automatically find installed Codex" value={value.codexPath} /></label>
        <div className="connection-actions"><button type="button" disabled={pending} onClick={() => void perform(async () => {
          const path = await window.desktop.chooseCodexExecutable(); if (path) await save({ codexPath: path })
        })}>Choose Codex executable...</button><button type="button" disabled={pending || !value.codexPath} onClick={() => void perform(() => save({ codexPath: '' }))}>Use automatic location</button></div>
  </>
  return <dialog ref={dialog} className="entry-dialog cache-settings-dialog comfy-settings ai-connections" aria-label="AI connections"
    onCancel={event => { event.preventDefault(); finish() }}>
    <div className="connection-heading"><h2>AI connections</h2><span>All boards on this computer</span></div>
    <div className="connection-tabs" role="tablist" aria-label="AI providers">
      {providers.map(({ id, name, detail }, index) => <button type="button" key={id} role="tab" id={'connection-tab-' + id}
        aria-label={name} aria-description={enabled(id) ? detail : 'Tool off'} aria-controls={'connection-' + id}
        aria-selected={id === provider} tabIndex={id === provider ? 0 : -1} onClick={() => select(id)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? providers.length - 1
            : (index + (event.key === 'ArrowLeft' ? -1 : 1) + providers.length) % providers.length
          select(providers[next].id)
        }}>{name}<small>{enabled(id) ? detail : 'Tool off'}</small></button>)}
    </div>
    {error && <p role="alert" className="entry-error">{error}</p>}
    {providers.map(({ id, name }) => <section key={id} role="tabpanel" className="connection-panel" id={'connection-' + id}
      aria-labelledby={'connection-tab-' + id} hidden={provider !== id} tabIndex={0}>
      {visited.has(id) && (!enabled(id) ? <>
        <h3>{name} is off</h3><p>Enable {id === 'tripo' ? 'Tripo' : 'Image generation'} in Settings &gt; Tools to use this connection. Existing board items and settings are preserved.</p>
        <button disabled={saving} onClick={() => done(true)}>Open settings</button>
      </> : id === 'tripo' ? <TripoConnection draftChanged={setKeyDraft} /> : id === 'codex' ? codex : comfy)}
    </section>)}
    <div className="connection-footer">
      {keyDraft ? <span role="status">Save or discard the Tripo key before closing.</span>
        : value.comfyUrl !== lastSaved.current.comfyUrl && <span>Done saves the ComfyUI address.</span>}
      <button className="primary" disabled={saving || keyDraft && provider === 'tripo'} onClick={() => done()}>
        {keyDraft && provider !== 'tripo' ? 'Review key' : 'Done'}
      </button>
    </div>
  </dialog>
}

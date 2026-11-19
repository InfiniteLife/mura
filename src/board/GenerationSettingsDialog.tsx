import { useEffect, useRef, useState } from 'react'
import { defaultGenerationSettings, type ComfyInstallation, type GenerationSettings } from '../shared/generation'
import { useComfyStatus } from './useComfyStatus'
import { ComfySetup } from './ComfySetup'

export function GenerationSettingsDialog({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), [value, setValue] = useState(defaultGenerationSettings)
  const lastSaved = useRef(defaultGenerationSettings)
  const [pending, setPending] = useState(true), [error, setError] = useState('')
  const [installations, setInstallations] = useState<ComfyInstallation[]>([])
  const status = useComfyStatus(), alive = useRef(true)
  useEffect(() => {
    dialog.current?.showModal(); alive.current = true
    void Promise.all([window.desktop.getGenerationSettings(), window.desktop.listComfyInstallations()])
      .then(([result, entries]) => { if (alive.current) { lastSaved.current = result.settings; setValue(result.settings); setError(result.warning || ''); setInstallations(entries) } })
      .catch(error => { if (alive.current) setError(String(error)) }).finally(() => { if (alive.current) setPending(false) })
    return () => { alive.current = false }
  }, [])
  async function save(next: GenerationSettings) {
    // Done, Start and Open can all be pressed without editing any settings.
    const edits = Object.entries(next).filter(([key, value]) => value !== lastSaved.current[key as keyof GenerationSettings])
    if (!edits.length) return
    const current = await window.desktop.getGenerationSettings()
    const saved = await window.desktop.setGenerationSettings({ ...current.settings, ...Object.fromEntries(edits) })
    lastSaved.current = saved
    if (alive.current) setValue(saved)
    return saved
  }
  async function perform(action: () => Promise<unknown>) {
    setPending(true); setError('')
    try { await action() } catch (error) { if (alive.current) setError(String(error)) }
    finally { if (alive.current) setPending(false) }
  }
  const selected = installations.find(entry => entry.id === value.comfyInstallationId)
  const starting = status?.state === 'starting', disabled = pending || starting
  return <dialog ref={dialog} className="entry-dialog cache-settings-dialog comfy-settings" aria-label="AI connections" onCancel={close}>
    <form onSubmit={async event => {
      event.preventDefault()
      if (pending) { close(); return }
      await perform(async () => { await save(value); close() })
    }}><span className="eyebrow">THIS COMPUTER</span><h2>AI connections</h2>
      <p>Choose once. Your boards use the same connection and existing models.</p>
      {error && <p role="alert" className="entry-error">{error}</p>}
      <label>ComfyUI installation<select aria-label="ComfyUI installation" disabled={disabled} value={value.comfyInstallationId || ''} onChange={event => {
        const id = event.target.value, entry = installations.find(item => item.id === id)
        void perform(async () => { await save({ ...value, comfyInstallationId: id, comfyUrl: entry?.suggestedUrl || value.comfyUrl, comfyAutoStart: id ? value.comfyAutoStart : false }) })
      }}><option value="">Running server (manual address)</option>
        {value.comfyInstallationId && !selected && <option value={value.comfyInstallationId}>Selected installation unavailable</option>}
        {installations.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>
      <button type="button" disabled={disabled} onClick={() => void perform(async () => {
        const entry = await window.desktop.chooseComfyInstallation()
        if (!entry || !alive.current) return
        setInstallations(await window.desktop.listComfyInstallations())
        await save({ ...value, comfyInstallationId: entry.id, comfyUrl: entry.id === value.comfyInstallationId ? value.comfyUrl : entry.suggestedUrl })
      })}>Choose another installation...</button>
      {selected && <p className="comfy-path">Models stay in <span>{selected.modelDirectory}</span></p>}
      {!installations.length && <p>No supported installation found. Choose an existing ComfyUI folder or install one below.</p>}
      <ComfySetup disabled={disabled} useInstallation={entry => perform(async () => {
        setInstallations(await window.desktop.listComfyInstallations())
        await save({ ...value, comfyInstallationId: entry.id, comfyUrl: entry.suggestedUrl, comfyAutoStart: false })
      })} />
      <div className="comfy-actions"><button type="button" className="primary" disabled={disabled} onClick={() => void perform(async () => {
        await save(value); await window.desktop.startLocalComfy()
      })}>{starting ? 'Starting ComfyUI...' : 'Start ComfyUI'}</button>
        <button type="button" disabled={pending || status?.state !== 'ready'} onClick={() => void perform(async () => { await save(value); await window.desktop.openComfyUI(); close() })}>Open ComfyUI</button></div>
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
      <p>Off by default. Otherwise use Start ComfyUI, or Generate to start your selected installation. You can close this window while startup continues.</p>
      <details open={!value.comfyInstallationId}><summary>Connection address</summary>
        <label>Local ComfyUI address<input required type="url" disabled={disabled} value={value.comfyUrl} onChange={event => setValue({ ...value, comfyUrl: event.target.value })} /></label>
      </details>
      <details><summary>Codex connection</summary>
        <label>Codex executable (optional)<input readOnly disabled={pending} placeholder="Automatically find installed Codex" value={value.codexPath} /></label>
        <div className="dialog-actions"><button type="button" disabled={pending} onClick={() => void perform(async () => {
          const path = await window.desktop.chooseCodexExecutable(); if (path) await save({ ...value, codexPath: path })
        })}>Choose Codex executable...</button><button type="button" disabled={pending} onClick={() => void perform(() => save({ ...value, codexPath: '' }))}>Use automatic location</button></div>
        <p>Uses your existing ChatGPT login in a separate Codex session. No separate paid API is used.</p>
      </details>
      <div className="dialog-actions"><button className="primary">Done</button></div>
    </form>
  </dialog>
}

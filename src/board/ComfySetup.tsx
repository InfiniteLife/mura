import { useEffect, useRef, useState } from 'react'
import type { ComfyInstallation } from '../shared/generation'
import type { ComfySetupState } from '../shared/comfySetup'
import { setupBusy, useComfySetup } from './useComfySetup'

const size = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GiB`
export function ComfySetup({ disabled, useInstallation }: { disabled: boolean; useInstallation: (installation: ComfyInstallation) => Promise<void> }) {
  const { state, update } = useComfySetup(), [expanded, setExpanded] = useState(false)
  const [pending, setPending] = useState(false), [error, setError] = useState(''), alive = useRef(true)
  const busy = setupBusy(state), plan = state?.plan
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { if (state && state.phase !== 'idle') setExpanded(true) }, [state?.phase])
  async function perform(action: () => Promise<ComfySetupState | null>) {
    setPending(true); setError('')
    try { update(await action()) } catch (error) { if (alive.current) setError(String(error)) }
    finally { if (alive.current) setPending(false) }
  }
  return <section className="comfy-installer">
    {!expanded && <button type="button" disabled={disabled} onClick={() => setExpanded(true)}>Install ComfyUI...</button>}
    {expanded && <div className="setup-review"><h3>Image starter setup</h3>
      <p>Installs a separate ComfyUI with Z-Image Turbo for creating images and image variations. Existing installations above need no reinstall.</p>
      <button type="button" disabled={disabled || pending || busy} onClick={() => void perform(() => window.desktop.chooseComfySetup())}>Choose installation location...</button>
      {plan && <>
        <p className="comfy-path">New installation<span>{plan.destination}</span></p>
        <p>{plan.hardware}</p>
        <ul className="setup-files">{plan.items.map((item, index) => <li key={index}>
          <span>{item.name}</span><strong>{item.action === 'reuse' ? 'Reuse in place' : item.action === 'cached' ? 'Already downloaded' : 'Download'}</strong>
          <small title={`${item.bytes.toLocaleString()} bytes`}>{size(item.bytes)}{item.location && ` / ${item.location}`}</small>
        </li>)}</ul>
        <p><strong>{size(plan.downloadBytes)} to download.</strong> Allow {size(plan.requiredBytes)} free for downloads, extraction and temporary space. {size(plan.availableBytes)} available.</p>
        {plan.sources.length > 0 && <details><summary>Sources and licenses</summary>{plan.sources.map((source, index) => <button type="button" className="setup-source" key={source.url} onClick={() => void perform(async () => { await window.desktop.openComfySetupSource(index); return null })}>{source.label}</button>)}</details>}
        {!plan.canInstall && <p className="entry-error" role="alert">{plan.reason}</p>}
        {state?.phase === 'review' && <>
          <button type="button" className="primary" disabled={disabled || pending || !plan.canInstall} onClick={() => void perform(() => window.desktop.installComfySetup(plan.id))}>Download and install</button>
        </>}
      </>}
      {busy && <><progress aria-label="ComfyUI installation progress" max={1} value={state?.progress} />
        <p>You can close this dialog and keep working. Closing Mura cancels unfinished setup; verified downloads remain available for the next attempt.</p>
        <button type="button" disabled={state?.phase === 'registering'} onClick={() => void perform(() => window.desktop.cancelComfySetup())}>Cancel installation</button></>}
      {state && state.phase !== 'idle' && <p role={state.phase === 'failed' ? 'alert' : 'status'} className={state.phase === 'failed' ? 'entry-error' : ''}>{state.message}</p>}
      {state?.phase === 'completed' && state.installation && <button type="button" className="primary" disabled={disabled || pending} onClick={() => void perform(async () => {
        await useInstallation(state.installation!); if (alive.current) setExpanded(false); return null
      })}>Use this installation</button>}
      {error && <p className="entry-error" role="alert">{error}</p>}
      <p>No custom nodes or another application's packages are installed or upgraded. Original models stay where they are. Automatic startup remains off.</p>
    </div>}
  </section>
}

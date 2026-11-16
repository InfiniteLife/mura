import { useState } from 'react'
import { GenerationSettingsDialog } from './GenerationSettingsDialog'
import { useComfyStatus } from './useComfyStatus'
import { setupBusy, useComfySetup } from './useComfySetup'

export function ComfyConnection() {
  const [open, setOpen] = useState(false), status = useComfyStatus()
  const { state: setup } = useComfySetup()
  return <><button aria-label="Open AI connections" title={status?.message || 'AI connections'} onClick={() => setOpen(true)} className="comfy-connection">
    <span className={`status-dot ${status?.state || 'stopped'}`} />{setupBusy(setup) ? 'Setting up ComfyUI...' : status?.state === 'starting' ? 'Starting ComfyUI...' : status?.state === 'failed' ? 'AI needs attention' : 'AI connections'}
  </button>{open && <GenerationSettingsDialog close={() => setOpen(false)} />}</>
}

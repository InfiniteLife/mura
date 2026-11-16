import { useState } from 'react'
import { GenerationSettingsDialog } from './GenerationSettingsDialog'
import { useComfyStatus } from './useComfyStatus'

export function ComfyConnection() {
  const [open, setOpen] = useState(false), status = useComfyStatus()
  return <><button aria-label="Open AI connections" title={status?.message || 'AI connections'} onClick={() => setOpen(true)} className="comfy-connection">
    <span className={`status-dot ${status?.state || 'stopped'}`} />{status?.state === 'starting' ? 'Starting ComfyUI...' : status?.state === 'failed' ? 'AI needs attention' : 'AI connections'}
  </button>{open && <GenerationSettingsDialog close={() => setOpen(false)} />}</>
}

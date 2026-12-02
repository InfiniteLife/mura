import { useComfyStatus } from './useComfyStatus'
import { setupBusy, useComfySetup } from './useComfySetup'

export function ComfyConnection({ open }: { open: () => void }) {
  const status = useComfyStatus()
  const { state: setup } = useComfySetup()
  const installing = setupBusy(setup)
  const message = installing ? 'Setting up ComfyUI...' : status?.message
  return <button aria-label="Open AI connections" aria-haspopup="dialog" aria-description={message} title={message}
    onClick={open} className="comfy-connection">
    <span className={`status-dot ${installing ? 'starting' : status?.state || 'stopped'}`} />
    AI connections
    {(installing || status?.state === 'starting') && <small>{installing ? 'Setup' : 'Starting'}</small>}
  </button>
}

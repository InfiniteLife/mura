import { useLayoutEffect, useRef, useState } from 'react'
import type { SavedWorkflow } from '../shared/generation'
import { Icon } from './Icon'

export function ComfyEditorToolbar({ board, busy, back, place }: {
  board: string | null; busy: boolean; back: () => void; place: (workflow: SavedWorkflow) => void
}) {
  const [pending, setPending] = useState(false), [error, setError] = useState('')
  const destination = useRef<typeof place | null>(null)
  useLayoutEffect(() => {
    destination.current = place
    return () => { destination.current = null }
  }, [place])
  async function useOnBoard() {
    setPending(true); setError('')
    try {
      const workflow = await window.desktop.captureComfyWorkflow()
      // The user may have switched tabs or boards while ComfyUI serialized its graph.
      destination.current?.(workflow)
    } catch (reason) {
      if (destination.current) setError(String(reason).replace(/^Error: (?:Error invoking remote method '[^']+': )?(?:Error: )?/, ''))
    } finally { if (destination.current) setPending(false) }
  }
  return <div className="board-toolbar" role="toolbar" aria-label="Workflow editor">
    <button onClick={back}>Back to board</button>
    <button className="import-button" disabled={pending || busy || !board} title={board ? `Add this workflow to ${board} without running it` : 'Open a board first'}
      onClick={() => void useOnBoard()}><Icon name="board" size={16} />{pending ? 'Reading workflow...' : 'Use on board'}</button>
    {error ? <span className="comfy-transfer-message entry-error" role="alert" title={error}>{error}</span> :
      <span className="comfy-transfer-message" title={board || undefined}>{board ? `Destination: ${board}` : 'Open a board to add a workflow.'}</span>}
  </div>
}

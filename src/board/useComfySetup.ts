import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComfySetupState } from '../shared/comfySetup'

export const setupBusy = (state: ComfySetupState | null) => !!state && ['checking', 'downloading', 'extracting', 'registering'].includes(state.phase)
export function useComfySetup() {
  const [state, setState] = useState<ComfySetupState | null>(null), alive = useRef(true)
  const update = useCallback((value: ComfySetupState | null) => { if (alive.current && value) setState(value) }, [])
  useEffect(() => {
    alive.current = true
    let receivedEvent = false
    const unsubscribe = window.desktop.onComfySetupChanged(value => { receivedEvent = true; update(value) })
    void window.desktop.getComfySetup().then(value => { if (!receivedEvent) update(value) })
      .catch(error => { if (!receivedEvent) update({ phase: 'failed', message: String(error) }) })
    return () => { alive.current = false; unsubscribe() }
  }, [update])
  return { state, update }
}

import { useEffect, useState } from 'react'
import type { ComfyStatus } from '../shared/generation'

export function useComfyStatus(enabled = true) {
  const [status, setStatus] = useState<ComfyStatus | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true, receivedEvent = false
    const unsubscribe = window.desktop.onComfyStatusChanged(value => {
      receivedEvent = true
      if (alive) setStatus(value)
    })
    void window.desktop.getComfyStatus().then(value => {
      if (alive && !receivedEvent) setStatus(value)
    }).catch(error => {
      if (alive && !receivedEvent) setStatus({ state: 'failed', message: String(error), url: '' })
    })
    return () => { alive = false; unsubscribe() }
  }, [enabled])
  return enabled ? status : null
}

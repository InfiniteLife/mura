import { useEffect, type RefObject } from 'react'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { boardShortcutBlocked } from './boardShortcuts'

/** Excalidraw pastes at the pointer. It ignores a paste until the pointer has been over the canvas, and while a button outside it has the focus. */
export function useBoardPaste(api: ExcalidrawImperativeAPI | null, container: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!api) return
    let x = 0, y = 0
    const move = (event: PointerEvent) => { x = event.clientX; y = event.clientY }
    const paste = (event: ClipboardEvent) => {
      const editor = container.current?.querySelector<HTMLElement>('.excalidraw')
      if (!editor || boardShortcutBlocked(api, event.target) || api.getAppState().cursorButton === 'down') return
      if (!editor.contains(document.activeElement)) editor.focus({ preventScroll: true })
      if (document.elementFromPoint(x, y) instanceof HTMLCanvasElement) return
      // The editor remembers where the pointer was from its last move, so send it to the middle of the view.
      const { left, top, width, height } = editor.getBoundingClientRect()
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: left + width / 2, clientY: top + height / 2 }))
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('paste', paste, true)
    return () => { document.removeEventListener('pointermove', move); document.removeEventListener('paste', paste, true) }
  }, [api])
}

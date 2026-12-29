import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { boardZoom } from '../shared/project'
import { isFingerScroll, wheelScale } from './wheelEvents'

export function attachWheelZoom(container: HTMLElement, api: ExcalidrawImperativeAPI) {
  let controlHeld = false, lastFingers = -Infinity
  const onKey = (event: KeyboardEvent) => { controlHeld = event.ctrlKey }
  const onBlur = () => { controlHeld = false }
  // The editor applies a new camera with its next render. Events that arrive before that continue
  // from the camera already on its way, or they would cancel each other.
  let rendered: AppState | undefined, camera: Pick<AppState, 'zoom' | 'scrollX' | 'scrollY'>
  const onWheel = (event: WheelEvent) => {
    if (!(event.target instanceof Element) || !(event.target.matches('canvas.interactive') || event.target.closest('.stack-versions')) || event.buttons ||
        (event.shiftKey && !event.ctrlKey && !event.metaKey)) return
    const fingers = isFingerScroll(event, event.timeStamp - lastFingers < 200), pan = fingers && !event.ctrlKey && !event.metaKey
    if (fingers) lastFingers = event.timeStamp
    if (!event.deltaY && !(pan && event.deltaX)) return
    event.preventDefault(); event.stopPropagation()
    const state = api.getAppState(), from = state === rendered ? camera : state
    const move = (next: typeof camera) => {
      rendered = state; camera = next
      api.updateScene({ appState: camera, captureUpdate: CaptureUpdateAction.NEVER })
    }
    if (pan) return move({ zoom: from.zoom, scrollX: from.scrollX - event.deltaX / from.zoom.value, scrollY: from.scrollY - event.deltaY / from.zoom.value })
    const scale = wheelScale(event, state.height, controlHeld, fingers)
    const zoom = Math.min(boardZoom.max, Math.max(boardZoom.min, Math.round(from.zoom.value * scale * 1e6) / 1e6)) as typeof state.zoom.value
    if (zoom === from.zoom.value) return
    const shift = 1 / zoom - 1 / from.zoom.value
    move({ zoom: { value: zoom },
      scrollX: from.scrollX + (event.clientX - state.offsetLeft) * shift,
      scrollY: from.scrollY + (event.clientY - state.offsetTop) * shift,
    })
  }
  container.addEventListener('wheel', onWheel, { capture: true, passive: false })
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKey, true)
  window.addEventListener('blur', onBlur)
  return () => {
    container.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('keyup', onKey, true)
    window.removeEventListener('blur', onBlur)
  }
}

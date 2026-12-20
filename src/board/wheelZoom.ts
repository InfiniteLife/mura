import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { boardZoom } from '../shared/project'

export function attachWheelZoom(container: HTMLElement, api: ExcalidrawImperativeAPI) {
  const onWheel = (event: WheelEvent) => {
    if (!(event.target instanceof Element) || !(event.target.matches('canvas.interactive') || event.target.closest('.stack-versions')) || !event.deltaY || event.buttons ||
        (event.shiftKey && !event.ctrlKey && !event.metaKey)) return
    event.preventDefault(); event.stopPropagation()
    const state = api.getAppState()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? state.height : 1
    const sensitivity = event.ctrlKey || event.metaKey ? 0.2 : 1
    const scale = Math.exp(-event.deltaY * unit * Math.log(1.1) / 100 * sensitivity)
    const zoom = Math.min(boardZoom.max, Math.max(boardZoom.min, Math.round(state.zoom.value * scale * 1e6) / 1e6)) as typeof state.zoom.value
    if (zoom === state.zoom.value) return
    const shift = 1 / zoom - 1 / state.zoom.value
    api.updateScene({ appState: { zoom: { value: zoom },
      scrollX: state.scrollX + (event.clientX - state.offsetLeft) * shift,
      scrollY: state.scrollY + (event.clientY - state.offsetTop) * shift,
    }, captureUpdate: CaptureUpdateAction.NEVER })
  }
  container.addEventListener('wheel', onWheel, { capture: true, passive: false })
  return () => container.removeEventListener('wheel', onWheel, true)
}

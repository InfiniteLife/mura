import { CaptureUpdateAction } from '@excalidraw/excalidraw'

export function attachWheelZoom(container, api) {
  const onWheel = event => {
    // Leave controls, text editing, active embeds, and horizontal scrolling alone.
    if (!event.target.matches('canvas.interactive') || !event.deltaY || event.buttons ||
        (event.shiftKey && !event.ctrlKey && !event.metaKey)) return
    event.preventDefault()
    event.stopPropagation()
    const state = api.getAppState()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? state.height : 1
    const sensitivity = event.ctrlKey || event.metaKey ? 0.2 : 1
    const scale = Math.exp(-event.deltaY * unit * Math.log(1.1) / 100 * sensitivity)
    // Match Excalidraw 0.18.1's zoom limits and precision.
    const zoom = Math.min(30, Math.max(0.1, Math.round(state.zoom.value * scale * 1e6) / 1e6))
    if (zoom === state.zoom.value) return
    const shift = 1 / zoom - 1 / state.zoom.value
    api.updateScene({ appState: {
      zoom: { value: zoom },
      scrollX: state.scrollX + (event.clientX - state.offsetLeft) * shift,
      scrollY: state.scrollY + (event.clientY - state.offsetTop) * shift,
    }, captureUpdate: CaptureUpdateAction.NEVER })
  }
  // A non-passive native listener can cancel both browser scrolling and SDK panning.
  container.addEventListener('wheel', onWheel, { capture: true, passive: false })
  return () => container.removeEventListener('wheel', onWheel, true)
}

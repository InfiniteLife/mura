import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { flushSync } from 'react-dom'
import { itemAtPoint } from './generationEditing'

export function boardItemCount(elements: readonly ExcalidrawElement[]) {
  const callouts = new Set<string>()
  let count = 0
  for (const e of elements) {
    if (e.isDeleted) continue
    if (e.groupIds[0] && (e.customData?.muraNote === 'margin-callout' || e.customData?.muraNotePart)) callouts.add(e.groupIds[0])
    else count++
  }
  return count + callouts.size
}

export function selectedCallout(selected: readonly ExcalidrawElement[]) {
  const body = selected.find(e => e.customData?.muraNote === 'margin-callout'), group = body?.groupIds[0]
  return group && selected.every(e => e.groupIds[0] === group) ? body : undefined
}

export function editCalloutOnDoubleClick(api: ExcalidrawImperativeAPI, event: React.MouseEvent) {
  if (!(event.target instanceof HTMLCanvasElement) || event.altKey || event.ctrlKey || event.metaKey) return
  const state = api.getAppState()
  if (state.viewModeEnabled || state.activeTool.type !== 'selection' || !Object.keys(state.selectedGroupIds).length) return
  const selected = api.getSceneElements().filter(e => state.selectedElementIds[e.id])
  const body = selectedCallout(selected)
  if (!body || !state.selectedGroupIds[body.groupIds[0]]) return
  const hit = itemAtPoint(selected.filter(e => e === body || e.customData?.muraNotePart === 'heading'),
    viewportCoordsToSceneCoords(event, state))
  if (!hit || hit.locked) return
  // Let this same double-click reach the native text editor instead of spending
  // the first one entering the template group. The SDK still performs hit testing.
  flushSync(() => api.updateScene({ appState: { selectedGroupIds: {}, selectedElementIds: { [hit.id]: true } },
    captureUpdate: CaptureUpdateAction.NEVER }))
}

// Native bound labels grow their containers downward. Let a growing headline
// extend upward instead, and keep the bracket and leader around both fields.
export function followCalloutText(api: ExcalidrawImperativeAPI) {
  let edit: { id: string; height: number } | undefined
  return api.onChange((elements, state) => {
    const id = state.editingTextElement?.type === 'text' ? state.editingTextElement.containerId : edit?.id
    const box = id && elements.find(e => !e.isDeleted && e.id === id)
    const heading = box && box.customData?.muraNotePart === 'heading'
    if (!box || !box.groupIds[0] || (!heading && box.customData?.muraNote !== 'margin-callout')) { edit = undefined; return }
    const delta = edit && edit.id === id ? box.height - edit.height : 0
    edit = state.editingTextElement ? { id: box.id, height: box.height } : undefined
    if (Math.abs(delta) < 0.01) return
    const sign = heading ? -1 : 1
    const dx = -Math.sin(box.angle) * delta * sign / 2, dy = Math.cos(box.angle) * delta * sign / 2
    const group = box.groupIds[0]
    const moved = api.getSceneElementsIncludingDeleted().map(e => {
      if (e.isDeleted || e.groupIds[0] !== group) return e
      if (e.id === box.id || e.type === 'text' && e.containerId === box.id) {
        return newElementWith(e, { x: e.x + dx, y: e.y + dy - delta / 2 })
      }
      const part = e.customData?.muraNotePart
      if (part === 'anchor' || part === 'leader') return newElementWith(e, { x: e.x + dx, y: e.y + dy })
      if (part === 'bracket' && e.type === 'line' && e.points.length === 4 && e.height + delta > 0) {
        const points = e.points.map((p, i) => i < 2 ? p : [p[0], p[1] + delta] as typeof p)
        return newElementWith(e, { x: e.x + dx, y: e.y + dy - delta / 2, height: e.height + delta, points })
      }
      return e
    })
    api.updateScene({ elements: moved, captureUpdate: CaptureUpdateAction.EVENTUALLY })
  })
}

export function addNote(api: ExcalidrawImperativeAPI) {
  const state = api.getAppState()
  const center = viewportCoordsToSceneCoords({ clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2 }, state)
  const x = center.x - 168, y = center.y - 47
  const group = crypto.randomUUID(), groupIds = [group]
  // Excalidraw stores light-theme ink. Its dark canvas displays this violet as lavender.
  const ink = '#302462'
  const mark = { groupIds, roughness: 0, strokeColor: ink, strokeWidth: 2, backgroundColor: 'transparent' }
  const box = { groupIds, roughness: 0, strokeColor: 'transparent', backgroundColor: 'transparent', width: 270 }
  const label = { groupIds, customData: { muraNotePart: 'label' }, textAlign: 'left', verticalAlign: 'top', fontFamily: 2 } as const
  const elements = convertToExcalidrawElements([
    { ...mark, type: 'line', x: x + 49, y, points: [[0, 0], [-9, 0], [-9, 94], [0, 94]], customData: { muraNotePart: 'bracket' } },
    { ...mark, type: 'line', x: x + 10, y: y + 47, points: [[0, 0], [30, 0]], customData: { muraNotePart: 'leader' } },
    { ...mark, type: 'ellipse', x, y: y + 42, width: 10, height: 10, customData: { muraNotePart: 'anchor' } },
    { ...box, type: 'rectangle', x: x + 55, y: y + 6, height: 42, customData: { muraNotePart: 'heading' },
      label: { ...label, text: 'Margin note', fontSize: 27, fontFamily: 7, strokeColor: ink } },
    { ...box, type: 'rectangle', x: x + 55, y: y + 50, height: 40, customData: { muraNote: 'margin-callout' },
      label: { ...label, text: 'Double-click to write your note.', fontSize: 17, strokeColor: '#0e0d0d' } },
  ])
  api.setActiveTool({ type: 'selection' })
  api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...elements],
    appState: { selectedElementIds: Object.fromEntries(elements.filter(e => e.type !== 'text').map(e => [e.id, true])),
      selectedGroupIds: { [group]: true }, editingGroupId: null }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

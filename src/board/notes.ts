import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { flushSync } from 'react-dom'
import { itemAtPoint } from './generationEditing'
import { calloutMarks, calloutTextWidth } from './calloutLayout'

const headingInk = '#302462'
function fieldStyle(heading: boolean, scale = 1) {
  return { textAlign: 'left', verticalAlign: 'top', fontFamily: heading ? 7 : 2, fontSize: (heading ? 27 : 17) * scale,
    strokeColor: heading ? headingInk : '#0e0d0d', customData: { muraNotePart: 'label' } } as const
}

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
  if (state.viewModeEnabled || state.activeTool.type !== 'selection' || state.editingTextElement) return
  const elements = api.getSceneElements()
  const top = itemAtPoint(elements, viewportCoordsToSceneCoords(event, state))
  const hit = top?.type === 'text' && top.containerId ? elements.find(e => e.id === top.containerId) : top
  const heading = hit?.customData?.muraNotePart === 'heading'
  if (hit?.type !== 'rectangle' || hit.locked || top?.locked || !hit.groupIds[0] || (!heading && hit.customData?.muraNote !== 'margin-callout')) return
  const existing = elements.find(e => e.type === 'text' && e.containerId === hit.id)
  if (existing && !state.selectedGroupIds[hit.groupIds[0]]) return
  let next: readonly ExcalidrawElement[] | undefined
  if (!existing) {
    // Excalidraw removes whitespace-only labels on commit. Rebind a genuinely
    // empty field for this edit; don't put example text back into a user's note.
    const [label] = convertToExcalidrawElements([{ type: 'text', text: '', x: hit.x + 5, y: hit.y + 5,
      ...fieldStyle(heading, hit.width / calloutTextWidth), angle: hit.angle, groupIds: hit.groupIds, frameId: hit.frameId, containerId: hit.id }])
    next = api.getSceneElementsIncludingDeleted().flatMap(e => e.id !== hit.id ? [e] :
      [newElementWith(e, { boundElements: [...(e.boundElements || []).filter(b => b.type !== 'text'), { type: 'text', id: label.id }] }), label])
  }
  // Let this same double-click reach the native text editor instead of spending
  // the first one entering the template group. The SDK still performs hit testing.
  flushSync(() => api.updateScene({ elements: next, appState: { selectedGroupIds: {}, selectedElementIds: { [hit.id]: true } },
    captureUpdate: next ? CaptureUpdateAction.EVENTUALLY : CaptureUpdateAction.NEVER }))
}

export function realignCallout(api: ExcalidrawImperativeAPI, id: string) {
  const all = api.getSceneElementsIncludingDeleted(), body = all.find(e => !e.isDeleted && e.id === id)
  const group = body?.groupIds[0]
  if (body?.type !== 'rectangle' || body.customData?.muraNote !== 'margin-callout' || !group || body.locked)
    throw Error('Select an unlocked margin callout to realign.')
  const members = all.filter(e => !e.isDeleted && e.groupIds[0] === group)
  const find = (part: string) => members.filter(e => e.customData?.muraNotePart === part)
  const [headings, brackets, leaders, anchors] = ['heading', 'bracket', 'leader', 'anchor'].map(find)
  if ([headings, brackets, leaders, anchors].some(matches => matches.length !== 1) ||
      members.filter(e => e.customData?.muraNote === 'margin-callout').length !== 1) throw Error('Select one intact margin callout to realign.')
  const [heading] = headings, [bracket] = brackets, [leader] = leaders, [anchor] = anchors
  if (heading.type !== 'rectangle' || bracket.type !== 'line' || leader.type !== 'line' || anchor.type !== 'ellipse') throw Error('This callout has different drawing elements.')
  if ([bracket, leader, anchor].some(e => e.locked)) throw Error('Unlock the callout marks before realigning them.')
  const marks = calloutMarks(heading, body, body.width / calloutTextWidth)
  api.updateScene({ elements: all.map(e => e === bracket ? newElementWith(e, { ...marks.bracket, angle: body.angle }) :
    e === leader ? newElementWith(e, { ...marks.leader, angle: body.angle }) :
    e === anchor ? newElementWith(e, { ...marks.anchor, angle: body.angle }) : e), captureUpdate: CaptureUpdateAction.IMMEDIATELY })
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
      if (part === 'anchor') return newElementWith(e, { x: e.x + dx, y: e.y + dy })
      if (part === 'leader' && e.type === 'line' && e.points.length === 2) return newElementWith(e, {
        x: e.x + dx, y: e.y + dy, width: Math.abs(e.points[1][0] - e.points[0][0]), height: Math.abs(e.points[1][1] - e.points[0][1]) })
      if (part === 'bracket' && e.type === 'line' && e.points.length === 4 && e.points[3][1] + delta > e.points[0][1]) {
        const points = e.points.map((p, i) => i < 2 ? p : [p[0], p[1] + delta] as typeof p)
        // Earlier notes have SDK default dimensions (100 x 0) despite correct points.
        const xs = points.map(p => p[0]), ys = points.map(p => p[1])
        return newElementWith(e, { x: e.x + dx, y: e.y + dy - delta / 2, points,
          width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) })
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
  const mark = { groupIds, roughness: 0, strokeColor: headingInk, strokeWidth: 2, backgroundColor: 'transparent' }
  const box = { groupIds, roughness: 0, strokeColor: 'transparent', backgroundColor: 'transparent', width: calloutTextWidth }
  const heading = { ...box, x: x + 55, y: y + 6, height: 42 }, body = { ...box, x: x + 55, y: y + 50, height: 40 }
  const marks = calloutMarks(heading, body, 1)
  const elements = convertToExcalidrawElements([
    { ...mark, type: 'line', ...marks.bracket, customData: { muraNotePart: 'bracket' } },
    { ...mark, type: 'line', ...marks.leader, customData: { muraNotePart: 'leader' } },
    { ...mark, type: 'ellipse', ...marks.anchor, customData: { muraNotePart: 'anchor' } },
    { ...heading, type: 'rectangle', customData: { muraNotePart: 'heading' },
      label: { ...fieldStyle(true), groupIds, text: 'Margin note' } },
    { ...body, type: 'rectangle', customData: { muraNote: 'margin-callout' },
      label: { ...fieldStyle(false), groupIds, text: 'Double-click to write your note.' } },
  ])
  api.setActiveTool({ type: 'selection' })
  api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...elements],
    appState: { selectedElementIds: Object.fromEntries(elements.filter(e => e.type !== 'text').map(e => [e.id, true])),
      selectedGroupIds: { [group]: true }, editingGroupId: null }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

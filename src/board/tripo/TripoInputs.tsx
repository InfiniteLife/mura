import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { ExcalidrawElement as Element } from '@excalidraw/excalidraw/element/types'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { describeTripo, type TripoDescriptor } from '../../shared/tripoCatalog'
import { tripoNode, type TripoNode } from '../../shared/tripo'
import { selectedCallout } from '../notes'
import { Icon } from '../Icon'
import { fits, setTripoNode, tripoName } from './elements'

function selectedSource(selected: readonly Element[], target: string) {
  const others = selected.filter(e => !e.isDeleted && e.id !== target)
  const callout = selectedCallout(others)
  if (callout) return callout
  const ids = new Set(others.map(e => e.id))
  const objects = others.filter(e => !(e.type === 'text' && e.containerId && ids.has(e.containerId)))
  return objects.length === 1 ? objects[0] : undefined
}

type InputProps = { api: API; item: Element; node: TripoNode; descriptor: TripoDescriptor; selected: readonly Element[]; compact?: boolean; busy?: boolean }
export function TripoInputs({ api, item, node, descriptor, selected, compact, busy }: InputProps) {
  const elements = api.getSceneElements(), source = selectedSource(selected, item.id)
  if (!descriptor.slots.length) return null
  function assign(role: string, old: string, choice: { selected: true } | { id: string }) {
    // Recheck the live selection and destination: either can change after rendering.
    const live = api.getSceneElements(), target = live.find(e => e.id === item.id)
    const current = target && tripoNode(target)
    if (!current || busy || api.getAppState().viewModeEnabled || target?.locked || current.config.operation !== descriptor.id) return
    const slot = describeTripo(current.config).slots.find(s => s.role === role)
    if (!slot) return
    const bound = current.inputs.filter(b => b.role === role)
    const index = current.inputs.findIndex(b => b.role === role && b.elementId === old)
    if (old ? index < 0 : bound.length >= slot.max) return
    const ids = api.getAppState().selectedElementIds
    const id = 'selected' in choice ? selectedSource(live.filter(e => ids[e.id]), item.id)?.id : choice.id
    if (id === undefined || id === old || bound.some(b => b.elementId === id)) return
    if (id && !live.some(e => e.id === id && e.id !== item.id && fits(slot, e, descriptor.id))) return
    const binding = { role, elementId: id }
    const inputs = [...current.inputs]
    if (!old) inputs.push(binding)
    else if (!id) inputs.splice(index, 1)
    else inputs[index] = binding
    setTripoNode(api, item.id, { ...current, inputs })
  }
  return <fieldset aria-label="Board inputs" disabled={busy || item.locked}>
    {!compact && <h3>Inputs</h3>}
    <p className="tripo-selection-hint">{source ? <>Selected: <strong>{tripoName(source)}</strong>{!descriptor.slots.some(slot => fits(slot, source, descriptor.id)) && '. No matching input on this step.'}</> :
      'Select one object on the board, then use the arrow beside its input.'}</p>
    {descriptor.slots.map(slot => {
      const bound = node.inputs.filter(b => b.role === slot.role)
      const choices = elements.filter(e => e.id !== item.id && fits(slot, e, descriptor.id))
      return <div key={slot.role} className="tripo-slot"><strong>{slot.label}</strong><small>{slot.min ? 'Required' : 'Optional'}{slot.max > 1 ? ' · up to ' + slot.max : ''}</small>
        {!compact && slot.kind === 'prompt' && <textarea aria-label="Tripo prompt" value={node.prompt} placeholder="Describe what you want..." rows={3}
          onChange={e => setTripoNode(api, item.id, { ...node, prompt: e.target.value })}/>}
        {[...bound.map(b => b.elementId), ...(bound.length < slot.max ? [''] : [])].map((id, i) => {
          const chosen = elements.find(e => e.id === id), options = choices.filter(e => e.id === id || !bound.some(b => b.elementId === e.id))
          const label = 'Use selected object for ' + slot.label + ' input ' + (i + 1)
          const reason = !source ? 'Select one board object first.' : !fits(slot, source, descriptor.id) ? 'The selected object is not compatible with this input.' :
            bound.some(b => b.elementId === source.id) ? 'Already assigned to this input.' : ''
          return <div key={i} className="tripo-binding">
            {chosen?.type === 'image' && chosen.fileId && <img alt="" crossOrigin="anonymous" src={api.getFiles()[chosen.fileId]?.dataURL}/>}
            <select aria-label={slot.label + ' board input ' + (i + 1)} value={id} onChange={e => assign(slot.role, id, { id: e.target.value })}>
              <option value="">{id ? 'Remove input' : slot.kind === 'prompt' ? 'Connect board text…' : 'Choose board item…'}</option>
              {id && !options.some(e => e.id === id) && <option value={id}>Missing input</option>}
              {options.map(e => <option value={e.id} key={e.id}>{tripoName(e)} · {e.id.slice(0, 5)}</option>)}
            </select>
            <span title={reason || 'Use ' + (source && tripoName(source)) + ' for ' + slot.label}>
              <button type="button" className="tripo-use-selected" aria-label={label} aria-description={reason || undefined} disabled={!!reason} onClick={() => assign(slot.role, id, { selected: true })}><Icon name="useSelected" size={17}/></button>
            </span>
          </div>
        })}
      </div>
    })}
  </fieldset>
}

// Selection normally replaces Details. Keep only the last inspected step's
// inputs above the selected object's own details, for this board visit only.
export function TripoInputShelf({ api, selected, busy }: { api: API; selected: readonly Element[]; busy: boolean }) {
  const [target, setTarget] = useState<string | null>(null)
  const dismiss = useCallback(() => setTarget(null), [])
  const steps = selected.filter(e => tripoNode(e))
  const step = steps.length === 1 ? steps[0].id : null
  const leave = steps.length > 1 || selected.some(e => e.customData?.muraGenerator)
  useLayoutEffect(() => { if (leave || step) setTarget(leave ? null : step) }, [step, leave])
  if (!target || leave || (step && (target !== step || selected.length === 1))) return null
  return <InputShelf key={target} api={api} target={target} selected={selected} busy={busy} dismiss={dismiss}/>
}

function InputShelf({ api, target, selected, busy, dismiss }: { api: API; target: string; selected: readonly Element[]; busy: boolean; dismiss: () => void }) {
  const elements = useSyncExternalStore(api.onChange, api.getSceneElements)
  const item = elements.find(e => e.id === target), node = item && tripoNode(item)
  const gone = !node
  useLayoutEffect(() => { if (gone) dismiss() }, [gone, dismiss])
  if (!item || !node) return null
  let descriptor
  try { descriptor = describeTripo(node.config) } catch { return null }
  if (!descriptor.slots.length) return null
  return <section aria-label="Tripo input shortcuts" className="details-body tripo-panel tripo-input-shelf">
    <div className="tripo-shelf-header"><span className="eyebrow">STEP INPUTS · {target.slice(0, 5)}</span>
      <button className="icon-button" aria-label="Dismiss Tripo input shortcuts" title="Dismiss input shortcuts" onClick={dismiss}><Icon name="close" size={14}/></button></div>
    <button className="tripo-return-step" title="Open this step's settings" disabled={busy} onClick={() =>
      api.updateScene({ appState: { selectedElementIds: { [target]: true }, selectedGroupIds: {}, editingGroupId: null }, captureUpdate: CaptureUpdateAction.NEVER })}>
      {descriptor.label}<Icon name="chevron" size={14}/></button>
    <TripoInputs api={api} item={item} node={node} descriptor={descriptor} selected={selected} compact busy={busy}/>
  </section>
}

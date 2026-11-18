import { useState } from 'react'
import { Icon } from './Icon'
import type { AnnotationControls } from './useAnnotationLayers'

export function LayersPanel({ model, busy }: { model: AnnotationControls; busy: boolean }) {
  const [menu, setMenu] = useState(''), [action, setAction] = useState<'rename' | 'clear' | 'remove' | null>(null)
  const [name, setName] = useState('')
  const close = () => { setMenu(''); setAction(null) }
  return <fieldset className="layers-body" disabled={busy} onKeyDown={e => { if (e.key === 'Escape') { close(); e.stopPropagation() } }}>
    <div className="layers-title"><h2>Layers</h2><button aria-label="Add annotation layer" title="Add annotation layer" onClick={() => { close(); model.add() }}><Icon name="plus" /></button></div>
    {[...model.layers].reverse().map(l => <div key={l.id} className={'layer-row' + (model.active?.id === l.id ? ' current' : '')}>
      <div className="layer-line">
        <button className="layer-label" disabled={l.hidden || l.locked} aria-label={'Draw on ' + l.name} aria-pressed={model.active?.id === l.id}
          onClick={() => { close(); model.choose(l) }}><Icon name="edit" size={16} /><span><strong>{l.name}</strong><small>{l.strokes.length} {l.strokes.length === 1 ? 'stroke' : 'strokes'}</small></span></button>
        <button aria-label={(l.hidden ? 'Show ' : 'Hide ') + l.name} title={l.hidden ? 'Show layer' : 'Hide layer'} onClick={() => model.edit(l.id, { hidden: !l.hidden })}><Icon name={l.hidden ? 'eyeOff' : 'eye'} size={15} /></button>
        <button aria-label={(l.locked ? 'Unlock ' : 'Lock ') + l.name} title={l.locked ? 'Unlock layer' : 'Lock layer'} onClick={() => model.edit(l.id, { locked: !l.locked })}><Icon name={l.locked ? 'lock' : 'unlock'} size={14} /></button>
        <button aria-label={'Actions for ' + l.name} aria-expanded={menu === l.id} onClick={() => { setMenu(menu === l.id ? '' : l.id); setAction(null) }}><Icon name="more" size={16} /></button>
      </div>
      {menu === l.id && (!action ? <div className="layer-actions">
        <button onClick={() => { setAction('rename'); setName(l.name) }}>Rename layer</button>
        <button disabled={l.locked || !l.strokes.length} onClick={() => setAction('clear')}>Clear strokes</button>
        <button disabled={l.locked} onClick={() => setAction('remove')}>Remove layer</button>
      </div> : <form className="layer-prompt" onSubmit={e => { e.preventDefault()
        if (action === 'rename' && name.trim()) model.edit(l.id, { name: name.trim() })
        else if (action === 'clear') model.edit(l.id, { strokes: [] })
        else if (action === 'remove') model.remove(l.id)
        close()
      }}>
        {action === 'rename' ? <input autoFocus onFocus={e => e.target.select()} aria-label="Layer name" value={name} maxLength={100} onChange={e => setName(e.target.value)} /> :
          <p>{action === 'clear' ? 'Clear all strokes from' : 'Remove'} <strong>{l.name}</strong>?</p>}
        <div><button type="button" onClick={close}>Cancel</button><button disabled={action === 'rename' ? !name.trim() : l.locked} className="primary">{action === 'rename' ? 'Save name' : action === 'clear' ? 'Clear' : 'Remove'}</button></div>
      </form>)}
    </div>)}
    <button className={'layer-label layer-base' + (!model.penAssigned ? ' current' : '')} aria-pressed={!model.penAssigned} onClick={() => { close(); model.choose() }}>
      <Icon name="layers" /><span><strong>Board content</strong><small>Images, notes and shapes</small></span>
    </button>
    <p className="details-tip">Select an annotation layer to draw over your references. Choose Board content to draw directly on the board.</p>
    <div className="layer-history"><button disabled={!model.canUndo} onClick={() => model.undo()}>Undo layer edit</button><button disabled={!model.canRedo} onClick={() => model.undo(true)}>Redo</button></div>
  </fieldset>
}

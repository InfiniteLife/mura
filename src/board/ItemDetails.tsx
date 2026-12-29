import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFiles } from '@excalidraw/excalidraw/types'
import { Icon } from './Icon'
import { hasImageStack } from '../shared/imageStack'
import { isGenerator } from './generationElements'
import { selectedCallout } from './notes'
import { keyNames } from './platform'
import { getCommonBounds } from '@excalidraw/excalidraw'

export function ItemDetails({ elements, files, close, copy, copyLocation, rename, realignNote, busy, content, extra, inputShelf, enableGeneration, editImage, visitGenerator, renameTarget, renameOpened, tabs, layerPanel }: {
  tabs?: ReactNode; layerPanel?: ReactNode
  elements: readonly ExcalidrawElement[]; files: BinaryFiles; close: () => void; copy: () => void
  copyLocation: (format: 'uri' | 'path') => void
  rename: (id: string, name: string, restoreFocus?: boolean) => boolean; busy: boolean
  realignNote: (id: string) => void
  content?: ReactNode
  extra?: ReactNode; inputShelf?: ReactNode
  renameTarget?: string | null; renameOpened?: () => void
  enableGeneration?: () => void; editImage?: (id: string) => void; visitGenerator?: (result: { generatorId: string; runId: string }) => void
}) {
  const callout = selectedCallout(elements)
  const item = elements.length === 1 ? elements[0] : callout, file = item?.type === 'image' && item.fileId ? files[item.fileId] : undefined
  const bounds = callout && elements.length > 1 ? getCommonBounds(elements) : null
  const emptyStack = item?.type === 'rectangle' && hasImageStack(item)
  const format = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(1)
  return <aside className="item-details" aria-label={layerPanel ? 'Board layers' : 'Item details'}>
    <div className="details-heading">{tabs || <span>Item details</span>}<button className="icon-button" aria-label={layerPanel ? 'Close layers' : 'Close details'} onClick={close}><Icon name="close" size={16} /></button></div>
    {!layerPanel && inputShelf}
    {layerPanel || content || (item && isGenerator(item) ? <div className="details-body"><span className="eyebrow">GENERATION NODE</span><h2>Image generation is off</h2>
      <p>This node and its connections are preserved. Enable image generation on this computer to edit or run it.</p>
      <button className="details-copy" disabled={!enableGeneration} onClick={enableGeneration}>Enable image generation</button>
    </div> : !item ? <div className="details-empty"><Icon name="details" size={32} /><h2>{elements.length ? `${elements.length} items selected` : 'A closer look'}</h2><p>{elements.length ? 'Select one item to inspect its properties.' : 'Select an image or a note to see its details here.'}</p></div> : <div className="details-body">
      <span className="eyebrow">{hasImageStack(item) ? 'IMAGE STACK' : item.customData?.muraNote ? 'NOTE CARD' : item.type.toUpperCase()}</span>
      {file && <div className="asset-preview"><img crossOrigin="anonymous" src={file.dataURL} alt={item.customData?.name || 'Selected reference'} /></div>}
      {item.type === 'image' ? <ImageName key={item.id} name={item.customData?.name || 'Untitled image'} busy={busy} rename={(name, restoreFocus) => rename(item.id, name, restoreFocus)} requested={renameTarget === item.id} opened={renameOpened} />
        : <h2>{callout ? 'Margin callout' : emptyStack ? 'Empty stack' : item.customData?.name || (item.customData?.muraNote ? 'Note' : item.type === 'text' ? 'Text' : 'Selected item')}</h2>}
      {item.type === 'text' && <p className="note-excerpt">{item.text}</p>}
      <dl>
        {file && <><dt>Original size</dt><dd>{item.customData?.sourceWidth && item.customData?.sourceHeight ? `${item.customData.sourceWidth} × ${item.customData.sourceHeight} px` : 'Not recorded'}</dd>
          <dt>Format</dt><dd>{file.mimeType.replace('image/', '').toUpperCase()}</dd><dt>Source quality</dt><dd className="quality">Original bytes retained</dd></>}
        <dt>Displayed size</dt><dd>{format(bounds ? bounds[2] - bounds[0] : item.width)} × {format(bounds ? bounds[3] - bounds[1] : item.height)} units</dd>
        <dt>Position</dt><dd>{format(bounds?.[0] ?? item.x)}, {format(bounds?.[1] ?? item.y)}</dd><dt>Rotation</dt><dd>{format(item.angle * 180 / Math.PI)}°</dd>
        {!emptyStack && <><dt>Opacity</dt><dd>{item.opacity}%</dd></>}
      </dl>
      {file?.mimeType === 'image/png' && <button className="details-copy" onClick={copy}>Copy original PNG</button>}
      {callout && <button className="details-copy" disabled={busy || callout.locked} title="Fit the bracket and pointer to the existing text fields" onClick={() => realignNote(callout.id)}>Realign callout</button>}
      {file && editImage && <button className="details-copy" disabled={busy} onClick={() => editImage(item.id)}>Edit with AI</button>}
      {visitGenerator && item.customData?.muraGenerationResult && <button className="details-copy" disabled={busy} title={keyNames('Visit the generator. Alt+Left returns to this view.')} onClick={() => visitGenerator(item.customData!.muraGenerationResult)}>Go to producing generator</button>}
      <div className="details-tip">{emptyStack ? 'Drag a board image near this stack, then release it in the tray above the outline to set the cover.' : file ? keyNames('Alt+click an image to pick its displayed size. Select other images and press Alt+R to fit them inside that size without stretching. Original resolution is unchanged.') : 'Double-click text to edit. Drag the item to arrange it on the board.'}</div>
      {extra}
      <details className="technical-details"><summary>Item identity</summary><code>{item.id}</code></details>
    </div>)}
    {!layerPanel && item?.type === 'image' && <div className="details-body" role="group" aria-label="File location">
      <button disabled={busy} onClick={() => copyLocation('path')}>{keyNames('Copy file path (Alt+C)')}</button>
      <button disabled={busy} onClick={() => copyLocation('uri')}>{keyNames('Copy file URI (Alt+Shift+C)')}</button>
    </div>}
  </aside>
}
function ImageName({ name, rename, busy, requested, opened }: { name: string; rename: (name: string, restoreFocus?: boolean) => boolean; busy: boolean; requested?: boolean; opened?: () => void }) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(name)
  const input = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const clickAway = useEffectEvent((event: Event) => {
    if (!form.current || !(event.target instanceof Node) || form.current.contains(event.target)) return
    if (!commit(false)) { event.preventDefault(); event.stopImmediatePropagation() }
    // Keep controls below the form in place between pointerdown and pointerup.
    else if (event.type === 'click') close(false)
  })
  useEffect(() => {
    if (!editing) return
    // Commit before canvas selection or a tab switch can unmount this image's form.
    document.addEventListener('pointerdown', clickAway, true)
    document.addEventListener('click', clickAway, true)
    return () => {
      document.removeEventListener('pointerdown', clickAway, true)
      document.removeEventListener('click', clickAway, true)
    }
  }, [editing])
  useEffect(() => {
    if (!requested || busy) return
    if (editing) focusName()
    else { setDraft(name); setEditing(true) }
    opened?.()
  }, [requested, busy])
  useEffect(() => { if (editing) focusName() }, [editing])
  function focusName() {
    const field = input.current
    if (!field) return
    field.focus()
    const dot = field.value.lastIndexOf('.')
    field.setSelectionRange(0, dot > 0 && dot < field.value.length - 1 ? dot : field.value.length)
  }
  function close(restoreFocus = true) { setEditing(false); if (restoreFocus) requestAnimationFrame(() => button.current?.focus()) }
  function commit(restoreFocus = true) {
    input.current?.setCustomValidity(draft.trim() ? '' : 'Enter an image name.')
    return !busy && !!input.current?.reportValidity() && rename(draft, restoreFocus)
  }
  if (!editing) return <h2><button ref={button} className="image-name" aria-label="Rename image" title="Rename image (F2)" disabled={busy}
    onClick={() => { setDraft(name); setEditing(true) }}><span>{name}</span><Icon name="edit" size={15} /></button></h2>
  return <form ref={form} className="image-name-form" onSubmit={event => {
    event.preventDefault(); if (commit()) close(false)
  }} onKeyDown={event => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close() }
  }}>
    <label>Image name<input ref={input} value={draft} required maxLength={255} disabled={busy} onChange={event => { event.target.setCustomValidity(''); setDraft(event.target.value) }} /></label>
    <p>Name on this board. The original file is unchanged.</p>
    <div><button type="button" disabled={busy} onClick={() => close()}>Cancel</button><button className="primary" disabled={busy || !draft.trim()}>Save name</button></div>
  </form>
}

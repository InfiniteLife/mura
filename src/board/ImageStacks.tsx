import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getCommonBounds } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { makeImageStack, setStackVersionNote, stackVersions, unstackImages, useStackVersion } from './imageStackActions'
import { useStackGestures } from './useStackGestures'
import { isStackCard, type StackCard } from './imageStackVersions'
import { stackActionsShift } from './stackActionsLayout'
import './imageStacks.css'

type Image = ExcalidrawImageElement
type API = ExcalidrawImperativeAPI
// Leave room for the page edges drawn above a stack cover.
const actionsTop = ([left, top, right]: readonly number[]) => top - Math.min(30, (right-left)*.11)
const nameOf = (item: StackCard) => item.type === 'rectangle' ? 'Empty stack' : typeof item.customData?.name === 'string' ? item.customData.name : 'Image'

// Three increasingly inset sheets: their upper edges rise toward the right.
// Draw just the exposed edges, so the board (not an opaque card) fills every gap.
function BookEdges({ width: w, height: h }: { width: number; height: number }) {
  const u = Math.min(w / 196, 1.7)
  return <svg className="stack-lines" width={w} height={h} aria-hidden="true">
    {[3, 2, 1].map(n => {
      const x = n * 5 * u, right = w - n * 5.7 * u, leftY = -n * 2.7 * u, rightY = -n * 5.7 * u, r = 1.9 * u
      return <path key={n} d={`M ${x} ${leftY + 3.2*u} L ${x} ${leftY+r} Q ${x} ${leftY} ${x+r} ${leftY} L ${right-r} ${rightY} Q ${right} ${rightY} ${right} ${rightY+r} L ${right} ${rightY + 5.6*u}`} />
    })}
    <path d={`M ${w-u} ${3*u} q ${4*u} 0 ${4*u} ${4*u} v ${Math.max(0,h-14*u)} q 0 ${3*u} ${-3*u} ${3*u}`}/>
    <rect x="0" y="0" width={w} height={h} rx={Math.min(6*u, h/2)} />
  </svg>
}

function Photo({ item, api, lazy }: { item: Image; api: API; lazy?: boolean }) {
  const file = item.fileId && api.getFiles()[item.fileId]
  if (!file) return <span className="stack-missing">Original unavailable</span>
  const c = item.crop
  return <span className="stack-photo" style={{ aspectRatio: `${item.width} / ${item.height}`, transform: `scale(${item.scale[0]},${item.scale[1]})` }}>
    <img draggable={false} alt={nameOf(item)} crossOrigin="anonymous" src={file.dataURL} loading={lazy ? 'lazy' : 'eager'} decoding="async" style={c && c.width > 0 && c.height > 0 ? {
      left: `${-100*c.x/c.width}%`, top: `${-100*c.y/c.height}%`, width: `${100*c.naturalWidth/c.width}%`, height: `${100*c.naturalHeight/c.height}%`,
    } : undefined}/>
  </span>
}

function VersionEntry({ item, api, busy, promote, saveNote }: { item: Image; api: API; busy: boolean; promote: () => void; saveNote: (text: string) => void }) {
  const note = typeof item.customData?.muraVersionNote === 'string' ? item.customData.muraVersionNote : ''
  const [edit, setEdit] = useState(false)
  return <div className="stack-entry">
    <div className="stack-version">
      <Photo api={api} item={item} lazy/>
      <button className="stack-use" aria-label={`Use as cover: ${nameOf(item)}`} disabled={busy} onClick={promote}>Use as cover</button>
    </div>
    <span className="stack-version-label">{nameOf(item)}</span>
    {edit ? <input aria-label="Version note" autoFocus defaultValue={note} maxLength={300} onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.currentTarget.value = note; e.currentTarget.blur() }
      if (e.key === 'Enter') e.currentTarget.blur()
    }} onBlur={e => { setEdit(false); if (!busy && e.currentTarget.value.trim() !== note) saveNote(e.currentTarget.value) }}/> :
      <button className={'stack-note'+(!note?' empty':'')} disabled={busy} title="Edit version note" onClick={() => setEdit(true)}>{note || 'Add note'}</button>}
  </div>
}

function Preview({ api, cover, candidate, cursor, page }: { api: API; cover: Image; candidate: Image; cursor: { x: number; y: number }; page: string }) {
  const s = api.getAppState(), z = s.zoom.value
  const [x1,y1,x2,y2] = getCommonBounds([cover])
  const l = (x1+s.scrollX)*z, t = (y1+s.scrollY)*z, r = (x2+s.scrollX)*z
  const bw = r-l, bh = (y2-y1)*z, w = Math.min(bw, s.width*.43), h = Math.min(bh, Math.max(32,s.height-62))
  const left = r+14+w <= s.width ? r+14 : l-14-w >= 0 ? l-14-w : s.width-w-5
  const top = Math.max(3, Math.min(s.height-h-33, t))
  const dx = Math.max(0, Math.min(bw-w, cursor.x-s.offsetLeft-l-w/2))
  const dy = Math.max(0, Math.min(bh-h, cursor.y-s.offsetTop-t-h/2))
  const fit = Math.min(cover.width/candidate.width, cover.height/candidate.height) * z
  const pw = candidate.width*fit, ph = candidate.height*fit
  return <div className="stack-peek" role="status" style={{ left, top, width: w }}>
    <div className="stack-peek-window" style={{ height: h }}><div style={{ position: 'absolute', left: (bw-pw)/2-dx, top: (bh-ph)/2-dy, width: pw, transform: `rotate(${cover.angle}rad)` }}><Photo api={api} item={candidate}/></div></div>
    <span>Preview {page} · {nameOf(candidate)}</span>
  </div>
}

export function ImageStacks({ api, host, selected, busy, error, reveal, revealed }: { api: API; host: HTMLElement; selected: readonly ExcalidrawElement[]; busy: boolean; error: (message: string) => void; reveal: string[] | null; revealed: () => void }) {
  const scene = useRef<HTMLDivElement>(null), actions = useRef<HTMLDivElement>(null), clearPanel = useRef<((s: AppState) => void) | null>(null), [covers, setCovers] = useState<StackCard[]>([]), [open, setOpen] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    let last: readonly ExcalidrawElement[] | undefined, list: StackCard[] = [], key = ''
    const sync: Parameters<API['onChange']>[0] = (elements, s) => {
      if (scene.current) {
        scene.current.style.transform = `translate(${s.scrollX*s.zoom.value}px,${s.scrollY*s.zoom.value}px) scale(${s.zoom.value})`
        scene.current.style.setProperty('--stack-ui-scale', String(1/s.zoom.value))
      }
      clearPanel.current?.(s)
      if (elements !== last) {
        list = elements.filter((e): e is StackCard => !e.isDeleted && isStackCard(e))
        last = elements
      }
      const next = list.map(e => e.id+':'+e.versionNonce).join(',')
      if (next !== key) { key = next; setCovers([...list]) }
    }
    sync(api.getSceneElements(), api.getAppState(), api.getFiles())
    return api.onChange(sync)
  }, [api])
  function toggleExpanded(ids: string[]) {
    setOpen(old => {
      const next = new Set(old), collapse = ids.every(id => old.has(id))
      for (const id of ids) { if (collapse) next.delete(id); else next.add(id) }
      return next
    })
  }
  const { peek, tray } = useStackGestures(api, host, covers, busy, error, id => toggleExpanded([id]))
  useEffect(() => {
    if (reveal && covers.some(e => reveal.includes(e.id))) {
      setOpen(old => new Set([...old, ...reveal])); revealed()
    }
  }, [reveal, covers])
  const chosen = selected.filter((e): e is StackCard => !e.locked && !e.customData?.muraMesh && (e.type === 'image' || isStackCard(e)))
  const stacks = chosen.filter(isStackCard)
  const expandable = stacks.filter(e => stackVersions(e).length > 0)
  const allOpen = expandable.length > 0 && expandable.every(e => open.has(e.id))
  const controls = chosen.length > 0 && chosen.length === selected.length && (!stacks.length || stacks.length === chosen.length)
  function act(action: () => void) {
    if (busy) return
    try { action(); host.querySelector<HTMLElement>('.excalidraw')?.focus() } catch (e) { error(String(e)) }
  }
  const cover = peek && covers.find((e): e is Image => e.type === 'image' && e.id === peek.id && chosen.some(sel => sel.id === e.id))
  const members = cover && [cover, ...stackVersions(cover)]
  const target = tray && covers.find(e => e.id === tray.id)
  const box = controls ? getCommonBounds(chosen) : null
  // The editor's properties panel floats above this overlay, so slide the actions out from under it.
  // Measure when the selection renders; panning and zooming then need no layout reads.
  useLayoutEffect(() => {
    const strip = actions.current, panel = host.querySelector('.App-menu__left')
    clearPanel.current = null
    if (!strip || !box || !panel) return
    const origin = host.getBoundingClientRect(), p = panel.getBoundingClientRect()
    const area = { left: p.left-origin.left, right: p.right-origin.left, top: p.top-origin.top, bottom: p.bottom-origin.top }
    const width = strip.offsetWidth, height = strip.offsetHeight
    clearPanel.current = s => {
      const shift = stackActionsShift({ x: box[0], right: box[2], y: actionsTop(box) }, { width, height }, s.zenModeEnabled ? null : area, s)
      strip.style.setProperty('--stack-actions-shift', `${shift}px`)
    }
    clearPanel.current(api.getAppState())
  })
  return <div className="stack-overlay">
    <div ref={scene} className="stack-scene">
      {covers.map(image => {
        const versions = stackVersions(image), pad = Math.min(3, image.width*.012), caption = Math.min(24, image.width*.14)
        const [left,,right,bottom] = getCommonBounds([image])
        return <div key={image.id} data-stack-id={image.id}>
          <div className="stack-frame" style={{ left: image.x-pad, top: image.y-pad, width: image.width+2*pad, height: image.height+2*pad+caption,
            transformOrigin: `${image.width/2+pad}px ${image.height/2+pad}px`, transform: `rotate(${image.angle}rad)` }}>
            <BookEdges width={image.width+2*pad} height={image.height+2*pad+caption}/>
            <span className="stack-count">{image.type === 'image' ? versions.length + 1 : 0}</span>
            <span className="stack-caption" style={{ height: caption }}>{nameOf(image)}</span>
          </div>
          {versions.length > 0 && open.has(image.id) && <div className="stack-versions" style={{ left: (left+right)/2, top: bottom+caption+12, width: image.width*.67 }}>
            {[...versions].reverse().map(item => <VersionEntry key={item.id} api={api} item={item} busy={busy || image.locked}
              promote={() => act(() => useStackVersion(api, image.id, item.id))} saveNote={text => act(() => setStackVersionNote(api, image.id, item.id, text))}/>)}
          </div>}
        </div>
      })}
      {box && !tray && <div ref={actions} className="stack-actions" role="group" aria-label="Image stack actions" style={{ left: box[0], top: actionsTop(box) }}>
        {!!stacks.length && <span>{stacks.length} selected</span>}
        {!stacks.length ? <button disabled={busy} onClick={() => act(() => makeImageStack(api, chosen.map(e => e.id)))}>Make stack</button> :
          <>{expandable.length > 0 && <button disabled={busy} title="Show or hide versions. You can also double-click a stack cover." onClick={() => toggleExpanded(expandable.map(e => e.id))}>{allOpen ? 'Collapse' : 'Expand'}{expandable.length > 1 ? ` ${expandable.length} stacks` : ''}</button>}
          {stacks.length === 1 && <button disabled={busy} onClick={() => act(() => unstackImages(api, stacks[0].id))}>{stacks[0].type === 'rectangle' ? 'Remove empty stack' : 'Unstack'}</button>}</>}
      </div>}
    </div>
    {tray && target && <div className={'stack-drop-tray'+(tray.hot?' hot':'')} style={{ left: tray.left, top: tray.top, width: tray.width }}>{target.type === 'rectangle' ? '+ Add first image' : `+ Add to ${nameOf(target)}`}</div>}
    {peek && cover && members?.[peek.index] && <Preview api={api} cover={cover} candidate={members[peek.index]} cursor={peek} page={`${peek.index+1} / ${members.length}`}/>}
  </div>
}

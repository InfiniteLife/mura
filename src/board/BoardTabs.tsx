import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProjectChange, ProjectDocument } from '../shared/project'
import { Icon } from './Icon'
import { TreeMenu } from './TreeMenu'
import { EntryDialog, type Editor } from './ProjectSidebar'

export function BoardTabs({ document, ids, activeId, draft, busy, error, open, close, edit, comfy, pdf }: {
  pdf: { tabs: { hash: string; name: string }[]; active: string | null; select: (hash: string | null) => void; close: (hash: string) => void }
  comfy: { active: boolean; select: () => void; leave: () => void; close: () => void } | null
  document: ProjectDocument | null; ids: string[]; activeId: string | null; draft: boolean; busy: boolean; error: string
  open: (id: string) => Promise<unknown>; close: (ids: string[]) => Promise<void>; edit: (change: ProjectChange) => Promise<boolean>
}) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; anchor: HTMLElement } | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const dismiss = useCallback(() => setMenu(null), [])
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => { strip.current?.querySelector('[aria-selected=true]')?.closest('.board-tab')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [activeId, comfy?.active, pdf.active])
  const byId = new Map(document?.project.boards.map(board => [board.id, board]))
  const boards = document ? ids.flatMap(id => { const board = byId.get(id); return board ? [board] : [] }) : draft ? [{ id: 'draft', name: 'Untitled board', folderId: null }] : []
  const target = boards.find(board => board.id === menu?.id)
  function showMenu(id: string, anchor: HTMLElement, x?: number, y?: number) {
    if (busy || comfy?.active) return
    const rect = anchor.getBoundingClientRect()
    setMenu({ id, anchor, x: x ?? rect.left, y: y ?? rect.bottom })
  }
  return <>
    <div ref={strip} className="board-tabs" role="tablist" aria-label="Boards" onScroll={dismiss}>
      {boards.map(board => <div key={board.id} className={`board-tab ${!pdf.active && !comfy?.active && (board.id === activeId || draft) ? 'active' : ''}`} role="presentation"
        onContextMenu={event => { event.preventDefault(); showMenu(board.id, event.currentTarget.querySelector('button')!, event.clientX, event.clientY) }}>
        <button role="tab" aria-selected={!pdf.active && !comfy?.active && (board.id === activeId || draft)} disabled={busy} onClick={() => { comfy?.leave(); pdf.select(null); if (document && board.id !== activeId) void open(board.id) }}
          onKeyDown={event => {
            if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); showMenu(board.id, event.currentTarget) }
          }}><Icon name="board" size={14} /><span>{board.name}</span></button>
        <button className="tab-close icon-button" aria-label={`Close board: ${board.name}`} title="Close board" disabled={busy} onClick={() => void close([board.id])}><Icon name="close" size={13} /></button>
      </div>)}
      {pdf.tabs.map(tab => <div key={tab.hash} className={'board-tab' + (pdf.active === tab.hash ? ' active' : '')}>
        <button role="tab" aria-selected={pdf.active === tab.hash} title={tab.name} onClick={() => { comfy?.leave(); pdf.select(tab.hash) }}>
          <span className="pdf-badge">PDF</span><span>{tab.name}</span></button>
        <button className="tab-close icon-button" aria-label={'Close PDF: ' + tab.name} onClick={() => pdf.close(tab.hash)}><Icon name="close" size={13}/></button>
      </div>)}
      {comfy && <div className={'board-tab comfy-tab' + (comfy.active ? ' active' : '')} role="presentation">
        <button role="tab" aria-selected={comfy.active} onClick={comfy.select}><Icon name="sparkle" size={14} /><span>ComfyUI</span></button>
        <button className="tab-close icon-button" aria-label="Close ComfyUI tab" title="Close editor tab (keeps the server running)" onClick={comfy.close}><Icon name="close" size={13} /></button>
      </div>}
    </div>
    <button className="tab-add icon-button" aria-label="New board tab" title={document ? 'New board' : 'Save the project to add boards'} disabled={busy || !document}
      onClick={() => setEditor({ type: 'board', mode: 'create', parent: byId.get(activeId || '')?.folderId ?? null })}><Icon name="plus" size={16} /></button>
    {menu && target && !busy && <TreeMenu {...menu} label={target.name} close={dismiss} actions={[
      ...(document ? [{ label: 'Rename', run: () => setEditor({ type: 'board', mode: 'rename', parent: target.folderId, entry: { ...target, kind: 'board', parent: target.folderId } }) }] : []),
      { label: 'Close', run: () => { void close([target.id]) } },
      ...(boards.length > 1 ? [
        { label: 'Close others', run: () => { void close(boards.filter(board => board.id !== target.id).map(board => board.id)) } },
      ] : []),
      { label: 'Close all', run: () => { void close(boards.map(board => board.id)) } },
    ]} />}
    {editor && document && <EntryDialog editor={editor} folders={document.project.folders} error={error} close={() => setEditor(null)} submit={async change => {
      const success = await edit(change); if (success) { setEditor(null); if (change.type === 'create-board') pdf.select(null) }; return success
    }} />}
  </>
}

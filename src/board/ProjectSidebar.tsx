import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import type { ProjectChange, ProjectDocument } from '../shared/project'
import { Icon } from './Icon'
import { TreeMenu } from './TreeMenu'

type Entry = { id: string; name: string; kind: 'board' | 'folder'; parent: string | null }
export type Editor = { type: 'board' | 'folder'; mode: 'create' | 'rename' | 'move'; entry?: Entry; parent: string | null }
export function ProjectSidebar({ document, busy, open, edit, openProject, saveAs, error, activeId }: {
  document: ProjectDocument | null; busy: boolean; open: (id: string) => Promise<unknown>
  edit: (change: ProjectChange) => Promise<boolean>; openProject: () => Promise<void>; saveAs?: () => Promise<void>; error: string; activeId: string | null
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set()), [folder, setFolder] = useState<string | null>(null)
  const [actions, setActions] = useState<{ entry: Entry | null; x: number; y: number; anchor: HTMLElement } | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null), [dropTarget, setDropTarget] = useState<string | null>(null)
  const dragged = useRef<Entry | null>(null)
  const closeMenu = useCallback(() => setActions(null), [])
  const project = document?.project
  useEffect(() => { setFolder(null); setCollapsed(new Set()); setActions(null); setEditor(null); dragged.current = null; setDropTarget(null) }, [project?.id])
  function begin(type: 'board' | 'folder') { setEditor({ type, mode: 'create', parent: folder }); setActions(null) }
  function showMenu(entry: Entry | null, anchor: HTMLElement, x?: number, y?: number) {
    if (!project || busy) return
    const rect = anchor.getBoundingClientRect()
    setActions({ entry, anchor, x: x ?? rect.left, y: y ?? rect.bottom })
  }
  function canDrop(parent: string | null) {
    const entry = dragged.current
    if (!project || busy || !entry || entry.parent === parent) return false
    if (entry.kind === 'folder') {
      for (let id = parent; id; id = project.folders.find(f => f.id === id)?.parentId ?? null) {
        if (id === entry.id) return false
      }
    }
    return true
  }
  function dragOver(event: DragEvent, parent: string | null) {
    event.stopPropagation()
    if (canDrop(parent)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropTarget(parent ?? 'root') }
    else { event.dataTransfer.dropEffect = 'none'; setDropTarget(null) }
  }
  async function drop(event: DragEvent, parent: string | null) {
    event.preventDefault(); event.stopPropagation(); setDropTarget(null)
    const entry = dragged.current
    if (!entry || !canDrop(parent)) return
    dragged.current = null
    if (await edit(entry.kind === 'board' ? { type: 'move-board', id: entry.id, folderId: parent } : { type: 'move-folder', id: entry.id, parentId: parent })) {
      setFolder(parent)
      setCollapsed(previous => { const next = new Set(previous); if (parent) next.delete(parent); return next })
    }
  }
  function row(entry: Entry, level: number) {
    const isFolder = entry.kind === 'folder', selected = isFolder ? folder === entry.id : activeId === entry.id
    return <li key={entry.id}>
      <div className={`tree-row ${selected ? 'selected' : ''} ${dropTarget === entry.id ? 'drop-target' : ''}`} style={{ paddingLeft: 14 + level * 16 }}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); showMenu(entry, event.currentTarget.querySelector('button')!, event.clientX, event.clientY) }}
        onKeyDown={event => {
          if (busy) return
          if (event.key === 'F2') { event.preventDefault(); event.stopPropagation(); setEditor({ type: entry.kind, mode: 'rename', entry, parent: entry.parent }) }
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); event.stopPropagation(); showMenu(entry, event.currentTarget.querySelector('button')!) }
        }}
        onDragOver={event => { if (isFolder) dragOver(event, entry.id); else { event.stopPropagation(); setDropTarget(null) } }}
        onDrop={event => { if (isFolder) void drop(event, entry.id); else event.stopPropagation() }}>
        <button className="tree-label" disabled={busy} draggable={!busy} onDragStart={event => {
          dragged.current = entry; setActions(null); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('application/x-mura-tree', entry.id)
        }} onDragEnd={() => { dragged.current = null; setDropTarget(null) }} aria-current={!isFolder && selected ? 'page' : undefined}
          aria-expanded={isFolder ? !collapsed.has(entry.id) : undefined} onClick={() => {
            setActions(null)
            if (isFolder) {
              setFolder(entry.id); setCollapsed(previous => { const next = new Set(previous); next.has(entry.id) ? next.delete(entry.id) : next.add(entry.id); return next })
            } else { setFolder(entry.parent); void open(entry.id) }
          }}>
          {isFolder && <span className={`disclosure ${collapsed.has(entry.id) ? '' : 'expanded'}`}><Icon name="chevron" size={12} /></span>}
          <Icon name={isFolder ? 'folder' : 'board'} size={16} /><span>{entry.name}</span>
        </button>
        <button className="row-action icon-button" disabled={busy} aria-label={`${isFolder ? 'Folder' : 'Board'} actions: ${entry.name}`} aria-haspopup="menu" aria-expanded={actions?.entry?.id === entry.id} onClick={event => showMenu(entry, event.currentTarget)}><Icon name="more" size={16} /></button>
      </div>
      {isFolder && !collapsed.has(entry.id) && tree(entry.id, level + 1)}
    </li>
  }
  function tree(parent: string | null, level = 0) {
    return <ul className="board-tree">
      {project?.folders.filter(f => f.parentId === parent).map(f => row({ ...f, kind: 'folder', parent: f.parentId }, level))}
      {project?.boards.filter(b => b.folderId === parent).map(b => row({ ...b, kind: 'board', parent: b.folderId }, level))}
    </ul>
  }
  return <>
    <nav className="project-sidebar" aria-label="Project boards">
      <div className="project-heading"><span className="project-avatar">{project?.name.slice(0, 1).toUpperCase() || 'M'}</span><div><strong className="subtitle" title={document?.root}>{project?.name || 'Your workspace'}</strong><small>{project ? `${project.boards.length} ${project.boards.length === 1 ? 'board' : 'boards'} / local project` : 'On this computer'}</small></div></div>
      <div className={`sidebar-heading ${dropTarget === 'root' ? 'drop-target' : ''}`} onDragOver={event => dragOver(event, null)} onDrop={event => void drop(event, null)}
        onContextMenu={event => { event.preventDefault(); showMenu(null, event.currentTarget.querySelector('button')!, event.clientX, event.clientY) }}>
        <button onClick={() => setFolder(null)} title="Project root - drop boards or folders here" className={folder === null ? 'active' : ''}>BOARDS</button><div>
        <button className="icon-button" disabled={!project || busy} aria-label="New folder" title="New folder" onClick={() => begin('folder')}><Icon name="folder" size={15} /></button>
        <button className="icon-button" disabled={!project || busy} aria-label="New board" title="New board" onClick={() => begin('board')}><Icon name="plus" size={17} /></button>
      </div></div>
      <div className="tree-scroll" onScroll={closeMenu} onDragOver={event => dragOver(event, null)} onDrop={event => void drop(event, null)}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null) }}
        onContextMenu={event => { event.preventDefault(); showMenu(null, event.currentTarget, event.clientX, event.clientY) }}>
        {project ? tree(null) : <div className="sidebar-empty">
          {saveAs && <>
            <h2>Save locally</h2>
            <p>Choose an empty folder to turn on autosave and organize more boards.</p>
            <button disabled={busy} onClick={() => void saveAs()}>Choose project folder</button>
          </>}
          <button disabled={busy} onClick={() => void openProject()}>Open existing project</button>
        </div>}</div>
      <div className="sidebar-foot"><span className={`local-dot ${project ? '' : 'unsaved'}`} />{project ? 'Stored on your computer' : 'Not saved to a project'}<span>{project ? 'Originals preserved' : 'Autosave is off'}</span></div>
    </nav>
    {actions && !busy && <TreeMenu {...actions} label={actions.entry?.name ?? 'Project root'} close={closeMenu} actions={[
      ...(actions.entry ? [
        { label: 'Rename', run: () => setEditor({ type: actions.entry!.kind, mode: 'rename', entry: actions.entry!, parent: actions.entry!.parent }) },
        { label: 'Move to folder', run: () => setEditor({ type: actions.entry!.kind, mode: 'move', entry: actions.entry!, parent: actions.entry!.parent }) },
      ] : []),
      ...(!actions.entry || actions.entry.kind === 'folder' ? [
        { label: 'New board', run: () => setEditor({ type: 'board', mode: 'create', parent: actions.entry?.id ?? null }) },
        { label: 'New folder', run: () => setEditor({ type: 'folder', mode: 'create', parent: actions.entry?.id ?? null }) },
      ] : [{ label: 'Open board', run: () => { void open(actions.entry!.id) } }]),
    ]} />}
    {editor && project && <EntryDialog editor={editor} folders={project.folders} error={error} close={() => setEditor(null)} submit={async change => {
      const success = await edit(change)
      if (success) { setEditor(null); setCollapsed(new Set()) }
      return success
    }} />}
  </>
}

export function EntryDialog({ editor, folders, close, submit, error }: { editor: Editor; folders: ProjectDocument['project']['folders']; close: () => void; submit: (change: ProjectChange) => Promise<boolean>; error: string }) {
  const dialog = useRef<HTMLDialogElement>(null), [name, setName] = useState(editor.entry?.name || ''), [parent, setParent] = useState(editor.parent || ''), [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  const title = `${editor.mode === 'create' ? 'New' : editor.mode === 'rename' ? 'Rename' : 'Move'} ${editor.type}`
  function path(id: string): string { const folder = folders.find(f => f.id === id)!; return folder.parentId ? `${path(folder.parentId)} / ${folder.name}` : folder.name }
  function eligible(id: string): boolean { const folder = folders.find(f => f.id === id)!; return id !== editor.entry?.id && (!folder.parentId || eligible(folder.parentId)) }
  return <dialog ref={dialog} className="entry-dialog" aria-label={title} onCancel={event => { if (pending) event.preventDefault(); else close() }}>
    <form onSubmit={async event => {
      event.preventDefault(); setPending(true)
      try {
        const id = editor.entry?.id || '', location = parent || null
        const change: ProjectChange = editor.mode === 'rename' ? { type: editor.type === 'board' ? 'rename-board' : 'rename-folder', id, name }
          : editor.mode === 'move' ? editor.type === 'board' ? { type: 'move-board', id, folderId: location } : { type: 'move-folder', id, parentId: location }
          : editor.type === 'board' ? { type: 'create-board', name, folderId: location } : { type: 'create-folder', name, parentId: location }
        setFailed(!await submit(change))
      } finally { setPending(false) }
    }}>
      <span className="eyebrow">ORGANIZE YOUR WORKSPACE</span><h2>{title}</h2>
      {failed && <p role="alert" className="entry-error">{error || 'Could not apply this change. Try again.'}</p>}
      {editor.mode !== 'move' && <label>Name<input autoFocus required maxLength={100} value={name} onChange={event => setName(event.target.value)} placeholder={editor.type === 'folder' ? 'e.g. Characters' : 'e.g. Hero references'} /></label>}
      {editor.mode !== 'rename' && <label>Location<select aria-label="Location" value={parent} onChange={event => setParent(event.target.value)}><option value="">Project root</option>{folders.filter(f => editor.type !== 'folder' || eligible(f.id)).map(f => <option key={f.id} value={f.id}>{path(f.id)}</option>)}</select></label>}
      <div className="dialog-actions"><button type="button" disabled={pending} onClick={close}>Cancel</button><button className="primary" disabled={pending || (editor.mode !== 'move' && !name.trim())}>Apply</button></div>
    </form>
  </dialog>
}

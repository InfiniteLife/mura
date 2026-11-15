import { useEffect, useRef, useState } from 'react'
import type { ProjectChange, ProjectDocument } from '../shared/project'
import { Icon } from './Icon'

type Entry = { id: string; name: string; kind: 'board' | 'folder'; parent: string | null }
type Editor = { type: 'board' | 'folder'; mode: 'create' | 'rename' | 'move'; entry?: Entry; parent: string | null }
export function ProjectSidebar({ document, busy, open, edit, saveAs }: {
  document: ProjectDocument | null; busy: boolean; open: (id: string) => Promise<void>
  edit: (change: ProjectChange) => Promise<void>; saveAs: () => Promise<void>
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set()), [folder, setFolder] = useState<string | null>(null)
  const [actions, setActions] = useState<string | null>(null), [editor, setEditor] = useState<Editor | null>(null)
  const project = document?.project
  useEffect(() => { setFolder(null); setCollapsed(new Set()); setActions(null); setEditor(null) }, [project?.id])
  function begin(type: 'board' | 'folder') { setEditor({ type, mode: 'create', parent: folder }); setActions(null) }
  function row(entry: Entry, level: number) {
    const isFolder = entry.kind === 'folder', selected = isFolder ? folder === entry.id : document?.boardId === entry.id
    return <li key={entry.id}>
      <div className={`tree-row ${selected ? 'selected' : ''}`} style={{ paddingLeft: 14 + level * 16 }}>
        <button className="tree-label" disabled={busy} aria-current={!isFolder && selected ? 'page' : undefined}
          aria-expanded={isFolder ? !collapsed.has(entry.id) : undefined} onClick={() => {
            setActions(null)
            if (isFolder) {
              setFolder(entry.id); setCollapsed(previous => { const next = new Set(previous); next.has(entry.id) ? next.delete(entry.id) : next.add(entry.id); return next })
            } else { setFolder(entry.parent); void open(entry.id) }
          }}>
          {isFolder && <span className={`disclosure ${collapsed.has(entry.id) ? '' : 'expanded'}`}><Icon name="chevron" size={12} /></span>}
          <Icon name={isFolder ? 'folder' : 'board'} size={16} /><span>{entry.name}</span>
        </button>
        <button className="row-action icon-button" disabled={busy} aria-label={`${isFolder ? 'Folder' : 'Board'} actions: ${entry.name}`} aria-expanded={actions === entry.id} onClick={() => setActions(actions === entry.id ? null : entry.id)}><Icon name="more" size={16} /></button>
      </div>
      {actions === entry.id && <div className="tree-actions">
        <button onClick={() => { setEditor({ type: entry.kind, mode: 'rename', entry, parent: entry.parent }); setActions(null) }}>Rename</button>
        <button onClick={() => { setEditor({ type: entry.kind, mode: 'move', entry, parent: entry.parent }); setActions(null) }}>Move to folder</button>
      </div>}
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
      <div className="project-heading"><span className="project-avatar">{project?.name.slice(0, 1).toUpperCase() || 'M'}</span><div><strong className="subtitle" title={document?.root}>{project?.name || 'Your workspace'}</strong><small>{project ? `${project.boards.length} ${project.boards.length === 1 ? 'board' : 'boards'} / local project` : 'A place for your next idea'}</small></div></div>
      <div className="sidebar-heading"><button onClick={() => setFolder(null)} className={folder === null ? 'active' : ''}>BOARDS</button><div>
        <button className="icon-button" disabled={!project || busy} aria-label="New folder" title="New folder" onClick={() => begin('folder')}><Icon name="folder" size={15} /></button>
        <button className="icon-button" disabled={!project || busy} aria-label="New board" title="New board" onClick={() => begin('board')}><Icon name="plus" size={17} /></button>
      </div></div>
      <div className="tree-scroll">{project ? tree(null) : <div className="sidebar-empty"><Icon name="board" size={28} /><h2>Start with a board.</h2><p>Collect references, leave notes, and give your ideas room.</p><button disabled={busy} onClick={() => void saveAs()}>Choose project folder</button></div>}</div>
      <div className="sidebar-foot"><span className={`local-dot ${project ? '' : 'unsaved'}`} />{project ? 'Stored on your computer' : 'Not saved to a project'}<span>{project ? 'Originals preserved' : 'Choose a folder to enable autosave'}</span></div>
    </nav>
    {editor && project && <EntryDialog editor={editor} folders={project.folders} close={() => setEditor(null)} submit={async change => {
      await edit(change); setEditor(null); setCollapsed(new Set())
    }} />}
  </>
}

function EntryDialog({ editor, folders, close, submit }: { editor: Editor; folders: ProjectDocument['project']['folders']; close: () => void; submit: (change: ProjectChange) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null), [name, setName] = useState(editor.entry?.name || ''), [parent, setParent] = useState(editor.parent || ''), [pending, setPending] = useState(false)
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
        await submit(change)
      } finally { setPending(false) }
    }}>
      <span className="eyebrow">ORGANIZE YOUR WORKSPACE</span><h2>{title}</h2>
      {editor.mode !== 'move' && <label>Name<input autoFocus required maxLength={100} value={name} onChange={event => setName(event.target.value)} placeholder={editor.type === 'folder' ? 'e.g. Characters' : 'e.g. Hero references'} /></label>}
      {editor.mode !== 'rename' && <label>Location<select aria-label="Location" value={parent} onChange={event => setParent(event.target.value)}><option value="">Project root</option>{folders.filter(f => editor.type !== 'folder' || eligible(f.id)).map(f => <option key={f.id} value={f.id}>{path(f.id)}</option>)}</select></label>}
      <div className="dialog-actions"><button type="button" disabled={pending} onClick={close}>Cancel</button><button className="primary" disabled={pending || (editor.mode !== 'move' && !name.trim())}>Apply</button></div>
    </form>
  </dialog>
}

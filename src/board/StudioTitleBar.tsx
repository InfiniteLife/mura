import { useRef, type ReactNode } from 'react'
import type { useProject } from './useProject'
import { ComfyConnection } from './ComfyConnection'
import { Icon } from './Icon'
import { keyNames } from './platform'
import nib from '../../resources/brand/nib.svg'

export function StudioTitleBar({ workspace, ready, generationEnabled, tripoEnabled, connections, settings, children }: {
  workspace: ReturnType<typeof useProject>; ready: boolean; generationEnabled: boolean; settings: () => void; children: ReactNode
  tripoEnabled: boolean; connections: () => void
}) {
  const menu = useRef<HTMLDivElement>(null), { project, busy, saveStatus } = workspace
  const canSave = ready && !busy && !workspace.closed
  const action = (run: () => Promise<void>) => { menu.current?.hidePopover(); void run() }
  const saveLabel = !project ? 'Save project' : saveStatus === 'Unsaved changes' ? 'Unsaved' : saveStatus
  return <div className="studio-titlebar">
    <img className="studio-mark" src={nib} alt="Mura" title="Mura" draggable={false} />
    <button className="project-switcher" popoverTarget="project-commands" aria-label="Project menu" title={project?.project.name || 'Project menu'}>
      <span>{project?.project.name || 'Workspace'}</span><Icon name="chevron" size={12} />
    </button>
    <div id="project-commands" className="project-commands" ref={menu} popover="auto" aria-label="Project commands">
      <button disabled={busy} onClick={() => action(workspace.open)}>Open project</button>
      {project && <button disabled={!canSave} onClick={() => action(workspace.saveAs)}>Copy board as project...</button>}
      <button disabled={busy} onClick={() => action(workspace.openOld)}>Open old snapshot</button>
    </div>
    {children}
    <div className="project-controls">
      <button className="save-button" aria-label={project ? 'Save' : 'Save project as...'} disabled={!canSave}
        title={project ? saveStatus + keyNames(' · Save now (Ctrl+S)') : 'Choose a project folder to enable autosave'}
        onClick={() => void workspace.save()}><Icon name={project && saveStatus === 'Saved' ? 'check' : 'save'} size={15} /><span>{saveLabel}</span></button>
      {generationEnabled ? <ComfyConnection open={connections} /> : tripoEnabled &&
        <button aria-label="Open AI connections" aria-haspopup="dialog" onClick={connections}>AI connections</button>}
      <button className="icon-button" aria-label="Settings" title="Settings" disabled={busy} onClick={settings}><Icon name="settings" size={17} /></button>
    </div>
  </div>
}

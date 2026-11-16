import { useEffect, useRef, useState } from 'react'
import type { SavedWorkflow, WorkflowSummary } from '../shared/generation'

const labels = { ready: 'Ready', 'missing-models': 'Needs models', incompatible: 'Needs setup', unchecked: 'Not checked' }
export function WorkflowLibraryPicker({ workflow, disabled, revision, choose }: {
  workflow?: SavedWorkflow; disabled: boolean; revision: number; choose: (workflow: SavedWorkflow) => void
}) {
  const [entries, setEntries] = useState<WorkflowSummary[]>([]), [error, setError] = useState('')
  const [checking, setChecking] = useState(false), [selecting, setSelecting] = useState(false), [refresh, setRefresh] = useState(0)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => window.desktop.onComfyStatusChanged(status => { if (status.state === 'ready') setRefresh(n => n + 1) }), [])
  useEffect(() => {
    let current = true; setChecking(true)
    void window.desktop.listGenerationWorkflows().then(result => { if (current) { setEntries(result.entries); setError('') } })
      .catch(error => { if (current) { setEntries([]); setError(String(error)) } }).finally(() => { if (current) setChecking(false) })
    return () => { current = false }
  }, [revision, refresh])
  const selected = entries.find(entry => entry.id === workflow?.libraryId)
  return <div className="workflow-library">
    <label>Workflow<select aria-label="Workflow" disabled={disabled || selecting} value={selected?.id || ''} onChange={event => {
      const id = event.target.value
      if (!id) return
      setSelecting(true); setError('')
      void window.desktop.loadGenerationWorkflow(id).then(value => { if (alive.current) choose(value) })
        .catch(error => { if (alive.current) setError(String(error)) }).finally(() => { if (alive.current) setSelecting(false) })
    }}><option value="">{workflow ? `Current: ${workflow.name}` : 'Choose a workflow'}</option>
      {entries.map(entry => <option key={entry.id} value={entry.id}>{entry.name} ({labels[entry.readiness.state]})</option>)}
    </select></label>
    {selected && <div className="workflow-summary"><span className={`workflow-badge ${selected.readiness.state}`}>{labels[selected.readiness.state]}</span>
      <p>{selected.description}</p><p>{selected.readiness.message}</p></div>}
    <button className="generation-connection-settings" disabled={checking || disabled} onClick={() => setRefresh(n => n + 1)}>{checking ? 'Checking availability...' : 'Refresh workflows'}</button>
    {error && <p className="entry-error" role="alert">{error}</p>}
  </div>
}

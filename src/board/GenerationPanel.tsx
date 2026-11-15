import { useEffect, useRef, useState } from 'react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { validateGenerationConfig, type GenerationConfig, type GenerationJob, type WorkflowImport } from '../shared/generation'
import { configureGenerator, disconnectGeneration } from './generationElements'
import { GenerationSettingsDialog } from './GenerationSettingsDialog'
import { mergeChosenWorkflow } from './generationGraph'

interface PanelProps {
  api: ExcalidrawImperativeAPI; item: ExcalidrawElement; job?: GenerationJob; busy: boolean
  run: (id: string) => void; cancel: (job: GenerationJob) => void; importResult: (job: GenerationJob) => void
}
export function GenerationPanel(props: PanelProps) {
  let config: GenerationConfig
  try { config = validateGenerationConfig(props.item.customData?.muraGenerator) }
  catch (error) { return <div className="details-body" role="alert">{String(error)}</div> }
  return <GenerationPanelBody {...props} config={config} />
}
function GenerationPanelBody({ api, item, job, busy, run, cancel, importResult, config }: PanelProps & { config: GenerationConfig }) {
  const [connectionSettings, setConnectionSettings] = useState(false), [inspection, setInspection] = useState<WorkflowImport | null>(null)
  const [error, setError] = useState(''), [loading, setLoading] = useState(false), [inputsVersion, setInputsVersion] = useState(0)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const workflow = config.workflow
  useEffect(() => {
    let alive = true
    setInspection(null)
    if (workflow && config.provider === 'comfyui') {
      setLoading(true)
      void window.desktop.inspectGenerationWorkflow(workflow.graph, workflow.name).then(value => { if (alive) { setInspection(value); setError('') } })
        .catch(error => { if (alive) setError(String(error)) }).finally(() => { if (alive) setLoading(false) })
    }
    return () => { alive = false }
  }, [item.id, workflow?.name, config.provider, connectionSettings])
  useEffect(() => {
    let key = ''
    return api.onChange(elements => {
      const next = elements.filter(e => e.type === 'arrow' && e.customData?.muraLink === 'generation' && e.endBinding?.elementId === item.id).map(e => `${e.id}:${e.version}`).join('|')
      if (next !== key) { key = next; setInputsVersion(n => n + 1) }
    })
  }, [api, item.id])
  const update = (next: GenerationConfig) => { try { configureGenerator(api, item.id, validateGenerationConfig(next)); setError('') } catch (error) { setError(String(error)) } }
  const elements = api.getSceneElements(), links = elements.filter(e => e.type === 'arrow' && e.customData?.muraLink === 'generation' && e.endBinding?.elementId === item.id)
  const bound = (nodeId: string, input: string) => workflow?.promptInput?.nodeId === nodeId && workflow.promptInput.input === input || workflow?.imageInputs.some(b => b.nodeId === nodeId && b.input === input)
  return <div className="details-body generation-details" role="region" aria-label="Generation settings" data-input-version={inputsVersion}>
    <span className="eyebrow">GENERATION NODE</span><h2>Make something new</h2>
    <label>Provider<select aria-label="Provider" value={config.provider} disabled={busy || job?.status === 'running'} onChange={event => update({ ...config, provider: event.target.value as GenerationConfig['provider'] })}><option value="codex">Codex</option><option value="comfyui">ComfyUI</option></select></label>
    <button className="generation-connection-settings" onClick={() => setConnectionSettings(true)}>AI connections...</button>
    {connectionSettings && <GenerationSettingsDialog close={() => setConnectionSettings(false)} />}
    <label>Additional prompt<textarea aria-label="Additional prompt" rows={4} value={config.prompt} disabled={busy} placeholder="Or connect text directly from your board" onChange={event => update({ ...config, prompt: event.target.value })} /></label>
    <section className="generation-inputs"><h3>Connected inputs</h3>
      {!links.length && <p>Select text, a note, or an image and drag its + handle onto this node.</p>}
      {links.map(link => {
        const source = link.type === 'arrow' ? elements.find(e => e.id === link.startBinding?.elementId) : undefined
        const label = source?.type === 'text' ? source.text : source?.customData?.name || (source?.customData?.muraNote ? 'Note' : source?.type === 'image' ? 'Image' : 'Missing input')
        return <div className="generation-input-row" key={link.id}><span title={label}>{label}</span><button disabled={busy} aria-label={`Disconnect ${label}`} onClick={() => disconnectGeneration(api, link.id)}>Remove</button></div>
      })}
      {links.length > 0 && <p>Text is combined in connection order. Images fill the workflow image slots in that same order.</p>}
    </section>
    {config.provider === 'comfyui' && <section><h3>Workflow</h3><button className="details-copy" disabled={busy || loading} onClick={async () => {
      setLoading(true); setError('')
      try {
        const chosen = await window.desktop.chooseGenerationWorkflow()
        if (chosen && active.current) {
          const current = mergeChosenWorkflow(api.getSceneElements(), item.id, chosen)
          if (!current) return
          setInspection(chosen)
          update(current)
        }
      } catch (error) { setError(String(error)) } finally { setLoading(false) }
    }}>{loading ? 'Checking workflow...' : workflow?.name || 'Choose API workflow...'}</button>
      <p>ComfyUI: export the workflow in API format. Custom node editors stay in ComfyUI; editable values appear below.</p>
      {workflow && inspection && <>
        <label>Connected text goes to<select value={workflow.promptInput ? JSON.stringify([workflow.promptInput.nodeId, workflow.promptInput.input]) : ''} disabled={busy} onChange={event => {
          const value = event.target.value ? JSON.parse(event.target.value) as string[] : null
          update({ ...config, workflow: { ...workflow, promptInput: value ? { nodeId: value[0], input: value[1] } : undefined } })
        }}><option value="">No text input</option>{inspection.inputs.filter(f => f.kind === 'text').map(f => <option key={`${f.nodeId}:${f.input}`} value={JSON.stringify([f.nodeId, f.input])}>{f.title}</option>)}</select></label>
        {inspection.inputs.filter(f => f.kind === 'image').map(field => <label className="generation-check" key={`${field.nodeId}:${field.input}`}><input type="checkbox" disabled={busy} checked={workflow.imageInputs.some(b => b.nodeId === field.nodeId && b.input === field.input)} onChange={event => update({ ...config, workflow: { ...workflow,
          imageInputs: event.target.checked ? [...workflow.imageInputs, { nodeId: field.nodeId, input: field.input }] : workflow.imageInputs.filter(b => b.nodeId !== field.nodeId || b.input !== field.input) } })} />Image input: {field.title}</label>)}
        <details className="workflow-parameters"><summary>Workflow settings</summary>{inspection.parameters.filter(f => !bound(f.nodeId, f.input)).map(field => {
          const value = workflow.graph[field.nodeId]?.inputs[field.input]
          const change = (value: unknown) => { const graph = structuredClone(workflow.graph); graph[field.nodeId].inputs[field.input] = value; update({ ...config, workflow: { ...workflow, graph } }) }
          return <label key={`${field.nodeId}:${field.input}`}>{field.title}{field.kind === 'choice' ? <select disabled={busy} value={String(value)} onChange={event => change(field.choices?.find(v => String(v) === event.target.value))}>{field.choices?.map(v => <option key={String(v)} value={String(v)}>{v}</option>)}</select>
            : field.kind === 'boolean' ? <input disabled={busy} type="checkbox" checked={!!value} onChange={event => change(event.target.checked)} />
            : <input disabled={busy} type={field.kind === 'number' ? 'number' : 'text'} min={field.min} max={field.max} step={field.step ?? 'any'} value={String(value ?? '')} onChange={event => { if (field.kind !== 'number' || Number.isFinite(event.target.valueAsNumber)) change(field.kind === 'number' ? event.target.valueAsNumber : event.target.value) }} />}</label>
        })}</details>
      </>}
    </section>}
    {(error || job?.error) && <p className="entry-error" role="alert">{error || job?.error}</p>}
    {job && <p className="generation-job-message">{job.message}</p>}
    {job?.status === 'running' && <progress aria-label="Generation progress" max={1} value={job.progress} />}
    <button className="primary details-copy" disabled={busy} onClick={() => job?.status === 'running' ? cancel(job) : run(item.id)}>{job?.status === 'running' ? 'Cancel generation' : 'Generate image'}</button>
    {job?.status === 'completed' && <button className="details-copy" disabled={busy} onClick={() => importResult(job)}>Add waiting results</button>}
    <div className="details-tip">Only Generate sends inputs. Changing settings never starts a run. Results are original images saved on this board, ready to connect again.</div>
  </div>
}

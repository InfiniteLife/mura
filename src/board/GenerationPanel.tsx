import { useEffect, useRef, useState } from 'react'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { validateGenerationConfig, type GenerationConfig, type GenerationJob, type WorkflowImport, type SavedWorkflow } from '../shared/generation'
import { configureGenerator, disconnectGeneration } from './generationElements'
import { mergeChosenWorkflow } from './generationGraph'
import { WorkflowLibraryPicker } from './WorkflowLibraryPicker'
import { useComfyStatus } from './useComfyStatus'
import { inputAssignments, moveInput, rememberEditingConfig } from './generationEditing'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import { defaultTripoConfig } from '../shared/tripoCatalog'
import { studioOperations } from '../shared/tripoStudioSteps'
import { insertTripoNode } from './tripo/elements'
import { TripoImageSettings } from './tripo/TripoImageSettings'
import { TripoHistory } from './tripo/TripoPanel'
import type { TripoActions } from './tripo/useTripo'

interface PanelProps {
  api: ExcalidrawImperativeAPI; item: ExcalidrawElement; job?: GenerationJob; busy: boolean; commandBusy: boolean
  run: (id: string) => void; cancel: (job: GenerationJob) => void; importResult: (job: GenerationJob) => void
  focusPrompt?: boolean; promptFocused?: () => void
  tripo: TripoActions; tripoEnabled: boolean; generationEnabled: boolean; settings: () => void
  connections: (provider: GenerationConfig['provider']) => void; connectionsOpen: boolean
}
export function GenerationPanel(props: PanelProps) {
  let config: GenerationConfig
  try { config = validateGenerationConfig(props.item.customData?.muraGenerator) }
  catch (error) { return <div className="details-body" role="alert">{String(error)}</div> }
  return <GenerationPanelBody {...props} config={config} />
}
function GenerationPanelBody({ api, item, job, busy, commandBusy, run, cancel, importResult, config, focusPrompt, promptFocused, tripo, tripoEnabled, generationEnabled, settings, connections, connectionsOpen }: PanelProps & { config: GenerationConfig }) {
  const prompt = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (focusPrompt) { prompt.current?.focus(); promptFocused?.() } }, [focusPrompt])
  const [inspection, setInspection] = useState<WorkflowImport | null>(null)
  const [error, setError] = useState(''), [loading, setLoading] = useState(false), [inputsVersion, setInputsVersion] = useState(0)
  const [libraryRevision, setLibraryRevision] = useState(0), [inspectionRevision, setInspectionRevision] = useState(0), [workflowName, setWorkflowName] = useState('')
  const comfyStatus = useComfyStatus(generationEnabled), comfyReady = comfyStatus?.state === 'ready'
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  const workflow = config.workflow
  useEffect(() => { setWorkflowName(workflow?.name || '') }, [workflow?.name])
  useEffect(() => {
    if (comfyStatus?.state === 'ready') setInspectionRevision(n => n + 1)
  }, [comfyStatus])
  useEffect(() => {
    let alive = true
    setInspection(null)
    if (workflow && config.provider === 'comfyui' && comfyReady) {
      setLoading(true)
      void window.desktop.inspectGenerationWorkflow(workflow.graph, workflow.name).then(value => { if (alive) { setInspection(value); setError('') } })
        .catch(error => { if (alive) setError(String(error)) }).finally(() => { if (alive) setLoading(false) })
    } else setLoading(false)
    return () => { alive = false }
  }, [item.id, workflow?.name, workflow?.libraryId, config.provider, connectionsOpen, inspectionRevision, comfyReady])
  useEffect(() => {
    let key = ''
    return api.onChange(elements => {
      const next = elements.filter(e => e.type === 'arrow' && e.customData?.muraLink === 'generation' && e.endBinding?.elementId === item.id).map(e => `${e.id}:${e.version}`).join('|')
      if (next !== key) { key = next; setInputsVersion(n => n + 1) }
    })
  }, [api, item.id])
  const update = (next: GenerationConfig) => { try {
    configureGenerator(api, item.id, validateGenerationConfig(next))
    if ((next.provider !== config.provider || next.workflow !== config.workflow || next.tripo !== config.tripo) && inputAssignments(api.getSceneElements(), item.id).some(a => a.kind === 'image')) rememberEditingConfig(next)
    setError('')
  } catch (error) { setError(String(error)) } }
  const chooseWorkflow = (chosen: SavedWorkflow) => {
    if (!active.current) return
    const live = api.getSceneElements().find(element => element.id === item.id && !element.isDeleted)
    if (!live?.customData?.muraGenerator) return
    update({ ...validateGenerationConfig(live.customData.muraGenerator), workflow: chosen })
    setInspectionRevision(n => n + 1)
  }
  async function saveWorkflow(replace = false) {
    if (!workflow) return
    setLoading(true); setError('')
    try {
      const saved = await window.desktop.saveGenerationWorkflow(workflowName, workflow, replace ? workflow.libraryId : undefined)
      if (active.current) {
        // Save only labels/identity back to the latest graph; do not undo edits made while saving.
        const live = api.getSceneElements().find(element => element.id === item.id && !element.isDeleted)
        if (live?.customData?.muraGenerator) {
          const current = validateGenerationConfig(live.customData.muraGenerator)
          if (current.workflow) update({ ...current, workflow: { ...current.workflow, name: saved.name, libraryId: saved.id } })
        }
        setLibraryRevision(n => n + 1)
      }
    } catch (error) { if (active.current) setError(String(error)) } finally { if (active.current) setLoading(false) }
  }
  const elements = api.getSceneElements(), inputs = inputAssignments(elements, item.id)
  const images = inputs.filter(i => i.kind === 'image'), hasImages = images.length > 0
  const tripoRuns = tripo.runs.filter(r => r.generatorId === item.id), tripoRunning = tripoRuns.find(r => r.status === 'running')
  const usingTripo = config.provider === 'tripo', providerEnabled = usingTripo ? tripoEnabled : generationEnabled
  const changingProvider = commandBusy || job?.status === 'running' || !!tripoRunning
  const bound = (nodeId: string, input: string) => workflow?.promptInput?.nodeId === nodeId && workflow.promptInput.input === input || workflow?.imageInputs.some(b => b.nodeId === nodeId && b.input === input)
  return <div className="details-body generation-details" role="region" aria-label="Generation settings" data-input-version={inputsVersion}>
    <span className="eyebrow">GENERATION NODE</span><h2>Make something new</h2>
    <label>Provider<select aria-label="Provider" value={config.provider} disabled={changingProvider} onChange={event => {
      const provider = event.target.value as GenerationConfig['provider']
      update({ ...config, provider, ...(provider === 'tripo' && !config.tripo ? { tripo: defaultTripoConfig(hasImages ? 'image-to-image' : 'text-to-image') } : {}) })
    }}><option value="codex">Codex</option><option value="comfyui">ComfyUI</option><option value="tripo">Tripo (developer API)</option></select></label>
    <button className="generation-connection-settings" aria-haspopup="dialog" onClick={() => connections(config.provider)}>AI connections...</button>
    {!providerEnabled && <p>This provider is off. Its settings and connections are preserved. <button onClick={settings}>Open settings</button> to enable {usingTripo ? 'Tripo' : 'Image generation'}.</p>}
    {usingTripo && providerEnabled && <>
      {!tripo.apiReady && <p role="status">No Tripo API key configured. Studio MCP cannot generate or edit images with a prompt. Choose Codex or an image workflow in ComfyUI to use your prompt.</p>}
      <details className="tripo-options" open={!tripo.apiReady || undefined}>
        <summary>Tripo Studio MCP image steps</summary>
        <p>Add a separate step using one image, not the prompt. This node stays unchanged. Nothing runs yet.</p>
        {images.length !== 1 ? <p>Connect exactly one image for turnaround, upscale or split.</p> :
          studioOperations.filter(op => op.output === 'image').map(op =>
            <button key={op.id} className="details-copy" disabled={busy || changingProvider} onClick={() => {
              insertTripoNode(api, { version: 1, config: defaultTripoConfig(op.id), prompt: '',
                inputs: [{ role: 'image', elementId: images[0].source!.id }] },
              { x: item.x + item.width / 2, y: item.y + item.height + 86 })
            }}>{op.label}</button>)}
      </details>
    </>}
    <label>Additional prompt<textarea ref={prompt} aria-label="Additional prompt" rows={4} value={config.prompt} disabled={busy} placeholder="Or connect text directly from your board" onChange={event => update({ ...config, prompt: event.target.value })} /></label>
    <section className="generation-inputs"><h3>Connected inputs</h3>
      {!inputs.length && <p>Select text, a note, or an image and drag its + handle onto this node.</p>}
      {inputs.map(({ link, source, slot, kind, index }) => {
        const label = source?.type === 'text' ? source.text : source?.customData?.name || (source?.customData?.muraNote ? 'Note' : source?.type === 'image' ? 'Image' : 'Missing input')
        const binding = kind === 'image' ? workflow?.imageInputs[index] : workflow?.promptInput
        const destination = config.provider !== 'comfyui' ? kind === 'image' ? 'Reference image' : 'Combined prompt'
          : binding ? `${workflow?.graph[binding.nodeId]?._meta?.title || binding.nodeId} / ${binding.input}` : 'Not mapped to workflow'
        const reorder = (direction: -1 | 1) => api.updateScene({ elements: moveInput(api.getSceneElements(), item.id, link.id, direction), captureUpdate: CaptureUpdateAction.IMMEDIATELY })
        return <div className="generation-input-row" key={link.id} data-input-id={source?.id}><span title={label}><strong>{slot}</strong>{label}<small>{destination}</small></span>
          <button disabled={busy || index === 0} aria-label={`Move ${slot} up`} onClick={() => reorder(-1)}>Up</button>
          <button disabled={busy || index === inputs.filter(a => a.kind === kind).length - 1} aria-label={`Move ${slot} down`} onClick={() => reorder(1)}>Down</button>
          <button disabled={busy} aria-label={`Disconnect ${label}`} onClick={() => disconnectGeneration(api, link.id)}>Remove</button></div>
      })}
      {inputs.length > 0 && <p>Additional prompt comes first, then connected prompts in order. Image numbers match the workflow slots. Up/Down changes order without disconnecting.</p>}
    </section>
    {usingTripo && <TripoImageSettings config={config.tripo!} hasImages={hasImages} disabled={commandBusy || !!tripoRunning} change={tripo => update({ ...config, tripo })} />}
    {config.provider === 'comfyui' && generationEnabled && <section><h3>Workflow library</h3>
      <WorkflowLibraryPicker workflow={workflow} disabled={busy || loading} revision={libraryRevision} choose={chooseWorkflow} />
      <details className="workflow-parameters"><summary>Advanced workflow</summary>
      <button className="details-copy" disabled={busy || loading} onClick={async () => {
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
    }}>Import custom workflow...</button>
      <p>Use on board in the ComfyUI tab adds the current workflow directly. You can also import an API-format file here. Map board inputs below or keep the workflow's own values.</p>
      {workflow && inspection && <>
        <label>Connected text goes to<select value={workflow.promptInput ? JSON.stringify([workflow.promptInput.nodeId, workflow.promptInput.input]) : ''} disabled={busy} onChange={event => {
          const value = event.target.value ? JSON.parse(event.target.value) as string[] : null
          update({ ...config, workflow: { ...workflow, promptInput: value ? { nodeId: value[0], input: value[1] } : undefined } })
        }}><option value="">No text input</option>{inspection.inputs.filter(f => f.kind === 'text').map(f => <option key={`${f.nodeId}:${f.input}`} value={JSON.stringify([f.nodeId, f.input])}>{f.title}</option>)}</select></label>
        {inspection.inputs.filter(f => f.kind === 'image').map(field => <label className="generation-check" key={`${field.nodeId}:${field.input}`}><input type="checkbox" disabled={busy} checked={workflow.imageInputs.some(b => b.nodeId === field.nodeId && b.input === field.input)} onChange={event => update({ ...config, workflow: { ...workflow,
          imageInputs: event.target.checked ? [...workflow.imageInputs, { nodeId: field.nodeId, input: field.input }] : workflow.imageInputs.filter(b => b.nodeId !== field.nodeId || b.input !== field.input) } })} />Image input: {field.title}</label>)}
      </>}
      {workflow && <><label>Workflow name<input aria-label="Workflow name" value={workflowName} maxLength={100} disabled={busy || loading} onChange={event => setWorkflowName(event.target.value)} /></label>
        <button className="details-copy" disabled={busy || loading || !workflowName.trim()} onClick={() => void saveWorkflow()}>Save to library</button>
        {workflow.libraryId?.startsWith('custom-') && <button className="details-copy" disabled={busy || loading || !workflowName.trim()} onClick={() => void saveWorkflow(true)}>Update saved workflow</button>}
        <p>Library updates do not change workflows already placed on your boards.</p></>}
      </details>
      {workflow && inspection && <details className="workflow-parameters"><summary>Workflow settings</summary>{inspection.parameters.filter(f => !bound(f.nodeId, f.input)).map(field => {
          const value = workflow.graph[field.nodeId]?.inputs[field.input]
          const change = (value: unknown) => { const graph = structuredClone(workflow.graph); graph[field.nodeId].inputs[field.input] = value; update({ ...config, workflow: { ...workflow, graph } }) }
          return <label key={`${field.nodeId}:${field.input}`}>{field.title}{field.kind === 'choice' ? <select disabled={busy} value={String(value)} onChange={event => change(field.choices?.find(v => String(v) === event.target.value))}>{field.choices?.map(v => <option key={String(v)} value={String(v)}>{v}</option>)}</select>
            : field.kind === 'boolean' ? <input disabled={busy} type="checkbox" checked={!!value} onChange={event => change(event.target.checked)} />
            : <input disabled={busy} type={field.kind === 'number' ? 'number' : 'text'} min={field.min} max={field.max} step={field.step ?? 'any'} value={String(value ?? '')} onChange={event => { if (field.kind !== 'number' || Number.isFinite(event.target.valueAsNumber)) change(field.kind === 'number' ? event.target.valueAsNumber : event.target.value) }} />}</label>
        })}</details>}
    </section>}
    {(error || !usingTripo && job?.error) && <p className="entry-error" role="alert">{error || job?.error}</p>}
    {!usingTripo && job && <p className="generation-job-message">{job.message}</p>}
    {!usingTripo && job?.status === 'running' && <progress aria-label="Generation progress" max={1} value={job.progress} />}
    {usingTripo ? <>
      <button className="primary details-copy" disabled={commandBusy || !providerEnabled || !tripoRunning && (!tripo.apiReady || tripo.runs.some(r => r.status === 'running'))} onClick={() => void (tripoRunning ? tripo.stop(tripoRunning) : tripo.start(item.id))}>
        {tripoRunning ? 'Stop watching' : `Generate ${config.tripo!.count ?? 1} image${config.tripo!.count === 1 ? '' : 's'}`}
      </button>
      <TripoHistory runs={tripoRuns} actions={tripo} busy={commandBusy || !tripoEnabled} />
    </> : <button className="primary details-copy" disabled={commandBusy || !providerEnabled} onClick={() => job?.status === 'running' ? cancel(job) : run(item.id)}>{job?.status === 'running' ? 'Cancel generation' : 'Generate image'}</button>}
    {!usingTripo && job?.status === 'completed' && <button className="details-copy" disabled={commandBusy} onClick={() => importResult(job)}>Add waiting results</button>}
    <div className="details-tip">Only Generate sends inputs. Changing settings never starts a run. Results are original images saved on this board, ready to connect again.</div>
  </div>
}

import { useId, useState } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { tripoNode } from '../../shared/tripo'
import { tripoMeshResult, type TripoMeshResult } from '../../shared/tripoStudio'
import { setTripoStudioLink } from './meshElements'
import './tripoMeshDetails.css'

const generatedTypes: Record<string, string> = {
  text_to_model: 'Text to mesh', image_to_model: 'Image to mesh', multiview_to_model: 'Multiview to mesh',
}
type Props = {
  api: ExcalidrawImperativeAPI; item: ExcalidrawElement; result: TripoMeshResult; busy: boolean
  open: (url: string) => void; importEdit: () => void
}
export function TripoMeshDetails({api, item, result, busy, open, importEdit}: Props) {
  const [editing, setEditing] = useState(false), [draft, setDraft] = useState(''), [error, setError] = useState('')
  const helpId = useId(), errorId = useId()
  const {origin, editorUrl} = result, elements = api.getSceneElements()
  const studio = origin.taskType === 'studio_text_to_model' || origin.taskType === 'studio_image_to_model'
  const stage = origin.taskType && Object.hasOwn(generatedTypes, origin.taskType) ? generatedTypes[origin.taskType] : null
  const model = origin.model?.startsWith('P2-') ? 'P2 Smart Mesh' : origin.model
  const family = elements.flatMap(e => {
    const member = tripoMeshResult(e), from = member?.origin
    return from?.originalSourceId === origin.originalSourceId && from.runId === origin.runId && from.outputId === origin.outputId
      ? [{item:e, edited:member!.edited}] : []
  })
  const generator = elements.find(e => e.id === origin.generatorId && tripoNode(e))
  function attach(address: string | null) {
    try { setTripoStudioLink(api,item.id,address); setEditing(false); setDraft(''); setError('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  function editLink() { setDraft(editorUrl ?? ''); setError(''); setEditing(true) }
  return <div className="tripo-mesh-handoff">
    <p className="tripo-mesh-stage">{[model, stage ?? origin.taskType?.replaceAll('_',' ')].filter(Boolean).join(' / ') || 'Mesh result'}</p>
    <section aria-label="Tripo Studio">
      <div className="tripo-section-heading"><h3>Tripo Studio</h3><span className="tripo-mesh-badge">{editorUrl ? 'Link attached' : 'No editor link'}</span></div>
      {editing ? <form className="tripo-link-form" noValidate onSubmit={event => {event.preventDefault();attach(draft)}} onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') {event.preventDefault();setEditing(false);setDraft('');setError('')}
      }}>
        <label>Model editor URL<input autoFocus type="url" maxLength={512} autoComplete="off" spellCheck={false} value={draft} disabled={busy}
          aria-describedby={helpId} aria-invalid={!!error} aria-errormessage={error ? errorId : undefined}
          placeholder="https://studio.tripo3d.ai/workspace/generate/..." onChange={e => {setDraft(e.target.value);setError('')}}/></label>
        <p id={helpId}>In Studio, open this exact model in the Generate workspace and copy its address. Use the model page without query parameters, not a share, preview or download link.</p>
        <p>The link is saved with this board. Mura does not upload your mesh or change its sharing settings.</p>
        {error && <p role="alert" id={errorId}>{error}</p>}
        <div className="tripo-link-actions"><button type="button" disabled={busy} onClick={() => {setEditing(false);setDraft('');setError('')}}>Cancel</button>
          <button className="primary" disabled={busy || item.locked || !draft.trim()} type="submit">Save editor link</button></div>
        {(editorUrl || result.invalidLink) && <button type="button" className="tripo-text-button" disabled={busy || item.locked} onClick={() => attach(null)}>Remove attached link</button>}
      </form> : editorUrl ? <>
        <button className="primary" disabled={busy} onClick={() => open(editorUrl)}>Open in Tripo Studio</button>
        <p>Open the editor link you attached in your browser for regional edits and Smart Segmentation.</p>
        <button className="tripo-text-button" disabled={busy || item.locked} onClick={editLink}>Change editor link</button>
      </> : <>
        <button className="primary" disabled={busy || item.locked} onClick={editLink}>Attach Studio editor link</button>
        <p>{result.invalidLink ? 'The saved address is not a supported model editor link. Attach the address from your Studio workspace.'
          : studio ? 'MCP models do not appear in the Studio web library. The downloaded mesh stays available here.'
          : 'No editable Studio address came with this mesh. Attach the link from its model workspace to open it in your browser.'}</p>
      </>}
    </section>
    <section aria-label="Mesh versions">
      <h3>{stage ? 'Mesh retries' : 'Mesh versions'}</h3>
      {stage && <><strong>Original + 3 Studio retries</strong><p>On eligible Studio plans. Check remaining retries in Studio.</p></>}
      <ul className="tripo-version-list">
        <li><span>Original mesh</span><small>{family.some(member => !member.edited) ? 'On board' : 'Not on this board'}</small></li>
        {family.filter(member => member.edited).map(({item:edit}) => <li key={edit.id}><span>{edit.customData?.name || 'Edited version'}</span><small>{edit.id === item.id ? 'Selected' : 'On board'}</small></li>)}
      </ul>
      <button disabled={busy} onClick={importEdit}>Import edited version...</button>
      <p>Choose a GLB exported from Studio. It becomes a separate project copy and card; the original is kept.</p>
    </section>
    <section aria-label={studio ? 'Studio MCP generation' : 'API generation'}>
      {generator && <button className="tripo-text-button" disabled={busy} onClick={() => {
        api.setActiveTool({type:'selection'})
        api.updateScene({appState:{selectedElementIds:{[generator.id]:true}},captureUpdate:CaptureUpdateAction.NEVER})
        api.scrollToContent(generator)
      }}>{studio ? 'Go to producing Studio step...' : stage ? 'New API generation...' : 'Go to producing API step...'}</button>}
      <p>{generator ? 'Review the setup before running. ' : ''}{studio ? 'A new MCP run spends Studio credits. No free creative retries apply.' : 'A new API run uses credits, not a Studio retry.'}</p>
    </section>
  </div>
}

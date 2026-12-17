import { useEffect, useRef, useState, type RefObject } from 'react'
import { CaptureUpdateAction, convertToExcalidrawElements, exportToCanvas } from '@excalidraw/excalidraw'
import type { BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BoardPreview, BoardReply, BoardRequest, Sharing } from '../../shared/boardMcp'
import { isSharing } from '../../shared/agentAccess'
import type { ImageFile, SceneElement } from '../../shared/project'
import type { useProject } from '../useProject'
import { connect, sectionElements } from './section'

async function decode(files: ImageFile[]) {
  return Promise.all(files.map(async file => {
    const img = new Image()
    img.src = file.dataURL
    await img.decode()
    return { width: img.naturalWidth, height: img.naturalHeight }
  }))
}

async function preview(scene: BoardPreview): Promise<BoardReply> {
  await decode(scene.files)
  const files = Object.fromEntries(scene.files.map(f => [f.id, f])) as BinaryFiles
  const ids = new Set(scene.elements.map(e => e.id))
  const elements = scene.elements.map(e => e.frameId && !ids.has(String(e.frameId)) ? { ...e, frameId: null } : e)
  const [frame] = scene.region ? convertToExcalidrawElements([{ type: 'frame', children: [], ...scene.region }]) : []
  const canvas = await exportToCanvas({
    elements: elements as unknown as Parameters<typeof exportToCanvas>[0]['elements'], files,
    appState: { viewBackgroundColor: scene.background, exportBackground: true, exportWithDarkMode: true },
    exportingFrame: frame?.type === 'frame' ? { ...frame, ...scene.region } : null,
    maxWidthOrHeight: 1280, exportPadding: 24,
  })
  if (!canvas.width || !canvas.height) throw Error('Empty preview. Choose a different region.')
  return { png: canvas.toDataURL('image/png').split(',')[1] }
}

export function useBoardMcp(api: ExcalidrawImperativeAPI | null, workspace: ReturnType<typeof useProject>,
  importing: RefObject<boolean>, ready: () => boolean) {
  const token = workspace.project?.token
  const accessKey = workspace.project && 'mura-agent-access:' + workspace.project.project.id
  const [settings, setSettings] = useState<{ mode: Sharing; script: string }>()
  const [failure, setFailure] = useState('')
  const latest = useRef({ workspace, api, ready })
  latest.current = { workspace, api, ready }

  async function configure(mode?: Sharing) {
    if (!token || !accessKey) return
    let access = mode, warning = ''
    if (!access) {
      try {
        const saved = localStorage.getItem(accessKey)
        if (saved !== null && !isSharing(saved)) throw Error('Invalid agent access')
        access = saved ?? 'append'
      } catch {
        access = 'off'
        warning = 'Could not read the local agent access preference. MCP is off. Choose access again.'
      }
    }
    try {
      const result = await window.desktop.mcp.settings(token, access)
      if (mode) {
        try { localStorage.setItem(accessKey, mode) }
        catch { warning = 'Agent access changed, but Mura could not remember it. Check access when reopening the project.' }
      }
      if (latest.current.workspace.project?.token === token) { setSettings(result); setFailure(warning) }
    } catch (error) {
      const current = await window.desktop.mcp.settings(token).catch(() => undefined)
      if (latest.current.workspace.project?.token !== token) return
      setFailure(String(error))
      setSettings(current)
    }
  }
  useEffect(() => {
    setFailure(''); setSettings(undefined)
    void configure()
  }, [token, accessKey])

  useEffect(() => {
    async function receive({ action, id, token, expires }: BoardRequest): Promise<BoardReply> {
      if (latest.current.workspace.project?.token !== token) throw Error('Project changed.')
      if (action.kind === 'preview') return preview(action)
      const sizes = action.kind === 'section' ? await decode(action.files) : []
      if (!await window.desktop.mcp.valid(id) || Date.now() >= expires) throw Error('Expired request.')
      const { api, workspace, ready } = latest.current
      if (!api || workspace.project?.token !== token || !workspace.canAppend() || !ready())
        throw Error('Wait for the current editor operation to finish before appending.')
      if (action.kind === 'section' && action.inactiveElements) {
        if (workspace.project.boardId === action.section.board) throw Error('The target board changed.')
        // Only use the renderer for layout. The live editor, including its selection and history, is unrelated.
        const current = action.inactiveElements.filter(e => !e.isDeleted) as unknown as ExcalidrawElement[]
        const group = crypto.randomUUID()
        const additions = sectionElements(current, action, sizes).map(e => ({ ...e, groupIds: [group] }))
        return { additions: additions as unknown as SceneElement[] }
      }
      const state = api.getAppState()
      if (state.cursorButton === 'down' || state.editingTextElement || state.multiElement || state.newElement ||
          state.isRotating || state.isResizing || state.viewModeEnabled || document.querySelector('dialog[open]'))
        throw Error('Finish the current edit or dialog first.')
      const all = api.getSceneElementsIncludingDeleted()
      const batch = action.batch, prefix = batch.slice(0, -16)
      const marked = all.filter(e => {
        const tag = e.customData?.muraFeedBatch
        return typeof tag === 'string' && tag.slice(0, -16) === prefix
      })
      if (marked.some(e => e.customData?.muraFeedBatch !== batch)) throw Error('requestId already used with different arguments.')
      if (marked.some(e => e.isDeleted)) throw Error('This addition was undone or edited. Inspect the board instead of replaying it.')
      const repeated = marked.length > 0
      importing.current = true
      try {
        if (!repeated) {
          if (action.kind === 'section' && action.files.length !== (action.section.images?.length ?? 0))
            throw Error('Previously saved section no longer present. Refresh read_board.')
          const elements = action.kind === 'section'
            ? [...all, ...sectionElements(api.getSceneElements(), action, sizes)]
            : connect(all, action.arrow.from, action.arrow.to, batch)
          if (action.kind === 'section' && action.files.length) api.addFiles(action.files as BinaryFileData[])
          api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
        }
        const elements = api.getSceneElements()
        const ids = elements.filter(e => e.customData?.muraFeedBatch === batch).map(e => e.id)
        if (!ids.length) throw Error('Could not confirm the addition in the editor.')
        const { scrollX, scrollY, zoom, theme, viewBackgroundColor } = api.getAppState()
        await workspace.flush(workspace.revision, { elements, files: api.getFiles(), appState: { scrollX, scrollY, zoom, theme, viewBackgroundColor } })
        return { ids, repeated }
      } catch (e) {
        if (api.getSceneElements().some(e => e.customData?.muraFeedBatch === batch))
          throw Error('Items are in the editor but the save was not confirmed. Retry with the same requestId. ' + String(e))
        throw e
      } finally { importing.current = false }
    }
    return window.desktop.mcp.onRequest(request => {
      void receive(request).catch(error => ({ error: String(error) }))
        .then(reply => window.desktop.mcp.reply(request.id, reply))
        .catch(error => latest.current.workspace.setError(String(error)))
    })
  }, [importing])
  return { mode: settings?.mode ?? 'off', script: settings?.script, configure, failure }
}

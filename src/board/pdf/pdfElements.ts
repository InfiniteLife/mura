import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { pdfLimit } from '../../shared/pdf'
import { pdfPreview } from './readerFrame'

export async function insertPdf(api: ExcalidrawImperativeAPI, token: string | null, file: File, current: () => boolean,
  at?: { clientX: number; clientY: number }) {
  if (!file.size || file.size > pdfLimit) throw new Error('Choose a nonempty PDF up to 128 MiB.')
  if (!file.name.trim() || file.name.length > 255) throw new Error('Choose a PDF with a filename between 1 and 255 characters.')
  const state = api.getAppState(), zoom = state.zoom.value
  const point = viewportCoordsToSceneCoords(at ?? { clientX: state.offsetLeft + state.width / 2, clientY: state.offsetTop + state.height / 2 }, state)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { png, width, height, pages } = await pdfPreview(file.name, bytes)
  if (!current()) throw new Error('The board changed before the PDF could be added.')
  const hash = await window.desktop.pdf.store(token, bytes)
  if (!current()) throw new Error('The board changed before the PDF could be added.')
  const fileId = crypto.randomUUID() as BinaryFileData['id'], ratio = 300 / (Math.max(width, height) * zoom)
  const [card] = convertToExcalidrawElements([{ type: 'image', x: point.x - width * ratio / 2, y: point.y - height * ratio / 2,
    width: width * ratio, height: height * ratio, fileId, status: 'saved', scale: [1, 1],
    customData: { name: file.name, sourceWidth: width, sourceHeight: height, muraPdf: { hash, name: file.name, pages } } }])
  api.addFiles([{ id: fileId, dataURL: png as BinaryFileData['dataURL'], mimeType: 'image/png', created: Date.now() }])
  api.setActiveTool({ type: 'selection' })
  api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), card], appState: { selectedElementIds: { [card.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

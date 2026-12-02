import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { scaleToFit, type ImageSize } from './imageSize'

export async function importImages(api: ExcalidrawImperativeAPI, files: File[], clientPoint?: { clientX: number; clientY: number }, fitSize?: ImageSize | null) {
  if (files.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) throw new Error('Import supports PNG, JPEG, and WebP images.')
  const state = api.getAppState()
  const point = viewportCoordsToSceneCoords(clientPoint || { clientX: state.offsetLeft + 240, clientY: state.offsetTop + 220 }, state)
  const assets: BinaryFileData[] = [], shapes: Parameters<typeof convertToExcalidrawElements>[0] = []
  let x = point.x
  for (const file of files) {
    const bitmap = await createImageBitmap(file)
    try {
      const ratio = fitSize ? scaleToFit(bitmap, fitSize) : Math.min(1, 480 / (Math.max(bitmap.width, bitmap.height) * state.zoom.value))
      const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('') as BinaryFileData['id']
      const dataURL = await new Promise<BinaryFileData['dataURL']>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as BinaryFileData['dataURL'])
        reader.onerror = () => reject(reader.error); reader.readAsDataURL(file)
      })
      assets.push({ id, dataURL, mimeType: file.type as BinaryFileData['mimeType'], created: Date.now() })
      shapes.push({ type: 'image', x, y: point.y, width: bitmap.width * ratio, height: bitmap.height * ratio,
        fileId: id, status: 'saved', scale: [1, 1], customData: { name: file.name, sourceWidth: bitmap.width, sourceHeight: bitmap.height } })
      x += bitmap.width * ratio + 24 / state.zoom.value
    } finally { bitmap.close() }
  }
  const elements = convertToExcalidrawElements(shapes)
  api.addFiles(assets)
  api.updateScene({ elements: [...api.getSceneElements(), ...elements],
    appState: { selectedElementIds: Object.fromEntries(elements.map(e => [e.id, true])) }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

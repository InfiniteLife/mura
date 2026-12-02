import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'

export async function importImages(api, files, clientPoint) {
  const state = api.getAppState()
  const point = viewportCoordsToSceneCoords(clientPoint || { clientX: state.offsetLeft + 240, clientY: state.offsetTop + 220 }, state)
  const assets = [], shapes = []
  let x = point.x
  for (const file of files) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Trial importer supports PNG, JPEG, and WebP only')
    const bitmap = await createImageBitmap(file)
    const ratio = Math.min(1, 480 / (Math.max(bitmap.width, bitmap.height) * state.zoom.value))
    const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))].map(n => n.toString(16).padStart(2, '0')).join('')
    const dataURL = await new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file)
    })
    assets.push({ id, dataURL, mimeType: file.type, created: Date.now() })
    shapes.push({ type: 'image', x, y: point.y, width: bitmap.width * ratio, height: bitmap.height * ratio,
      fileId: id, status: 'saved', scale: [1, 1], customData: { name: file.name, sourceWidth: bitmap.width, sourceHeight: bitmap.height } })
    x += bitmap.width * ratio + 24 / state.zoom.value
    bitmap.close()
  }
  const elements = convertToExcalidrawElements(shapes)
  api.addFiles(assets)
  api.updateScene({ elements: [...api.getSceneElements(), ...elements],
    appState: { selectedElementIds: Object.fromEntries(elements.map(e => [e.id, true])) }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

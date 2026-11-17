import type { ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import type { ClipboardData } from '@excalidraw/excalidraw/clipboard'

const sceneType = 'web application/vnd.mura.image+json'

async function originalPng(file: BinaryFileData): Promise<Blob> {
  const blob = await (await fetch(file.dataURL)).blob()
  if (blob.type === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image copying is unavailable.')
    context.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not prepare the image for copying.')), 'image/png'))
  } finally { bitmap.close() }
}

export async function copyImage(image: ExcalidrawImageElement, file: BinaryFileData) {
  if (!ClipboardItem.supports(sceneType)) throw new Error('This desktop version does not support image copying with board properties.')
  // No text/plain flavor: other apps should receive an image, never internal JSON.
  const scene = JSON.stringify({ type: 'excalidraw/clipboard', elements: [{ ...image, frameId: null }], files: { [file.id]: file } })
  await navigator.clipboard.write([new ClipboardItem({
    'image/png': originalPng(file),
    [sceneType]: new Blob([scene], { type: sceneType.slice(4) }),
  })])
}

export async function readImageScene(files: File[]): Promise<Pick<ClipboardData, 'elements' | 'files'> | null> {
  if (files.length !== 1 || files[0].type !== 'image/png') return null
  for (const item of await navigator.clipboard.read()) {
    if (!item.types.includes(sceneType) || !item.types.includes('image/png')) continue
    // The event owns the paste snapshot. Ignore metadata if the OS clipboard changed meanwhile.
    const png = await item.getType('image/png')
    if (png.size !== files[0].size) continue
    const expected = new Uint8Array(await png.arrayBuffer()), actual = new Uint8Array(await files[0].arrayBuffer())
    if (!expected.every((byte, index) => byte === actual[index])) continue
    const scene = JSON.parse(await (await item.getType(sceneType)).text())
    if (scene?.type !== 'excalidraw/clipboard' || !Array.isArray(scene.elements) || scene.elements.length !== 1 || scene.elements[0]?.type !== 'image' || !scene.files?.[scene.elements[0].fileId]) throw new Error('The copied Mura image data is invalid. Copy the image again.')
    return { elements: scene.elements, files: scene.files }
  }
  return null
}

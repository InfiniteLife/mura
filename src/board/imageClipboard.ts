import type { ExcalidrawImageElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import type { ClipboardData } from '@excalidraw/excalidraw/clipboard'
import { imageSelectionClipboardType } from '../shared/imageClipboard'
import { withoutImageStack } from '../shared/imageStack'
import { originalBlob, portableOriginal } from './originalImages'

const sceneType = 'web application/vnd.mura.image+json'

async function originalPng(source: Promise<Blob>): Promise<Blob> {
  const blob = await source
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
  const source = originalBlob(file)
  const scene = portableOriginal(file, source).then(original => new Blob([JSON.stringify({
    type: 'excalidraw/clipboard', elements: [{ ...withoutImageStack(image), frameId: null }], files: { [file.id]: original },
  })], { type: sceneType.slice(4) }))
  await navigator.clipboard.write([new ClipboardItem({
    'image/png': originalPng(source),
    [sceneType]: scene,
  })])
}

export async function readImageScene(files: File[]): Promise<Pick<ClipboardData, 'elements' | 'files'> | null> {
  for (const item of await navigator.clipboard.read()) {
    if (item.types.includes(imageSelectionClipboardType)) {
      const scene = JSON.parse(await (await item.getType(imageSelectionClipboardType)).text())
      if (scene?.type !== 'excalidraw/clipboard' || !Array.isArray(scene.elements) || scene.elements.length < 2 || scene.elements.some((image: { type?: string; fileId?: string }) => image?.type !== 'image' || !image.fileId || !scene.files?.[image.fileId]) || !Array.isArray(scene.hashes) || scene.hashes.length !== scene.elements.length || scene.hashes.some((hash: unknown) => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) throw new Error('The copied Mura images are invalid. Copy them again.')
      // Native menu Paste supplies no files; keyboard Paste supplies a file snapshot.
      // In the latter case, do not apply newer metadata to unrelated pasted originals.
      if (files.length) {
        if (files.length !== scene.hashes.length) continue
        const hashes = []
        for (const file of files) hashes.push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), byte => byte.toString(16).padStart(2, '0')).join(''))
        const expected = [...scene.hashes].sort(); hashes.sort()
        if (hashes.some((hash, index) => hash !== expected[index])) continue
      }
      return { elements: scene.elements.map(withoutImageStack), files: scene.files }
    }
    if (files.length !== 1 || files[0].type !== 'image/png') continue
    if (!item.types.includes(sceneType) || !item.types.includes('image/png')) continue
    // The event owns the paste snapshot. Ignore metadata if the OS clipboard changed meanwhile.
    const png = await item.getType('image/png')
    if (png.size !== files[0].size) continue
    const expected = new Uint8Array(await png.arrayBuffer()), actual = new Uint8Array(await files[0].arrayBuffer())
    if (!expected.every((byte, index) => byte === actual[index])) continue
    const scene = JSON.parse(await (await item.getType(sceneType)).text())
    if (scene?.type !== 'excalidraw/clipboard' || !Array.isArray(scene.elements) || scene.elements.length !== 1 || scene.elements[0]?.type !== 'image' || !scene.files?.[scene.elements[0].fileId]) throw new Error('The copied Mura image data is invalid. Copy the image again.')
    return { elements: scene.elements.map(withoutImageStack), files: scene.files }
  }
  return null
}

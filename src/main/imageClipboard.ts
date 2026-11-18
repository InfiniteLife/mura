import { clipboard, ClipboardItem, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { extensions, record, validateElements } from './projectFormat'
import { imageSelectionClipboardType, type ImageSelection } from '../shared/imageClipboard'
import { withoutImageStack } from '../shared/imageStack'

function imageName(name: unknown, extension: string, used: Set<string>) {
  const leaf = typeof name === 'string' ? win32.basename(name) : 'Image'
  let stem = leaf.replace(/\.[^.]*$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) || 'Image'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = `Image-${stem}`
  let nameWithExtension = `${stem}.${extension}`, suffix = 2
  while (used.has(nameWithExtension.toLowerCase())) nameWithExtension = `${stem} (${suffix++}).${extension}`
  used.add(nameWithExtension.toLowerCase())
  return nameWithExtension
}

export async function prepareImageSelection(root: string, input: ImageSelection) {
  if (!record(input) || !record(input.files)) throw new Error('Invalid copied image selection')
  validateElements(input.elements)
  if (input.elements.length < 2 || input.elements.some(element => element.type !== 'image' || element.isDeleted)) throw new Error('Select at least two images to copy as separate files.')
  const used = new Set<string>(), originals = new Map<string, { hash: string; bytes: Buffer }>()
  const files: ImageSelection['files'] = Object.create(null), exports: { path: string; bytes: Buffer }[] = [], hashes: string[] = []
  // Validate the complete selection before creating files or replacing the clipboard.
  for (const image of input.elements) {
    const id = image.fileId as string, file = Object.hasOwn(input.files, id) && input.files[id]
    if (!record(file) || file.id !== id || !Object.hasOwn(extensions, file.mimeType) || !Number.isFinite(file.created)) throw new Error('A selected original image is missing or invalid. Reopen the board and try again.')
    let original = originals.get(id)
    if (!original) {
      const prefix = `data:${file.mimeType};base64,`
      if (typeof file.dataURL !== 'string' || !file.dataURL.startsWith(prefix)) throw new Error('Invalid original image data')
      const encoded = file.dataURL.slice(prefix.length), bytes = Buffer.from(encoded, 'base64')
      if (!bytes.length || bytes.toString('base64') !== encoded) throw new Error('Invalid original image encoding')
      original = { bytes, hash: createHash('sha256').update(bytes).digest('hex') }; originals.set(id, original)
    }
    const name = imageName(record(image.customData) ? image.customData.name : undefined, extensions[file.mimeType], used)
    exports.push({ path: join(root, original.hash, name), bytes: original.bytes }); hashes.push(original.hash)
    files[id] = file
  }
  for (const file of exports) {
    await mkdir(dirname(file.path), { recursive: true })
    await writeFile(file.path, file.bytes)
  }
  return {
    uris: exports.map(file => pathToFileURL(file.path).href).join('\r\n'),
    scene: JSON.stringify({ type: 'excalidraw/clipboard', elements: input.elements.map(image => ({ ...withoutImageStack(image), frameId: null })), files, hashes }),
  }
}

export function registerImageClipboardIpc(root: string, assertTrusted: (event: IpcMainInvokeEvent) => void) {
  ipcMain.handle('mura:copy-image-files', async (event, selection: ImageSelection) => {
    assertTrusted(event)
    const prepared = await prepareImageSelection(root, selection)
    // Only main-authored formats and paths reach the privileged native clipboard API.
    await clipboard.write([new ClipboardItem({ 'text/uri-list': prepared.uris, [imageSelectionClipboardType]: prepared.scene })])
  })
}

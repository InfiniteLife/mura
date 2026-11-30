import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isPdfHash, pdfLimit } from '../shared/pdf'
import { atomicWrite } from './atomicWrite'

async function assetPath(root: string, hash: string) {
  if (!isPdfHash(hash)) throw new Error('Invalid PDF identity')
  const dir = join(root, 'assets')
  if (!(await lstat(dir)).isDirectory()) throw new Error('PDF assets must be a regular project directory')
  return join(dir, hash + '.pdf')
}
export async function checkPdf(root: string, hash: string) {
  const path = await assetPath(root, hash)
  const info = await lstat(path)
  if (!info.isFile() || !info.size || info.size > pdfLimit) throw new Error('Invalid PDF asset: ' + hash)
  return path
}
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
export async function readPdf(root: string, hash: string) {
  const bytes = await readFile(await checkPdf(root, hash))
  if (digest(bytes) !== hash || !hasHeader(bytes)) throw new Error('PDF original is damaged: ' + hash)
  return bytes
}
function hasHeader(bytes: Buffer) { return bytes.subarray(0, 1024).includes('%PDF-') }
export async function storePdf(root: string, data: Uint8Array) {
  if (!(data instanceof Uint8Array) || !data.length || data.length > pdfLimit) throw new Error('PDFs must be between 1 byte and 128 MiB')
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (!hasHeader(bytes)) throw new Error('This file does not contain a PDF header')
  const hash = digest(bytes), path = await assetPath(root, hash)
  try { await readPdf(root, hash) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    await atomicWrite(path, bytes)
  }
  return hash
}
export async function copyPdfs(source: string, destination: string, hashes: string[]) {
  for (const hash of hashes) await storePdf(destination, await readPdf(source, hash))
}

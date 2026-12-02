import { allBoardImages } from './imageStack'
import type { SceneElement } from './project'

export const pdfLimit = 128 * 1024 * 1024
export const isPdfHash = (hash: unknown): hash is string => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)
export interface PdfCard { hash: string; name: string; pages: number }

export function pdfCard(element: { type: string; customData?: unknown }): PdfCard | undefined {
  const data = element.customData
  if (!data || typeof data !== 'object' || !('muraPdf' in data)) return
  const card = data.muraPdf as PdfCard | null
  if (element.type !== 'image' || !card || !isPdfHash(card.hash) || typeof card.name !== 'string' ||
      !card.name.trim() || card.name.length > 255 || !Number.isSafeInteger(card.pages) || card.pages < 1) throw new Error('Invalid PDF card')
  return card
}

export function pdfHashes(elements: readonly SceneElement[]) {
  return [...new Set(Array.from(allBoardImages(elements), e => pdfCard(e)?.hash).filter((hash): hash is string => !!hash))]
}

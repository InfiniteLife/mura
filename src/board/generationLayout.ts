interface Box { x: number; y: number; width: number; height: number; angle?: number }
interface ResultImage extends Box { id: string; type: string; angle?: number; isDeleted?: boolean; groupIds?: readonly string[]; customData?: Record<string, any> | null }
function displayedBounds(box: Box): Box {
  const c = Math.abs(Math.cos(box.angle || 0)), s = Math.abs(Math.sin(box.angle || 0))
  const width = c * box.width + s * box.height, height = s * box.width + c * box.height
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height }
}
export const resultGroupId = (runId: string) => `mura-results:${runId}`
export function generationResultGroups<T extends ResultImage>(elements: readonly T[]) {
  const groups = new Map<string, { id: string; generatorId: string; images: T[] }>()
  for (const image of elements) {
    const result = image.customData?.muraGenerationResult || image.customData?.muraTripoOutput
    const id = image.groupIds?.find(id => id.startsWith('mura-results:'))
    if (image.isDeleted || image.type !== 'image' || !result || !id) continue
    const group = groups.get(id) || { id, generatorId: result.generatorId, images: [] as T[] }
    group.images.push(image); groups.set(id, group)
  }
  return [...groups.values()].map(group => {
    const boxes = group.images.map(displayedBounds)
    const x = Math.min(...boxes.map(e => e.x)) - 16, y = Math.min(...boxes.map(e => e.y)) - 40
    return { ...group, x, y, width: Math.max(...boxes.map(e => e.x + e.width)) + 16 - x, height: Math.max(...boxes.map(e => e.y + e.height)) + 16 - y }
  })
}
export function layoutGenerationStrip(occupied: readonly Box[], node: Box, sizes: readonly Pick<Box, 'width' | 'height'>[]) {
  if (!sizes.length) return []
  const width = sizes.reduce((sum, size) => sum + size.width, 0) + (sizes.length - 1) * 24
  const box = { x: node.x + node.width / 2 - width / 2, y: node.y + node.height + 76, width, height: Math.max(...sizes.map(size => size.height)) + 56 }
  const position = placeGenerationOutput(occupied, box)
  let x = position.x
  return sizes.map(size => { const result = { ...size, x, y: position.y + 40 }; x += size.width + 24; return result })
}
export function placeGenerationOutput(occupied: readonly Box[], box: Box) {
  let y = box.y
  // One ordered pass; moved-away results do not push new images off into the distance.
  const nearby = occupied.map(displayedBounds).filter(e => e.x < box.x + box.width + 24 && e.x + e.width + 24 > box.x).sort((a, b) => a.y - b.y)
  for (const element of nearby) if (element.y < y + box.height + 24 && element.y + element.height + 24 > y) y = element.y + element.height + 24
  return { x: box.x, y }
}

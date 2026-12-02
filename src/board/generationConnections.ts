interface Point { x: number; y: number }
interface Box extends Point { width: number; height: number; angle?: number }
interface Item {
  id: string; type: string; isDeleted?: boolean; x?: number; y?: number; width?: number; height?: number; angle?: number
  containerId?: string | null; groupIds?: readonly string[]; customData?: Record<string, any> | null
  startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null
}
const hasBox = (item: Item): item is Item & Box => [item.x, item.y, item.width, item.height].every(Number.isFinite)
export const isGenerationConnection = (item: Item) => item.type === 'arrow' && item.customData?.muraLink === 'generation'
export function portPosition(item: Box, end: 'start' | 'end', index = 0, count = 1): Point {
  const angle = item.angle || 0
  const span = Math.min(item.width * .75, (count - 1) * 32)
  const across = count > 1 ? (index / (count - 1) - .5) * span : 0
  // Follow the pill's rounded edge when a resized node has little or no flat top.
  const radius = Math.min(item.width, item.height) / 2
  const edge = Math.max(0, Math.abs(across) - (item.width / 2 - radius))
  const inset = radius - Math.sqrt(Math.max(0, radius * radius - edge * edge))
  const offset = (item.height / 2 - inset) * (end === 'start' ? 1 : -1)
  return { x: item.x + item.width / 2 + Math.cos(angle) * across - Math.sin(angle) * offset,
    y: item.y + item.height / 2 + Math.sin(angle) * across + Math.cos(angle) * offset }
}
export function connectionPath(start: Point, end: Point) {
  const bend = Math.max(45, Math.abs(end.y - start.y) * .5)
  return `M ${start.x} ${start.y} C ${start.x} ${start.y + bend}, ${end.x} ${end.y - bend}, ${end.x} ${end.y}`
}
export function generationConnections<T extends Item>(elements: readonly T[]) {
  const live = new Map(elements.filter(e => !e.isDeleted).map(e => [e.id, e]))
  const connections = elements.flatMap(link => {
    if (link.isDeleted || !isGenerationConnection(link)) return []
    const source = live.get(link.startBinding?.elementId || ''), target = live.get(link.endBinding?.elementId || '')
    if (!source || !target || !hasBox(source) || !hasBox(target)) return []
    return [{ id: link.id, source, target, start: portPosition(source, 'start'), end: portPosition(target, 'end') }]
  })
  const counts = new Map<string, number>(), indices = new Map<string, number>()
  for (const { target } of connections) counts.set(target.id, (counts.get(target.id) || 0) + 1)
  for (const connection of connections) {
    const index = indices.get(connection.target.id) || 0
    connection.end = portPosition(connection.target, 'end', index, counts.get(connection.target.id))
    indices.set(connection.target.id, index + 1)
  }
  return connections
}
export function connectionTarget<T extends Item>(elements: readonly T[], end: 'start' | 'end', point: Point) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const item = elements[i]
    if (item.isDeleted || !hasBox(item)) continue
    const generator = !!item.customData?.muraGenerator
    const part = item.customData?.muraNotePart && item.groupIds?.[0]
    if (item.customData?.muraMesh || (end === 'end' ? !generator : generator || !(item.type === 'image' || item.type === 'text' && !item.containerId || item.customData?.muraNote || part))) continue
    const x = point.x - item.x - item.width / 2, y = point.y - item.y - item.height / 2, a = item.angle || 0
    if (Math.abs(x * Math.cos(a) + y * Math.sin(a)) > item.width / 2 + 16 || Math.abs(y * Math.cos(a) - x * Math.sin(a)) > item.height / 2 + 16) continue
    if (!part) return item
    const owner = elements.find(e => !e.isDeleted && e.groupIds?.[0] === part && e.customData?.muraNote === 'margin-callout')
    if (owner) return owner
  }
}

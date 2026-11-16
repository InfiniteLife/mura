interface Point { x: number; y: number }
interface Box extends Point { width: number; height: number; angle?: number }
interface Item {
  id: string; type: string; isDeleted?: boolean; x?: number; y?: number; width?: number; height?: number; angle?: number
  containerId?: string | null; customData?: Record<string, any> | null
  startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null
}
const hasBox = (item: Item): item is Item & Box => [item.x, item.y, item.width, item.height].every(Number.isFinite)
export const isGenerationConnection = (item: Item) => item.type === 'arrow' && item.customData?.muraLink === 'generation'
export function portPosition(item: Box, end: 'start' | 'end'): Point {
  const offset = item.height / 2 * (end === 'start' ? 1 : -1), angle = item.angle || 0
  return { x: item.x + item.width / 2 - Math.sin(angle) * offset, y: item.y + item.height / 2 + Math.cos(angle) * offset }
}
export function connectionPath(start: Point, end: Point) {
  const bend = Math.max(45, Math.abs(end.y - start.y) * .5)
  return `M ${start.x} ${start.y} C ${start.x} ${start.y + bend}, ${end.x} ${end.y - bend}, ${end.x} ${end.y}`
}
export function generationConnections<T extends Item>(elements: readonly T[]) {
  const live = new Map(elements.filter(e => !e.isDeleted).map(e => [e.id, e]))
  return elements.flatMap(link => {
    if (link.isDeleted || !isGenerationConnection(link)) return []
    const source = live.get(link.startBinding?.elementId || ''), target = live.get(link.endBinding?.elementId || '')
    if (!source || !target || !hasBox(source) || !hasBox(target)) return []
    return [{ id: link.id, source, target, start: portPosition(source, 'start'), end: portPosition(target, 'end') }]
  })
}
export function connectionTarget<T extends Item>(elements: readonly T[], end: 'start' | 'end', point: Point) {
  return [...elements].reverse().find(item => {
    if (item.isDeleted || !hasBox(item)) return false
    const generator = !!item.customData?.muraGenerator
    if (end === 'end' ? !generator : generator || !(item.type === 'image' || item.type === 'text' && !item.containerId || item.customData?.muraNote)) return false
    const x = point.x - item.x - item.width / 2, y = point.y - item.y - item.height / 2, a = item.angle || 0
    return Math.abs(x * Math.cos(a) + y * Math.sin(a)) <= item.width / 2 + 16 && Math.abs(y * Math.cos(a) - x * Math.sin(a)) <= item.height / 2 + 16
  })
}

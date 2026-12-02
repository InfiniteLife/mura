import type { ExcalidrawLinearElement } from '@excalidraw/excalidraw/element/types'

type Box = { x: number; y: number; width: number; height: number; angle?: number }
const point = (x: number, y: number) => [x, y] as ExcalidrawLinearElement['points'][number]
export const calloutTextWidth = 270

// Lay out in the body's axes. Excalidraw rotates each element about its own
// center, but a line's x/y denotes its first point, not its top-left corner.
export function calloutMarks(heading: Box, body: Box, scale: number) {
  const angle = body.angle ?? 0, c = Math.cos(angle), s = Math.sin(angle)
  const cx = body.x + body.width / 2, cy = body.y + body.height / 2
  const dx = heading.x + heading.width / 2 - cx, dy = heading.y + heading.height / 2 - cy
  const hx = c * dx + s * dy, hy = c * dy - s * dx
  const relative = (heading.angle ?? 0) - angle, hc = Math.abs(Math.cos(relative)), hs = Math.abs(Math.sin(relative))
  const hw = (hc * heading.width + hs * heading.height) / 2, hh = (hs * heading.width + hc * heading.height) / 2
  const spine = Math.min(-body.width / 2, hx - hw) - 15 * scale
  const top = Math.min(-body.height / 2, hy - hh) - 6 * scale, bottom = Math.max(body.height / 2, hy + hh) + 4 * scale
  const mid = (top + bottom) / 2, height = bottom - top, tip = 9 * scale, lead = 30 * scale, radius = 5 * scale
  function bounds(x: number, y: number, w: number, h: number) {
    return { x: cx + c*x - s*y - w/2, y: cy + s*x + c*y - h/2, width: w, height: h }
  }
  const bracket = bounds(spine + tip/2, mid, tip, height)
  return {
    bracket: { ...bracket, x: bracket.x + tip, points: [point(0, 0), point(-tip, 0), point(-tip, height), point(0, height)] },
    leader: { ...bounds(spine - lead/2, mid, lead, 0), points: [point(0, 0), point(lead, 0)] },
    anchor: bounds(spine - lead - radius, mid, 2*radius, 2*radius),
  }
}

interface Rect { left: number; right: number; top: number; bottom: number }
interface Camera { scrollX: number; scrollY: number; zoom: { value: number } }

// Screen pixels to move the stack actions right so the editor's side panel does not cover them.
// `anchor` is in board units: the selection's left and right edges and the bottom edge of the actions.
export function stackActionsShift(anchor: { x: number; right: number; y: number }, size: { width: number; height: number }, panel: Rect | null, camera: Camera) {
  if (!panel) return 0
  const z = camera.zoom.value, left = (anchor.x + camera.scrollX) * z, bottom = (anchor.y + camera.scrollY) * z
  if ((anchor.right + camera.scrollX) * z <= 0) return 0
  const covered = left < panel.right && left + size.width > panel.left && bottom > panel.top && bottom - size.height < panel.bottom
  return covered ? panel.right + 8 - left : 0
}

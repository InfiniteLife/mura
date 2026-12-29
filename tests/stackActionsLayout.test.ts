import { describe, expect, it } from 'vitest'
import { stackActionsShift } from '../src/board/stackActionsLayout'

const panel = { left: 12, right: 212, top: 72, bottom: 420 }
const size = { width: 80, height: 26 }
const camera = (scrollX = 0, scrollY = 0, value = 1) => ({ scrollX, scrollY, zoom: { value } })

describe('stack actions beside the properties panel', () => {
  it('moves clear of the panel when it would be covered', () => {
    expect(stackActionsShift({ x: 160, right: 440, y: 270 }, size, panel, camera())).toBe(60)
  })
  it('uses screen position, not board position', () => {
    // Board x 300 lands at screen x 100 at half zoom.
    expect(stackActionsShift({ x: 300, right: 900, y: 500 }, size, panel, camera(-100, 0, .5))).toBe(120)
  })
  it('stays put when the panel is hidden, beside it, above it or below it', () => {
    expect(stackActionsShift({ x: 160, right: 440, y: 270 }, size, null, camera())).toBe(0)
    expect(stackActionsShift({ x: 230, right: 440, y: 270 }, size, panel, camera())).toBe(0)
    expect(stackActionsShift({ x: 160, right: 440, y: 60 }, size, panel, camera())).toBe(0)
    expect(stackActionsShift({ x: 160, right: 440, y: 460 }, size, panel, camera())).toBe(0)
  })
  it('does not surface actions for a selection that is off screen', () => {
    expect(stackActionsShift({ x: 0, right: 300, y: 270 }, size, panel, camera(-310))).toBe(0)
  })
})

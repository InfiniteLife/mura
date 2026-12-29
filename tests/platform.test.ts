import { expect, test } from 'vitest'
import { keyNames } from '../src/board/platform'
import { isFingerScroll, wheelDistance, wheelScale } from '../src/board/wheelEvents'

test('shortcuts use the key names of the keyboard in front of the user', () => {
  expect(keyNames('Copy file URI (Alt+Shift+C)', true)).toBe('Copy file URI (Option+Shift+C)')
  expect(keyNames('Paste an image with Ctrl+V. Altitude and Ctrl+S stay readable.', true)).toBe('Paste an image with Cmd+V. Altitude and Cmd+S stay readable.')
  expect(keyNames('Save now (Ctrl+S), Alt+Left', false)).toBe('Save now (Ctrl+S), Alt+Left')
})

const wheel = (deltaY: number, held: Partial<Parameters<typeof isFingerScroll>[0]> = {}) => ({ deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, ...held })

test('a trackpad pinch on a Mac follows the fingers; Ctrl with a mouse wheel still zooms in finer steps', () => {
  // Chromium splits a pinch to twice the size into many small steps that add up to -100 * log(2).
  const steps = Array.from({ length: 40 }, () => wheelScale(wheel(-100 * Math.log(2) / 40, { ctrlKey: true }), 900, false, false, true))
  expect(steps.reduce((zoom, step) => zoom * step)).toBeCloseTo(2, 6)
  const notch = wheelScale(wheel(-100), 900, false, false, true), fine = wheelScale(wheel(-100, { ctrlKey: true }), 900, true, false, true)
  expect(notch).toBeCloseTo(1.1, 6)
  expect(fine).toBeCloseTo(1.1 ** 0.2, 6)
  expect(wheelScale(wheel(-100, { metaKey: true }), 900, false, false, true)).toBeCloseTo(fine, 6)
  // Fingers with Cmd zoom as far as the wheel does. A Magic Mouse has no other way to zoom.
  expect(wheelScale(wheel(-100, { metaKey: true }), 900, false, true, true)).toBeCloseTo(notch, 6)
  // Windows keeps its behavior whether or not the key press was seen.
  expect(wheelScale(wheel(-100, { ctrlKey: true }), 900, false, false, false)).toBeCloseTo(fine, 6)
})

test('two fingers on a Mac trackpad are told apart from a mouse wheel', () => {
  const fingers = (x: number, y: number) => wheel(y, { deltaX: x, wheelDeltaX: -3 * x, wheelDeltaY: -3 * y })
  for (const event of [fingers(0, 1), fingers(-4, 0), fingers(12, -7), fingers(3, 40)]) expect(isFingerScroll(event, false, true)).toBe(true)
  // Chromium cuts the fraction off, so 62.999996 arrives as 62.
  expect(isFingerScroll(wheel(-21, { wheelDeltaY: 62 }), false, true)).toBe(true)
  // Notches of a wheel, from slow to fast.
  for (const [distance, notches] of [[4.000244140625, 1], [12, 1], [92, 1], [444, 4]]) expect(isFingerScroll(wheel(distance, { wheelDeltaY: -120 * notches }), false, true)).toBe(false)
  // 40 pixels for one notch is ambiguous: a wheel, unless fingers are already moving.
  expect(isFingerScroll(fingers(0, -40), false, true)).toBe(false)
  expect(isFingerScroll(fingers(0, -40), true, true)).toBe(true)
  expect(isFingerScroll(fingers(12, -7), true, false)).toBe(false)
})

test('a slow notch of a mouse wheel counts as much on a Mac as on Windows', () => {
  expect(wheelDistance(wheel(-4.000244140625), 900, false, true)).toBe(-100)
  expect(wheelDistance(wheel(444), 900, false, true)).toBe(444)
  expect(wheelDistance(wheel(3), 900, true, true)).toBe(3)
  expect(wheelDistance(wheel(0), 900, false, true)).toBeCloseTo(0)
  expect(wheelDistance(wheel(4), 900, false, false)).toBe(4)
})

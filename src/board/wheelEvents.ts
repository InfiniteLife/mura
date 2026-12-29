import { isMac } from './platform'

type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey'> & { wheelDeltaX?: number; wheelDeltaY?: number }

/** Whether fingers on a Mac trackpad or a Magic Mouse sent this event, and not a mouse wheel. */
export function isFingerScroll({ deltaX, deltaY, wheelDeltaX = 0, wheelDeltaY = 0 }: Wheel, scrolling: boolean, mac = isMac) {
  // Chromium reports fingers in whole pixels, with a wheelDelta three times as large. A wheel gets 120
  // for each notch and a distance that depends on its speed.
  const whole = (delta: number, wheelDelta: number) => Number.isInteger(delta) && Math.abs(wheelDelta + 3 * delta) <= 1
  // A notch that moves exactly 40 pixels looks the same, but fingers don't start with a jump like that.
  return mac && whole(deltaX, wheelDeltaX) && whole(deltaY, wheelDeltaY) && (scrolling || deltaX !== 0 || deltaY % 40 !== 0)
}

/** How far a wheel event scrolls, in pixels. */
export function wheelDistance({ deltaY, deltaMode }: Wheel, page: number, fingers: boolean, mac = isMac) {
  const distance = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? page : 1)
  // A slow notch is only 4 pixels on a Mac. On Windows it is 100.
  return mac && !fingers ? Math.sign(distance) * Math.max(Math.abs(distance), 100) : distance
}

/** How much one wheel event zooms the board. */
export function wheelScale(event: Wheel, page: number, controlHeld: boolean, fingers: boolean, mac = isMac) {
  // A Mac reports a trackpad pinch as scrolling with Ctrl, although nobody holds the key.
  // Chromium sends 100 * log(scale), so this follows the fingers exactly.
  if (mac && event.ctrlKey && !controlHeld) return Math.exp(-event.deltaY / 100)
  // Fingers are already precise. Only a wheel needs the finer steps.
  const sensitivity = (event.ctrlKey || event.metaKey) && !fingers ? 0.2 : 1
  return Math.exp(-wheelDistance(event, page, fingers, mac) * Math.log(1.1) / 100 * sensitivity)
}

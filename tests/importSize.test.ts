import { describe, expect, it } from 'vitest'
import { getImportSize } from '../src/renderer/src/board/importSize'

describe('initial image display size', () => {
  it.each([
    [3840, 2160, 1, 480, 270],
    [3840, 2160, 0.5, 960, 540],
    [200, 100, 1, 200, 100],
    [10000, 100, 1, 480, 4.8],
    [1200, 2400, 2, 120, 240],
  ])('sizes %s x %s at zoom %s without changing aspect', (w, h, z, ew, eh) => {
    expect(getImportSize(w, h, z)).toEqual({ w: ew, h: eh })
  })
  it.each([0, -1, NaN, Infinity])('rejects invalid dimensions/zoom %s', value => {
    expect(() => getImportSize(value, 100, 1)).toThrow()
    expect(() => getImportSize(100, value, 1)).toThrow()
    expect(() => getImportSize(100, 100, value)).toThrow()
  })
})

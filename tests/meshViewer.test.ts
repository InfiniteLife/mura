import { Box3, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { framing, localCamera, worldCamera } from '../src/board/mesh/framing'
test('an offset planar model has finite framing and saved camera survives a scale change', () => {
  const bounds = new Box3(new Vector3(25, 8, 6), new Vector3(25, 12, 12))
  const { center, radius } = framing(bounds)
  expect(center.toArray()).toEqual([25,10,9])
  expect(radius).toBeGreaterThan(3)
  const saved = localCamera(center.clone().addScalar(radius), center, center, radius)
  const restored = worldCamera(saved, new Vector3(), 2)
  expect(restored.eye.distanceTo(new Vector3(2,2,2))).toBeLessThan(1e-12); expect(restored.target.length()).toBe(0)
  expect(() => framing(new Box3())).toThrow(/visible/i)
})

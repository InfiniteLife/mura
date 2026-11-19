import { Box3, Vector3 } from 'three'
import type { MeshCamera } from '../../shared/mesh'
export function framing(bounds: Box3) {
  const center = bounds.getCenter(new Vector3()), radius = bounds.getSize(new Vector3()).length() / 2
  if (bounds.isEmpty() || !Number.isFinite(radius) || !center.toArray().every(Number.isFinite) || radius <= 0) throw new Error('Model has no visible mesh bounds.')
  return { center, radius }
}
export function localCamera(eye: Vector3, target: Vector3, center: Vector3, radius: number): MeshCamera {
  const encode = (p: Vector3) => p.clone().sub(center).divideScalar(radius).toArray() as [number,number,number]
  return { eye: encode(eye), target: encode(target) }
}
export function worldCamera(camera: MeshCamera, center: Vector3, radius: number) {
  const decode = (v: number[]) => new Vector3().fromArray(v).multiplyScalar(radius).add(center)
  return { eye: decode(camera.eye), target: decode(camera.target) }
}

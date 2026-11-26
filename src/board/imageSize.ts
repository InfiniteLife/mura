export type ImageSize = { width: number; height: number }

export function scaleToFit(image: ImageSize, bounds: ImageSize) {
  return Math.min(bounds.width / image.width, bounds.height / image.height)
}

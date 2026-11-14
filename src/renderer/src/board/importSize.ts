export function getImportSize(width: number, height: number, zoom: number): { w: number; h: number } {
  if (![width, height, zoom].every(value => Number.isFinite(value) && value > 0)) {
    throw new RangeError('Image dimensions and zoom must be finite and positive')
  }
  const scale = Math.min(1, 480 / (Math.max(width, height) * zoom))
  return { w: width * scale, h: height * scale }
}

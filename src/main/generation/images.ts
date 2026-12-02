const maxImageBytes = 128 * 1024 * 1024

export function imageMime(data: Buffer): string {
  if (!data.length || data.length > maxImageBytes) throw new Error('Generated image is empty or exceeds 128 MiB.')
  if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'image/jpeg'
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  throw new Error('The provider did not return a PNG, JPEG, or WebP image.')
}
export async function responseBytes(response: Response, limit = maxImageBytes, requireSuccess = true): Promise<Buffer> {
  if (requireSuccess && !response.ok) throw new Error(`Provider request failed: HTTP ${response.status}.`)
  if (!response.body) throw new Error('Provider returned an empty response.')
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > limit) { await reader.cancel(); throw new Error('Provider response exceeds the supported size.') }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  return Buffer.concat(chunks, total)
}

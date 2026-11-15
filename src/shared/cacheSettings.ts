export interface CacheSettings { boardCount: number; imageMemoryMiB: number; fileMemoryMiB: number; fileCount: number }
export const defaultCacheSettings: CacheSettings = { boardCount: 3, imageMemoryMiB: 256, fileMemoryMiB: 192, fileCount: 512 }
export const cacheSettingRanges: Record<keyof CacheSettings, { min: number; max: number }> = {
  boardCount: { min: 1, max: 100 }, imageMemoryMiB: { min: 0, max: 65536 },
  fileMemoryMiB: { min: 0, max: 16384 }, fileCount: { min: 0, max: 100000 },
}
export function validateCacheSettings(value: unknown): CacheSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid cache settings')
  const input = value as Record<string, unknown>, result = { ...defaultCacheSettings }
  for (const key of Object.keys(cacheSettingRanges) as (keyof CacheSettings)[]) {
    const limit = input[key], range = cacheSettingRanges[key]
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < range.min || limit > range.max) throw new Error(`Invalid cache limit ${key}: use a whole number from ${range.min} to ${range.max}`)
    result[key] = limit
  }
  return result
}

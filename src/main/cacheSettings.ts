import { join } from 'node:path'
import { defaultCacheSettings, validateCacheSettings, type CacheSettings } from '../shared/cacheSettings'
import { atomicWrite, optionalText } from './projectStore'

export async function readCacheSettings(root: string): Promise<{ settings: CacheSettings; warning?: string }> {
  try {
    const text = await optionalText(join(root, 'cache-settings.json'))
    return { settings: text === null ? { ...defaultCacheSettings } : validateCacheSettings(JSON.parse(text)) }
  } catch (error) {
    return { settings: { ...defaultCacheSettings }, warning: `Cache settings could not be read; default limits are in use. Open Settings to save new limits. ${String(error)}` }
  }
}
export async function writeCacheSettings(root: string, value: unknown): Promise<CacheSettings> {
  const settings = validateCacheSettings(value)
  await atomicWrite(join(root, 'cache-settings.json'), JSON.stringify(settings, null, 2) + '\n')
  return settings
}

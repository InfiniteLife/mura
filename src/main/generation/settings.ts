import { join } from 'node:path'
import { atomicWrite, optionalText } from '../projectStore'
import { defaultGenerationSettings, validateGenerationSettings, type GenerationSettings } from '../../shared/generation'
export function authorizeCodexPath(requested: string, current: string, chosen?: string): string {
  if (requested !== '' && requested !== current && requested !== chosen) throw new Error('Choose the Codex executable using the native file chooser.')
  return requested
}

export async function readGenerationSettings(root: string): Promise<{ settings: GenerationSettings; warning?: string }> {
  try {
    const text = await optionalText(join(root, 'generation-settings.json'))
    return { settings: text === null ? { ...defaultGenerationSettings } : validateGenerationSettings(JSON.parse(text)) }
  } catch (error) {
    return { settings: { ...defaultGenerationSettings }, warning: `Generation settings could not be read. Configure them again before generating. ${String(error)}` }
  }
}
export async function writeGenerationSettings(root: string, value: unknown): Promise<GenerationSettings> {
  const settings = validateGenerationSettings(value)
  await atomicWrite(join(root, 'generation-settings.json'), JSON.stringify(settings, null, 2) + '\n')
  return settings
}

export interface ToolSettings { showAll: boolean; imageGeneration: boolean; tripo?: boolean }

export const tripoEnabled = (settings:ToolSettings) => settings.showAll || settings.tripo === true

export function imageGenerationEnabled(settings: ToolSettings): boolean {
  return settings.showAll || settings.imageGeneration
}

export function validateToolSettings(value: unknown): ToolSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    !('showAll' in value) || typeof value.showAll !== 'boolean' ||
    !('imageGeneration' in value) || typeof value.imageGeneration !== 'boolean' ||
    ('tripo' in value && typeof value.tripo !== 'boolean') ||
    Object.keys(value).some(key => key !== 'showAll' && key !== 'imageGeneration' && key !== 'tripo')) {
    throw new Error('Invalid tool settings. Choose which tools to enable and save again.')
  }
  return { showAll: value.showAll, imageGeneration: value.imageGeneration, ...('tripo' in value && {tripo:value.tripo as boolean}) }
}

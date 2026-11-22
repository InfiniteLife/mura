export interface ToolSettings { showAll: boolean; imageGeneration: boolean }

export function imageGenerationEnabled(settings: ToolSettings): boolean {
  return settings.showAll || settings.imageGeneration
}

export function validateToolSettings(value: unknown): ToolSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    !('showAll' in value) || typeof value.showAll !== 'boolean' ||
    !('imageGeneration' in value) || typeof value.imageGeneration !== 'boolean' ||
    Object.keys(value).some(key => key !== 'showAll' && key !== 'imageGeneration')) {
    throw new Error('Invalid tool settings. Choose which tools to enable and save again.')
  }
  return { showAll: value.showAll, imageGeneration: value.imageGeneration }
}

import { flag, imageSlot, promptSlot, type TripoConfig, type TripoInputs } from './tripoCatalogSchema'

export const studioModels = ['v3.1-20260211', 'Nexus-v2.0-20260801'] as const
export const isStudioStep = (id: string) => id === 'studio-text-to-model' || id === 'studio-image-to-model'

export function studioStage(config: TripoConfig) {
  return {
    slots: config.operation === 'studio-text-to-model' ? [promptSlot(true)] : [imageSlot('image', 'Reference image', 1)],
    fields: [flag('texture', 'Generate textures', false, { required: true })],
    note: 'Uses your personal Studio account through MCP. Tripo Studio free trials and creative retries do not apply.',
  }
}

export function studioRequest(config: TripoConfig, inputs: TripoInputs) {
  if (Array.from(inputs.prompt).length > 2000) throw new Error('Studio text-to-mesh prompts allow up to 2000 characters.')
  return {
    family: config.model === studioModels[0] ? 'hd' : 'smart_mesh', model_version: config.model,
    texture: config.settings.texture ?? false,
    ...(config.operation === 'studio-text-to-model' ? { prompt_text: inputs.prompt } : { image_key: inputs.images[0].value }),
  }
}

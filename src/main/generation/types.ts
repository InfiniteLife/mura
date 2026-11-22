import type { GenerationConfig, GenerationSettings } from '../../shared/generation'

export interface ProviderInput {
  prompt: string
  references: { path: string; name: string; mimeType: string }[]
  directory: string
  config: GenerationConfig
  settings: GenerationSettings
  signal: AbortSignal
  progress(message: string, value?: number): void
}
export interface ProviderResult {
  images: { name: string; mimeType: string; data: Buffer }[]
  revisedPrompt?: string
}
export type GenerationProviderRun = (input: ProviderInput) => Promise<ProviderResult>
export type RegisterGenerationHandler = (name: string, action: (...args: any[]) => unknown) => void

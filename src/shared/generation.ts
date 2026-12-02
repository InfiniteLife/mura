import { validateTripoConfig, type TripoConfig } from './tripoCatalog'

export type GenerationProvider = 'codex' | 'comfyui' | 'tripo'
export type ComfyWorkflow = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>
export interface WorkflowBinding { nodeId: string; input: string }
export interface GenerationConfig {
  version: 1
  provider: GenerationProvider
  prompt: string
  tripo?: TripoConfig
  workflow?: { name: string; graph: ComfyWorkflow; promptInput?: WorkflowBinding; imageInputs: WorkflowBinding[]; libraryId?: string }
}
export type SavedWorkflow = NonNullable<GenerationConfig['workflow']>
export interface WorkflowReadiness { state: 'ready' | 'missing-models' | 'incompatible' | 'unchecked'; message: string }
export interface WorkflowSummary { id: string; name: string; description: string; source: 'built-in' | 'custom'; readiness: WorkflowReadiness }
export interface GenerationReference { elementId: string; name: string; mimeType: string; dataURL: string }
export interface GenerationStackTarget { coverId: string; collectionId: string }
export interface GenerationRequest {
  generatorId: string
  config: GenerationConfig
  prompt: string
  sourceIds: string[]
  references: GenerationReference[]
  stackTarget?: GenerationStackTarget
}
export interface GenerationSettings { codexPath: string; comfyUrl: string; comfyInstallationId?: string; comfyAutoStart?: boolean }
export const defaultGenerationSettings: GenerationSettings = { codexPath: '', comfyUrl: 'http://127.0.0.1:8188', comfyInstallationId: '', comfyAutoStart: false }
export interface ComfyInstallation { id: string; name: string; directory: string; modelDirectory: string; suggestedUrl: string }
export interface ComfyStatus { state: 'stopped' | 'starting' | 'ready' | 'failed'; message: string; url: string }
export interface GenerationOutput { id: string; name: string; mimeType: string; bytes: number }
export interface GenerationJob {
  id: string
  projectId: string
  boardId: string
  generatorId: string
  provider: GenerationProvider
  prompt: string
  sourceIds: string[]
  stackTarget?: GenerationStackTarget
  createdAt: number
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted' | 'imported'
  message: string
  progress?: number
  outputs: GenerationOutput[]
  error?: string
  revisedPrompt?: string
}
export interface ComfyInput {
  nodeId: string
  input: string
  title: string
  kind: 'text' | 'image'
}
export interface ComfyParameter {
  nodeId: string; input: string; title: string
  kind: 'string' | 'number' | 'boolean' | 'choice'
  choices?: (string | number)[]; min?: number; max?: number; step?: number
}
export interface WorkflowImport { name: string; graph: ComfyWorkflow; inputs: ComfyInput[]; parameters: ComfyParameter[] }

export const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value)
export const isGenerationStackTarget = (value: unknown): value is GenerationStackTarget => object(value) &&
  [value.coverId, value.collectionId].every(id => typeof id === 'string' && id.length > 0 && id.length <= 1000)
function requireValue(value: unknown, message: string): asserts value { if (!value) throw new Error(message) }
export function validateComfyWorkflow(value: unknown): ComfyWorkflow {
  requireValue(object(value) && !Array.isArray(value.nodes) && Object.keys(value).length > 0, 'Choose a ComfyUI API-format workflow: File > Export (API), not the canvas export.')
  requireValue(Object.keys(value).length <= 2000 && JSON.stringify(value).length <= 4 * 1024 * 1024, 'Workflow is too large (maximum 2,000 nodes / 4 MiB).')
  for (const [id, node] of Object.entries(value)) {
    requireValue(id.length > 0 && object(node) && typeof node.class_type === 'string' && object(node.inputs), 'Invalid ComfyUI API-format node.')
    for (const input of Object.values(node.inputs)) if (Array.isArray(input)) {
      requireValue(input.length === 2 && typeof input[0] === 'string' && Number.isInteger(input[1]) && input[1] >= 0 && Object.hasOwn(value, input[0]), `Workflow node ${id} has a missing or invalid connection.`)
    }
  }
  return structuredClone(value) as ComfyWorkflow
}
export function validateGenerationConfig(value: unknown): GenerationConfig {
  requireValue(object(value) && value.version === 1 && ['codex', 'comfyui', 'tripo'].includes(value.provider) && typeof value.prompt === 'string' && value.prompt.length <= 100000, 'Invalid generation settings.')
  const config: GenerationConfig = { version: 1, provider: value.provider, prompt: value.prompt }
  if (value.tripo !== undefined) {
    config.tripo = validateTripoConfig(value.tripo)
    requireValue(['text-to-image', 'image-to-image'].includes(config.tripo.operation), 'Use a separate Tripo step for this operation.')
  }
  requireValue(config.provider !== 'tripo' || config.tripo, 'Choose Tripo image settings before generating.')
  if (value.workflow !== undefined) {
    const workflow = value.workflow
    requireValue(object(workflow) && typeof workflow.name === 'string' && Array.isArray(workflow.imageInputs), 'Invalid workflow configuration.')
    const graph = validateComfyWorkflow(workflow.graph)
    const binding = (input: unknown): WorkflowBinding => {
      requireValue(object(input) && typeof input.nodeId === 'string' && typeof input.input === 'string' && Object.hasOwn(graph, input.nodeId) && Object.hasOwn(graph[input.nodeId].inputs, input.input), 'Workflow input binding is missing.')
      return { nodeId: input.nodeId, input: input.input }
    }
    config.workflow = { name: workflow.name, graph, imageInputs: workflow.imageInputs.map(binding) }
    if (workflow.libraryId !== undefined) {
      requireValue(typeof workflow.libraryId === 'string' && /^[a-z0-9-]{1,100}$/.test(workflow.libraryId), 'Invalid workflow library identity.')
      config.workflow.libraryId = workflow.libraryId
    }
    if (workflow.promptInput !== undefined) config.workflow.promptInput = binding(workflow.promptInput)
  }
  return config
}
export function validateGenerationSettings(value: unknown): GenerationSettings {
  requireValue(object(value) && typeof value.codexPath === 'string' && value.codexPath.length <= 4096 && typeof value.comfyUrl === 'string', 'Invalid generation connection settings.')
  let url: URL
  try { url = new URL(value.comfyUrl) } catch { throw new Error('Enter a local ComfyUI URL, for example http://127.0.0.1:8188.') }
  requireValue(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
    'This connector currently accepts only local loopback HTTP URLs without credentials or paths.')
  requireValue(value.comfyInstallationId === undefined || typeof value.comfyInstallationId === 'string' && /^[a-z0-9-]{0,80}$/.test(value.comfyInstallationId), 'Invalid ComfyUI installation selection.')
  requireValue(value.comfyAutoStart === undefined || typeof value.comfyAutoStart === 'boolean', 'Invalid ComfyUI startup preference.')
  requireValue(!value.comfyAutoStart || !!value.comfyInstallationId, 'Choose an installation before enabling automatic startup.')
  return { codexPath: value.codexPath.trim(), comfyUrl: url.origin, comfyInstallationId: value.comfyInstallationId || '', comfyAutoStart: value.comfyAutoStart ?? false }
}

import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWrite, optionalText } from '../projectStore'
import { object, validateGenerationConfig, type ComfyWorkflow, type SavedWorkflow, type WorkflowReadiness } from '../../shared/generation'

interface Entry { id: string; name: string; description: string; source: 'built-in' | 'custom'; workflow: SavedWorkflow }
interface Library { version: 1; entries: Entry[]; lastDirectory?: string }
function workflow(value: unknown): SavedWorkflow { return validateGenerationConfig({ version: 1, provider: 'comfyui', prompt: '', workflow: value }).workflow! }

export function workflowReadiness(graph: ComfyWorkflow, catalog: Record<string, any>): WorkflowReadiness {
  const missing: string[] = []
  for (const node of Object.values(graph)) {
    const definition = catalog[node.class_type]
    if (!object(definition)) return { state: 'incompatible', message: `Missing node: ${node.class_type}. Configure this workflow in ComfyUI first.` }
    if (definition.api_node) return { state: 'incompatible', message: 'This workflow uses paid partner nodes, not local inference.' }
    const fields = { ...definition.input?.required, ...definition.input?.optional }
    for (const [key, value] of Object.entries(node.inputs)) {
      const field = fields[key]
      if (Array.isArray(value) || !Array.isArray(field?.[0]) || field[1]?.image_upload || node.class_type === 'LoadImage' && key === 'image') continue
      if (!field[0].includes(value)) {
        if (/Loader|Lora/i.test(node.class_type) && /name|model/i.test(key)) missing.push(String(value))
        else return { state: 'incompatible', message: `${node._meta?.title || node.class_type}: ${key} is not supported by this installation.` }
      }
    }
  }
  return missing.length ? { state: 'missing-models', message: `Missing models: ${[...new Set(missing)].join(', ')}` }
    : { state: 'ready', message: 'Required nodes and model files are available.' }
}

export class WorkflowLibrary {
  constructor(private readonly appRoot: string, private readonly userData: string) {}
  private get path() { return join(this.userData, 'workflow-library.json') }
  private async read(): Promise<Library> {
    try {
      const text = await optionalText(this.path)
      if (text === null) return { version: 1, entries: [] }
      if (text.length > 8 * 1024 * 1024) throw new Error('Library exceeds 8 MiB.')
      const value: unknown = JSON.parse(text)
      if (!object(value) || value.version !== 1 || !Array.isArray(value.entries) || value.entries.length > 100 ||
        value.lastDirectory !== undefined && typeof value.lastDirectory !== 'string') throw new Error('Invalid library structure.')
      return { version: 1, lastDirectory: value.lastDirectory, entries: value.entries.map((entry: unknown) => {
        if (!object(entry) || typeof entry.id !== 'string' || !/^custom-[a-z0-9-]+$/.test(entry.id) || typeof entry.name !== 'string') throw new Error('Invalid saved workflow.')
        return { id: entry.id, name: entry.name, description: 'Your saved workflow', source: 'custom', workflow: workflow(entry.workflow) }
      }) }
    } catch (error) { throw new Error(`The workflow library could not be read. Existing presets were not overwritten. ${String(error)}`) }
  }
  private async write(value: Library) {
    const text = JSON.stringify(value, null, 2) + '\n'
    if (value.entries.length > 100 || text.length > 8 * 1024 * 1024) throw new Error('Workflow library is full (100 workflows / 8 MiB).')
    await atomicWrite(this.path, text)
  }
  private async builtins(): Promise<Entry[]> {
    const read = async (name: string) => JSON.parse(await readFile(join(this.appRoot, 'examples/generation', name), 'utf8')) as ComfyWorkflow
    const qwen = await read('qwen-image-21-api.json'), qwenEdit = structuredClone(qwen)
    qwenEdit.reference = { class_type: 'LoadImage', inputs: { image: 'reference.png' }, _meta: { title: 'Image from Mura' } }
    qwenEdit.prompt.inputs['images.image_1'] = ['reference', 0]
    const definitions = [
      { id: 'z-image-text', name: 'Create image - fast', description: 'Z-Image Turbo. Text to image in 8 steps.', graph: await read('z-image-turbo-api.json'), input: 'text', edit: false },
      { id: 'qwen-image-text', name: 'Create image - Qwen', description: 'Qwen Image 2.1. Direct prompts, no extra prompt-enhancer model.', graph: qwen, input: 'prompt', edit: false },
      { id: 'qwen-image-edit', name: 'Edit image', description: 'Qwen Image 2.1. Connect one image and describe the change. Preserves its aspect ratio.', graph: qwenEdit, input: 'prompt', edit: true },
      { id: 'z-image-variation', name: 'Image variation - fast', description: 'Z-Image Turbo. Reinterpret one image; not instruction-based editing.', graph: await read('z-image-turbo-img2img-api.json'), input: 'text', edit: true },
    ]
    return definitions.map(item => ({ id: item.id, name: item.name, description: item.description, source: 'built-in',
      workflow: workflow({ name: item.name, libraryId: item.id, graph: item.graph, promptInput: { nodeId: 'prompt', input: item.input },
        imageInputs: item.edit ? [{ nodeId: 'reference', input: 'image' }] : [] }) }))
  }
  async entries(): Promise<Entry[]> { return [...await this.builtins(), ...(await this.read()).entries] }
  async load(id: string): Promise<SavedWorkflow> {
    const entry = (await this.entries()).find(entry => entry.id === id)
    if (!entry) throw new Error('This workflow is no longer in your library. Choose another workflow.')
    return workflow({ ...entry.workflow, name: entry.name, libraryId: entry.id })
  }
  async save(name: string, value: SavedWorkflow, id?: string): Promise<Entry> {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) throw new Error('Enter a workflow name between 1 and 100 characters.')
    const library = await this.read()
    if (id && !library.entries.some(entry => entry.id === id)) throw new Error('Only a saved custom workflow can be updated.')
    const entry: Entry = { id: id || `custom-${randomUUID()}`, name: name.trim(), description: 'Your saved workflow', source: 'custom', workflow: workflow(value) }
    entry.workflow.name = entry.name; entry.workflow.libraryId = entry.id
    library.entries = [...library.entries.filter(item => item.id !== entry.id), entry]
    await this.write(library)
    return entry
  }
  async importDirectory(): Promise<string> {
    const saved = (await this.read()).lastDirectory
    if (saved) { try { if ((await stat(saved)).isDirectory()) return saved } catch { /* The previous import folder may have moved. */ } }
    return join(this.appRoot, 'examples/generation')
  }
  async rememberDirectory(directory: string) { const library = await this.read(); library.lastDirectory = directory; await this.write(library) }
}

import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SceneElement, ImageFile } from '../../shared/project'
import { isGenerationStackTarget, object, validateGenerationConfig, validateGenerationSettings, type GenerationJob, type GenerationRequest, type GenerationSettings } from '../../shared/generation'
import { importedGenerationOutputs } from '../../shared/generationOutputs'
import type { GenerationProviderRun } from './types'
import { atomicWrite, optionalText } from '../projectStore'
import { imageMime } from './images'

export interface JobOrigin { root: string; projectId: string; boardId: string }
interface StoredJob { version: 1; root: string; job: GenerationJob; staging?: true }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const suffix = (mime: string) => ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' })[mime]

export class GenerationJobs {
  private records = new Map<string, StoredJob>()
  private restored?: Promise<void>
  private running?: { id: string; controller: AbortController; done: Promise<void> }
  private closed = false
  private directory: string
  constructor(root: string, private providers: Record<'codex' | 'comfyui', GenerationProviderRun>, private changed = () => {}) {
    this.directory = join(root, 'generation-jobs')
  }
  // Reading history may repair an interrupted job. Do not touch it until an
  // enabled action requests it; that action also observes restoration failures.
  private get ready() { return this.restored ??= this.restore() }
  get isRunning() { return !!this.running }
  private async restore() {
    await mkdir(this.directory, { recursive: true })
    for (const entry of await readdir(this.directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !uuid.test(entry.name)) continue
      const path = join(this.directory, entry.name, 'job.json'), text = await optionalText(path)
      if (text === null) continue // A crash before the initial record was written.
      const stored = JSON.parse(text) as StoredJob, job = stored?.job
      if (stored.version !== 1 || typeof stored.root !== 'string' || !object(job) || job.id !== entry.name ||
        !['running', 'completed', 'failed', 'cancelled', 'interrupted', 'imported'].includes(job.status) ||
        !(['projectId', 'boardId', 'generatorId', 'prompt', 'message'] as const).every(key => typeof job[key] === 'string') ||
        !['codex', 'comfyui'].includes(job.provider) || !Number.isFinite(job.createdAt) ||
        !Array.isArray(job.sourceIds) || job.sourceIds.some(id => typeof id !== 'string') ||
        job.stackTarget !== undefined && (!isGenerationStackTarget(job.stackTarget) || !job.sourceIds.includes(job.stackTarget.coverId)) ||
        !Array.isArray(job.outputs) || job.outputs.length > 8 || job.outputs.some(o => !object(o) || !uuid.test(o.id) || !suffix(o.mimeType) || typeof o.name !== 'string' || !Number.isSafeInteger(o.bytes) || o.bytes <= 0 || o.bytes > 128 * 1024 * 1024)) {
        throw new Error(`Generation history is unreadable: ${path}. Existing output files were kept.`)
      }
      this.records.set(job.id, stored)
      if (job.status === 'running') {
        job.status = 'interrupted'; job.progress = undefined
        job.message = 'Mura closed during generation. Review the provider before running again; no automatic retry was made.'
        if (stored.staging && job.outputs.length) {
          try {
            for (const output of job.outputs) {
              const bytes = await readFile(join(this.directory, job.id, `${output.id}.${suffix(output.mimeType)}`))
              if (bytes.length !== output.bytes || imageMime(bytes) !== output.mimeType) throw new Error('An output file is incomplete.')
            }
            job.status = 'completed'; job.message = 'Recovered finished images; ready to add to the originating board'; job.progress = 1
            delete stored.staging
          } catch (error) { job.error = `Output staging was interrupted: ${String(error)}. Retained files: ${join(this.directory, job.id)}` }
        }
        await this.persist(stored)
      }
    }
  }
  private persist(stored: StoredJob) {
    return atomicWrite(join(this.directory, stored.job.id, 'job.json'), JSON.stringify(stored, null, 2) + '\n')
  }
  private owned(origin: JobOrigin, id: string, board = false) {
    const stored = this.records.get(id)
    if (!stored || stored.root !== origin.root || stored.job.projectId !== origin.projectId) throw new Error('Generation does not belong to this project.')
    if (board && stored.job.boardId !== origin.boardId) throw new Error('Open the originating board to import this result.')
    return stored
  }
  async start(origin: JobOrigin, request: GenerationRequest, settings: GenerationSettings): Promise<GenerationJob> {
    // Snapshot before the first await: edits or tab changes cannot alter a submitted run.
    origin = { ...origin }; request = structuredClone(request); settings = validateGenerationSettings(settings)
    request.config = validateGenerationConfig(request.config)
    const provider = request.config.provider
    if (provider === 'tripo') throw new Error('Submit Tripo images through the confirmed Tripo action.')
    if (typeof request.generatorId !== 'string' || !request.generatorId || typeof request.prompt !== 'string' || request.prompt.length > 100000 ||
      !Array.isArray(request.sourceIds) || request.sourceIds.length > 256 || request.sourceIds.some(id => typeof id !== 'string' || id.length > 1000) ||
      !Array.isArray(request.references) || request.references.length > 16 || request.references.some(ref => !object(ref) || typeof ref.elementId !== 'string' || typeof ref.name !== 'string' || ref.name.length > 1000 || !suffix(ref.mimeType)) ||
      request.stackTarget !== undefined && (!isGenerationStackTarget(request.stackTarget) || !request.sourceIds.includes(request.stackTarget.coverId) || !request.references.some(ref => ref.elementId === request.stackTarget!.coverId)) ||
      request.config.provider === 'codex' && !request.prompt.trim()) throw new Error('Invalid generation inputs (maximum 16 images; Codex requires a prompt).')
    await this.ready
    if (this.closed) throw new Error('Generation is shutting down.')
    if (this.running) throw new Error('A generation is already running. Wait for it or cancel it first.')
    const id = randomUUID(), controller = new AbortController(), directory = join(this.directory, id)
    const stored: StoredJob = { version: 1, root: origin.root, job: { id, projectId: origin.projectId, boardId: origin.boardId,
      generatorId: request.generatorId, provider: request.config.provider, prompt: request.prompt, sourceIds: request.sourceIds,
      ...(request.stackTarget && { stackTarget: request.stackTarget }),
      createdAt: Date.now(), status: 'running', message: 'Preparing inputs', outputs: [] } }
    this.records.set(id, stored)
    const prepare = async () => {
      await mkdir(directory, { recursive: true }); await this.persist(stored)
      let total = 0
      const references = []
      for (const [index, reference] of request.references.entries()) {
        const prefix = `data:${reference.mimeType};base64,`
        if (typeof reference.dataURL !== 'string' || !reference.dataURL.startsWith(prefix) || reference.dataURL.length > 180 * 1024 * 1024) throw new Error('Invalid or oversized reference image.')
        const encoded = reference.dataURL.slice(prefix.length), data = Buffer.from(encoded, 'base64')
        const mime = imageMime(data); total += data.length
        if (mime !== reference.mimeType || data.toString('base64') !== encoded || total > 256 * 1024 * 1024) throw new Error('Reference images must be PNG/JPEG/WebP, at most 256 MiB in total.')
        const path = join(directory, `input-${index}.${suffix(mime)}`)
        await atomicWrite(path, data); references.push({ path, name: reference.name, mimeType: mime })
      }
      await atomicWrite(join(directory, 'request.json'), JSON.stringify({ config: request.config, sourceIds: request.sourceIds, prompt: request.prompt }, null, 2) + '\n')
      return references
    }
    const prepared = prepare()
    const done = (async () => {
      try {
        const references = await prepared
        controller.signal.throwIfAborted()
        const result = await this.providers[provider]({ directory, references, prompt: request.prompt, config: request.config, settings, signal: controller.signal,
          progress: (message, value) => {
            stored.job.message = message
            stored.job.progress = value !== undefined && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined
            this.changed()
          } })
        controller.signal.throwIfAborted()
        if (!result.images.length || result.images.length > 8) throw new Error('Expected between one and eight generated images.')
        let total = 0
        stored.job.outputs = result.images.map(image => {
          const mimeType = imageMime(image.data); total += image.data.length
          if (total > 512 * 1024 * 1024) throw new Error('Generated output exceeds 512 MiB.')
          return { id: randomUUID(), name: image.name, mimeType, bytes: image.data.length }
        })
        stored.job.revisedPrompt = result.revisedPrompt
        // Persist the output plan before bytes: a failed final status write stays recoverable.
        stored.staging = true; await this.persist(stored)
        for (const [index, output] of stored.job.outputs.entries()) {
          await atomicWrite(join(directory, `${output.id}.${suffix(output.mimeType)}`), result.images[index].data)
        }
        delete stored.staging
        stored.job.status = 'completed'; stored.job.message = 'Ready to add to the originating board'; stored.job.progress = 1
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        // A provider can report that cancellation failed; do not label that a clean cancel.
        const cancelled = controller.signal.aborted && (error === controller.signal.reason || (error instanceof Error && error.name === 'AbortError'))
        stored.job.status = cancelled ? 'cancelled' : 'failed'
        stored.job.message = cancelled ? 'Generation cancelled' : 'Generation failed'
        stored.job.error = cancelled ? undefined : message; stored.job.progress = undefined
      }
      try { await this.persist(stored) }
      catch (error) {
        if (stored.job.status !== 'completed') stored.job.status = 'failed'
        stored.job.error = `Could not save generation history: ${String(error)}. Output files were kept in ${directory}.`
        console.error(stored.job.error)
      } finally { this.running = undefined; this.changed() }
    })()
    this.running = { id, controller, done }
    await prepared
    this.changed(); return structuredClone(stored.job)
  }
  async list(origin: JobOrigin): Promise<GenerationJob[]> {
    await this.ready
    return structuredClone([...this.records.values()].filter(r => r.root === origin.root && r.job.projectId === origin.projectId).map(r => r.job).sort((a, b) => b.createdAt - a.createdAt))
  }
  async readOutput(origin: JobOrigin, id: string, outputId: string): Promise<ImageFile> {
    await this.ready
    const { job } = this.owned(origin, id, true), output = job.outputs.find(o => o.id === outputId)
    if (!output || !['completed', 'imported'].includes(job.status)) throw new Error('This generation output is not ready to import.')
    const bytes = await readFile(join(this.directory, id, `${output.id}.${suffix(output.mimeType)}`))
    if (bytes.length !== output.bytes || imageMime(bytes) !== output.mimeType) throw new Error('Generated output is damaged; its original file has been kept.')
    return { id: output.id, created: job.createdAt, mimeType: output.mimeType, dataURL: `data:${output.mimeType};base64,${bytes.toString('base64')}` }
  }
  async acknowledge(origin: JobOrigin, id: string, elements: readonly SceneElement[]) {
    await this.ready
    const stored = this.owned(origin, id, true), job = stored.job
    if (job.status === 'imported') return
    const present = importedGenerationOutputs(elements, id)
    if (job.status !== 'completed' || !job.outputs.every(output => present.has(output.id))) {
      throw new Error('All generated results must be present in the saved board before acknowledging import.')
    }
    const imported: StoredJob = { ...stored, job: { ...job, status: 'imported', message: 'Added to board' } }
    await this.persist(imported); this.records.set(id, imported); this.changed()
  }
  async cancel(origin: JobOrigin, id: string) {
    await this.ready; this.owned(origin, id)
    if (this.running?.id === id) {
      this.running.controller.abort(new DOMException('Generation cancelled', 'AbortError'))
      await this.running.done
    }
  }
  async settle() { await this.running?.done }
  async shutdown() {
    this.closed = true
    this.running?.controller.abort(new DOMException('Mura closed during generation', 'AbortError'))
    await this.settle()
  }
}

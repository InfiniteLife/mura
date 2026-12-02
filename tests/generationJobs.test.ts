import { afterEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GenerationJobs, type JobOrigin } from '../src/main/generation/jobs'
import { defaultGenerationSettings, type GenerationRequest } from '../src/shared/generation'
import type { GenerationProviderRun, ProviderResult } from '../src/main/generation/types'
import * as projectStore from '../src/main/projectStore'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=', 'base64')
const origin: JobOrigin = { root: 'D:/projects/test', projectId: 'project-one', boardId: 'board-one' }
const request = (): GenerationRequest => ({ generatorId: 'generator-one', config: { version: 1, provider: 'codex', prompt: '' },
  prompt: 'Paint amber light', sourceIds: ['image-one'], references: [{ elementId: 'image-one', name: 'original.png', mimeType: 'image/png', dataURL: `data:image/png;base64,${png.toString('base64')}` }] })
const result: ProviderResult = { images: [{ name: 'result.png', mimeType: 'image/png', data: png }] }
const cleanup: (() => Promise<unknown>)[] = []
afterEach(async () => { vi.restoreAllMocks(); for (const fn of cleanup.splice(0).reverse()) await fn() })
async function setup(run: GenerationProviderRun) {
  const root = await mkdtemp(join(tmpdir(), 'mura-jobs-'))
  cleanup.push(() => rm(root, { recursive: true, force: true }))
  const jobs = new GenerationJobs(root, { codex: run, comfyui: run })
  cleanup.push(() => jobs.shutdown())
  return { jobs, root }
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }

it('refuses Tripo on the generic submission path so upload and billing confirmation cannot be bypassed', async () => {
  const run = vi.fn(async () => result), { jobs } = await setup(run)
  const input = request()
  input.config = { version: 1, provider: 'tripo', prompt: '', tripo: { operation: 'text-to-image', settings: {} } }
  await expect(jobs.start(origin, input, defaultGenerationSettings)).rejects.toThrow(/confirmed Tripo action/)
  expect(run).not.toHaveBeenCalled()
  expect(await jobs.list(origin)).toEqual([])
})

it('captures immutable origin and original input bytes, stages output, and requires saved provenance to acknowledge', async () => {
  const finish = deferred<ProviderResult>(), entered = deferred<void>()
  let capturedPrompt = '', capturedBytes = Buffer.alloc(0)
  const { jobs } = await setup(async input => {
    capturedPrompt = input.prompt; capturedBytes = await readFile(input.references[0].path)
    entered.resolve(); return finish.promise
  })
  const from = { ...origin }, input = request()
  const job = await jobs.start(from, input, defaultGenerationSettings)
  from.boardId = 'other'; input.prompt = 'changed'
  await entered.promise
  expect(capturedPrompt).toBe('Paint amber light'); expect(capturedBytes.equals(png)).toBe(true)
  await expect(jobs.start(origin, request(), defaultGenerationSettings)).rejects.toThrow(/already running/i)
  finish.resolve(result); await jobs.settle()
  const completed = (await jobs.list(origin))[0]
  expect(completed.boardId).toBe('board-one'); expect(completed.status).toBe('completed')
  const output = await jobs.readOutput(origin, job.id, completed.outputs[0].id)
  expect(output.dataURL).toBe(`data:image/png;base64,${png.toString('base64')}`)
  await expect(jobs.acknowledge(origin, job.id, [])).rejects.toThrow(/saved board/i)
  const saved = [{ id: 'result-one', type: 'image', fileId: output.id, customData: { muraGenerationResult: { runId: job.id, outputId: output.id } } }]
  await jobs.acknowledge(origin, job.id, saved)
  await jobs.acknowledge(origin, job.id, saved)
  expect((await jobs.list(origin))[0].status).toBe('imported')
})

it('retains completed results across restart, marks interrupted work, and isolates project copies and boards', async () => {
  const { jobs, root } = await setup(async () => result)
  const job = await jobs.start(origin, request(), defaultGenerationSettings); await jobs.settle()
  const completed = (await jobs.list(origin))[0]
  const path = join(root, 'generation-jobs', job.id, 'job.json')
  const saved = JSON.parse(await readFile(path, 'utf8'))
  saved.job.status = 'running'; await writeFile(path, JSON.stringify(saved))
  const restored = new GenerationJobs(root, { codex: async () => { throw new Error('Must not rerun') }, comfyui: async () => result })
  cleanup.push(() => restored.shutdown())
  expect((await restored.list(origin))[0].status).toBe('interrupted')
  saved.job.status = 'completed'; await writeFile(path, JSON.stringify(saved))
  const reopened = new GenerationJobs(root, { codex: async () => result, comfyui: async () => result })
  cleanup.push(() => reopened.shutdown())
  expect((await reopened.list(origin))[0].status).toBe('completed')
  expect(await reopened.list({ ...origin, root: 'D:/projects/copy' })).toEqual([])
  await expect(reopened.readOutput({ ...origin, boardId: 'other' }, job.id, completed.outputs[0].id)).rejects.toThrow(/originating board/i)
  await expect(reopened.cancel({ ...origin, projectId: 'other' }, job.id)).rejects.toThrow(/project/i)
})

it('retains the exact edit stack across restart and acknowledges an archived output on its originating board', async () => {
  const { jobs, root } = await setup(async () => result)
  const stackTarget = { coverId: 'image-one', collectionId: 'original-stack' }
  const job = await jobs.start(origin, { ...request(), stackTarget }, defaultGenerationSettings)
  await jobs.settle()
  const reopened = new GenerationJobs(root, { codex: async () => result, comfyui: async () => result })
  cleanup.push(() => reopened.shutdown())
  const [completed] = await reopened.list(origin)
  expect(completed.stackTarget).toEqual(stackTarget)
  const outputId = completed.outputs[0].id
  const version = { type: 'image', id: 'version', fileId: outputId, width: 80, height: 80, customData: { muraGenerationResult: { runId: job.id, outputId } } }
  const saved = [{ id: 'image-one', type: 'image', fileId: 'cover-original', customData: { muraStack: { versions: [version] } } }]
  await expect(reopened.acknowledge({ ...origin, boardId: 'other' }, job.id, saved)).rejects.toThrow(/originating board/i)
  await reopened.acknowledge(origin, job.id, saved)
  expect((await reopened.list(origin))[0].status).toBe('imported')
})

it('cancels only its owned provider run and records provider failures', async () => {
  const entered = deferred<void>()
  const { jobs } = await setup(input => new Promise((_resolve, reject) => {
    input.signal.addEventListener('abort', () => reject(input.signal.reason), { once: true }); entered.resolve()
  }))
  const job = await jobs.start(origin, request(), defaultGenerationSettings); await entered.promise
  await jobs.cancel(origin, job.id); await jobs.settle()
  expect((await jobs.list(origin))[0].status).toBe('cancelled')
  const failed = await setup(async () => { throw new Error('Missing model') })
  await failed.jobs.start(origin, request(), defaultGenerationSettings); await failed.jobs.settle()
  expect((await failed.jobs.list(origin))[0]).toMatchObject({ status: 'failed', error: 'Missing model' })
})

it('recovers fully staged output after the final job-status write fails', async () => {
  const originalWrite = projectStore.atomicWrite
  vi.spyOn(projectStore, 'atomicWrite').mockImplementation(async (path, data) => {
    if (path.endsWith('job.json') && typeof data === 'string' && JSON.parse(data).job.status === 'completed') throw new Error('Status write blocked')
    return originalWrite(path, data)
  })
  const { jobs, root } = await setup(async () => result)
  const started = await jobs.start(origin, request(), defaultGenerationSettings); await jobs.settle()
  vi.restoreAllMocks()
  const reopened = new GenerationJobs(root, { codex: async () => { throw new Error('Must not rerun') }, comfyui: async () => result })
  cleanup.push(() => reopened.shutdown())
  const recovered = (await reopened.list(origin))[0]
  expect(recovered.status).toBe('completed'); expect(recovered.outputs).toHaveLength(1)
  expect((await reopened.readOutput(origin, started.id, recovered.outputs[0].id)).dataURL).toBe(`data:image/png;base64,${png.toString('base64')}`)
})

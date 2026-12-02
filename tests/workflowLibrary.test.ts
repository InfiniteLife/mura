import { afterEach, expect, test } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkflowLibrary, workflowReadiness } from '../src/main/generation/workflowLibrary'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture() { const root = await mkdtemp(join(tmpdir(), 'Mura workflows ')); roots.push(root); return { root, library: new WorkflowLibrary(process.cwd(), root) } }

test('named built-ins arrive with prompt and image bindings and return independent board snapshots', async () => {
  const { library } = await fixture()
  const entries = await library.entries()
  expect(entries.map(e => e.id)).toContain('qwen-image-edit')
  const first = await library.load('qwen-image-edit'), second = await library.load('qwen-image-edit')
  expect(first.promptInput).toBeDefined(); expect(first.imageInputs).toHaveLength(1)
  first.graph[first.promptInput!.nodeId].inputs[first.promptInput!.input] = 'changed on board'
  expect(second.graph[second.promptInput!.nodeId].inputs[second.promptInput!.input]).not.toBe('changed on board')
  expect((await library.load('z-image-text')).imageInputs).toEqual([])
})

test('custom workflows are saved once and reopened by stable ID; old board snapshots are unchanged', async () => {
  const { root, library } = await fixture(), original = await library.load('qwen-image-edit')
  const saved = await library.save('My reference edits', original)
  const reopened = new WorkflowLibrary(process.cwd(), root)
  const snapshot = await reopened.load(saved.id)
  expect(snapshot.name).toBe('My reference edits')
  await library.save('My reference edits v2', { ...original, graph: { ...original.graph, extra: { class_type: 'Note', inputs: {} } } }, saved.id)
  expect(snapshot.graph.extra).toBeUndefined()
  expect((await reopened.load(saved.id)).graph.extra).toBeDefined()
  await library.rememberDirectory(root)
  expect(await reopened.importDirectory()).toBe(root)
  await expect(library.save('', original)).rejects.toThrow(/name/i)
})

test('readiness names missing models or nodes but does not mistake uploaded images for missing models', () => {
  const graph = { '1': { class_type: 'UNETLoader', inputs: { unet_name: 'model.safetensors' } }, '2': { class_type: 'LoadImage', inputs: { image: 'a-board-image.png' } } }
  const catalog = { UNETLoader: { input: { required: { unet_name: [['model.safetensors']] } } }, LoadImage: { input: { required: { image: [['old.png'], { image_upload: true }] } } } }
  expect(workflowReadiness(graph, catalog).state).toBe('ready')
  expect(workflowReadiness(graph, { ...catalog, UNETLoader: { input: { required: { unet_name: [[]] } } } })).toMatchObject({ state: 'missing-models', message: expect.stringContaining('model.safetensors') })
  expect(workflowReadiness(graph, {})).toMatchObject({ state: 'incompatible', message: expect.stringContaining('UNETLoader') })
})

test('unreadable custom library is reported rather than replaced', async () => {
  const { root, library } = await fixture()
  await writeFile(join(root, 'workflow-library.json'), 'not JSON')
  await expect(library.entries()).rejects.toThrow(/library/i)
})

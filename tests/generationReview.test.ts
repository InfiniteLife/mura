import { expect, it } from 'vitest'
import { placeGenerationOutput, layoutGenerationStrip, generationResultGroups } from '../src/board/generationLayout'
import { submitGeneration, mergeChosenWorkflow } from '../src/board/generationGraph'
import { authorizeCodexPath } from '../src/main/generation/settings'
import type { GenerationConfig, GenerationRequest } from '../src/shared/generation'

it('places a rerun below nearby output without covering it or following an image moved away', () => {
  const first = { x: 370, y: 20, width: 360, height: 360 }
  expect(placeGenerationOutput([first], first)).toEqual({ x: 370, y: 404 })
  expect(placeGenerationOutput([{ ...first, x: -2000, y: 5000 }], first)).toEqual({ x: 370, y: 20 })
})
it('lays out differently sized outputs as one centered strip and moves an entire rerun together', () => {
  const node = { x: 0, y: 0, width: 360, height: 64 }, sizes = [{ width: 160, height: 240 }, { width: 360, height: 180 }]
  const first = layoutGenerationStrip([], node, sizes)
  expect(first[1].x - first[0].x).toBe(184)
  expect(first[0].y).toBe(first[1].y)
  expect((first[0].x + first[1].x + sizes[1].width) / 2).toBe(180)
  const next = layoutGenerationStrip(first, node, sizes)
  expect(next[0].y).toBeGreaterThan(first[0].y + 240)
  expect(next[1].y).toBe(next[0].y)
})
it('result frames follow moved images and disappear on ungroup without replacing originals', () => {
  const images = [{ id: 'a', type: 'image', x: 10, y: 100, width: 120, height: 160, groupIds: ['mura-results:run'], customData: { muraGenerationResult: { runId: 'run', generatorId: 'node' } } },
    { id: 'b', type: 'image', x: 300, y: 150, width: 200, height: 100, groupIds: ['mura-results:run'], customData: { muraGenerationResult: { runId: 'run', generatorId: 'node' } } }]
  const [group] = generationResultGroups(images)
  expect(group).toMatchObject({ id: 'mura-results:run', x: -6, y: 60, width: 522, height: 216 })
  expect(group.images.map(e => e.id)).toEqual(['a', 'b'])
  expect(generationResultGroups(images.map(e => ({ ...e, groupIds: [] })))).toEqual([])
  expect(generationResultGroups(images.map(e => ({ ...e, isDeleted: true })))).toEqual([])
})
it('places new result strips outside the displayed bounds of rotated images', () => {
  const rotated = { x: 0, y: 300, width: 1000, height: 100, angle: Math.PI / 2 }
  const [result] = layoutGenerationStrip([rotated], { x: 320, y: 0, width: 360, height: 64 }, [{ width: 160, height: 240 }])
  // The long image now extends from y=-150 to y=850, not y=300 to y=400.
  expect(result.y).toBeGreaterThan(850)
})
it('merges a chosen workflow into the live card without reverting edits or resurrecting a deleted card', () => {
  const config: GenerationConfig = { version: 1, provider: 'codex', prompt: 'Edited during inspection' }
  const chosen = { name: 'Chosen', graph: { prompt: { class_type: 'Text', inputs: { text: '' } } }, inputs: [], parameters: [] }
  expect(mergeChosenWorkflow([{ id: 'node', type: 'rectangle', customData: { muraGenerator: config } }], 'node', chosen)).toMatchObject({ provider: 'codex', prompt: config.prompt, workflow: { name: 'Chosen' } })
  expect(mergeChosenWorkflow([], 'node', chosen)).toBeNull()
})
it('does not accept a renderer-supplied executable unless it came from the native picker', () => {
  expect(() => authorizeCodexPath('C:/unrelated.exe', 'C:/codex.exe', undefined)).toThrow(/choose.*native|file chooser/i)
  expect(authorizeCodexPath('C:/selected/codex.exe', 'C:/codex.exe', 'C:/selected/codex.exe')).toBe('C:/selected/codex.exe')
  expect(authorizeCodexPath('', 'C:/codex.exe', undefined)).toBe('')
})
it('captures the clicked inputs even if the board changes while its save is pending', async () => {
  const config = { version: 1, provider: 'codex', prompt: 'At click' }
  const elements = [{ id: 'node', type: 'rectangle', customData: { muraGenerator: config } }]
  let release!: () => void, received: GenerationRequest | undefined
  const saving = new Promise<void>(resolve => { release = resolve })
  const submitted = submitGeneration(elements, {}, 'node', () => saving, async request => { received = request })
  config.prompt = 'Edited during save'; release(); await submitted
  expect(received?.prompt).toBe('At click')
})

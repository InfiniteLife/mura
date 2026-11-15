import { expect, it } from 'vitest'
import { placeGenerationOutput } from '../src/board/generationLayout'
import { submitGeneration, mergeChosenWorkflow } from '../src/board/generationGraph'
import { authorizeCodexPath } from '../src/main/generation/settings'
import type { GenerationConfig, GenerationRequest } from '../src/shared/generation'

it('places a rerun below nearby output without covering it or following an image moved away', () => {
  const first = { x: 370, y: 20, width: 360, height: 360 }
  expect(placeGenerationOutput([first], first)).toEqual({ x: 370, y: 404 })
  expect(placeGenerationOutput([{ ...first, x: -2000, y: 5000 }], first)).toEqual({ x: 370, y: 20 })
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

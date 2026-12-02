import { describe, expect, it } from 'vitest'
import { validateGenerationConfig } from '../src/shared/generation'
import { defaultTripoConfig } from '../src/shared/tripoCatalog'
import { resolveTripoNode } from '../src/shared/tripoGeneration'
import type { SceneElement } from '../src/shared/project'
import { editingConfig } from '../src/board/generationEditing'

const config = (operation = 'image-to-image') => ({ version: 1, provider: 'tripo', prompt: 'Additional prompt', tripo: defaultTripoConfig(operation) })
const node = (operation?: string): SceneElement => ({ id: 'generator', type: 'rectangle', customData: { muraGenerator: config(operation) } })
const wire = (id: string, source: string, target = 'generator'): SceneElement => ({ id, type: 'arrow', customData: { muraLink: 'generation' }, startBinding: { elementId: source }, endBinding: { elementId: target } })

describe('Tripo in the shared image generator', () => {
  it('round-trips image settings across provider switches without changing workflow or prompt', () => {
    const selected = { ...config(), tripo: { ...defaultTripoConfig('image-to-image'), count: 4, settings: { output_format: 'png' } },
      workflow: { name: 'Local edit', graph: { text: { class_type: 'Text', inputs: { text: '' } } }, imageInputs: [] } }
    for (const provider of ['codex', 'comfyui', 'tripo']) expect(validateGenerationConfig({ ...selected, provider })).toEqual({ ...selected, provider })
    expect(validateGenerationConfig({ version: 1, provider: 'codex', prompt: '' })).toEqual({ version: 1, provider: 'codex', prompt: '' })
  })

  it('rejects non-image operations and missing or invalid Tripo settings', () => {
    expect(() => validateGenerationConfig({ ...config(), tripo: undefined })).toThrow(/settings/)
    expect(() => validateGenerationConfig(config('image-to-model'))).toThrow(/separate Tripo step/)
    expect(() => validateGenerationConfig({ ...config(), tripo: { ...defaultTripoConfig(), count: 5 } })).toThrow(/count/)
  })

  it('reuses Tripo settings for Edit with AI in editing mode without a stale prompt or incompatible model', () => {
    const saved = { ...config('text-to-image'), tripo: { ...defaultTripoConfig(), count: 3, settings: { watermark: true } } }
    const next = editingConfig(saved)!
    expect(next.prompt).toBe('')
    expect(next.tripo?.operation).toBe('image-to-image')
    expect(next.tripo?.count).toBe(3)
    expect(next.tripo?.model).not.toBe('seedream_v4')
    expect(next.tripo?.settings.watermark).toBeUndefined()
    expect(saved.tripo.settings.watermark).toBe(true)
  })

  it('resolves ordered live image and prompt wires, not unrelated or deleted links', () => {
    const elements = [node(), { id: 'image', type: 'image' }, { id: 'text', type: 'text', text: 'Board prompt' },
      wire('first', 'image'), wire('second', 'text'), wire('duplicate', 'image'), wire('other', 'missing', 'other'),
      { ...wire('deleted', 'missing'), isDeleted: true }]
    expect(resolveTripoNode(elements, 'generator')).toEqual({ version: 1, config: defaultTripoConfig('image-to-image'), prompt: 'Additional prompt',
      inputs: [{ role: 'image', elementId: 'image' }, { role: 'prompt', elementId: 'text' }] })
  })

  it('derives edit mode from live references without overwriting the text setup', () => {
    const text = { ...defaultTripoConfig(), count: 2, settings: { watermark: true, output_format: 'jpeg' } }
    const generator = { ...node(), customData: { muraGenerator: { ...config(), tripo: text } } }
    const elements = [generator, { id: 'image', type: 'image' }, { id: 'second', type: 'image' }]
    const links = [wire('ref', 'second'), wire('ref2', 'image')]
    expect(resolveTripoNode([...elements, ...links], 'generator')).toEqual({
      version: 1, prompt: 'Additional prompt',
      config: { ...defaultTripoConfig('image-to-image'), count: 2, settings: { output_format: 'jpeg' } },
      inputs: [{ role: 'image', elementId: 'second' }, { role: 'image', elementId: 'image' }],
    })
    expect(resolveTripoNode([...elements, ...links.map(e => ({ ...e, isDeleted: true }))], 'generator')?.config).toEqual(text)
    expect(text.settings.watermark).toBe(true)
  })

  it('does not silently turn an edit with a missing image into text generation', () => {
    expect(() => resolveTripoNode([node(), wire('broken', 'missing')], 'generator')).toThrow(/missing/)
    expect(resolveTripoNode([node()], 'generator')?.config.operation).toBe('image-to-image')
  })

  it('keeps legacy Tripo node payloads readable without mutating the board', () => {
    const legacy = { version: 1 as const, config: defaultTripoConfig(), prompt: 'Old prompt', inputs: [{ role: 'prompt', elementId: 'text' }] }
    const elements = [{ id: 'old', type: 'rectangle', customData: { muraTripoNode: legacy } }]
    const snapshot = JSON.stringify(elements)
    expect(resolveTripoNode(elements, 'old')).toEqual(legacy)
    expect(JSON.stringify(elements)).toBe(snapshot)
    expect(resolveTripoNode(elements, 'absent')).toBeUndefined()
  })
})

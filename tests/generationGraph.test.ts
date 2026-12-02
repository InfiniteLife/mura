import { describe, expect, it } from 'vitest'
import { resolveGeneration, submitGeneration } from '../src/board/generationGraph'
import { validateGenerationConfig, validateComfyWorkflow, validateGenerationSettings } from '../src/shared/generation'
import type { SceneElement } from '../src/shared/project'

const node: SceneElement = { id: 'generate', type: 'rectangle', customData: { muraGenerator: { version: 1, provider: 'codex', prompt: 'Keep the lighting' } } }
const note: SceneElement = { id: 'note', type: 'rectangle', customData: { muraNote: true } }
const text: SceneElement = { id: 'text', type: 'text', containerId: 'note', text: 'A stone archway' }
const picture: SceneElement = { id: 'image', type: 'image', fileId: 'original', customData: { name: 'Reference.png' } }
const link = (id: string, from: string, kind = 'generation'): SceneElement => ({ id, type: 'arrow', startBinding: { elementId: from }, endBinding: { elementId: 'generate' }, customData: { muraLink: kind } })
const files = { original: { id: 'original', mimeType: 'image/png', dataURL: 'data:image/png;base64,AQID', created: 1 } }

describe('generation graph', () => {
  it('resolves connected note text and unchanged original image bytes', () => {
    const result = resolveGeneration([node, note, text, picture, link('a', 'note'), link('b', 'image')], files, 'generate')
    expect(result.prompt).toBe('Keep the lighting\n\nA stone archway')
    expect(result.sourceIds).toEqual(['note', 'image'])
    expect(result.references).toEqual([{ elementId: 'image', name: 'Reference.png', mimeType: 'image/png', dataURL: files.original.dataURL }])
    result.config.prompt = 'Different'
    expect((node.customData as any).muraGenerator.prompt).toBe('Keep the lighting')
  })

  it('ignores ordinary and dependency arrows and deduplicates explicit inputs', () => {
    const ordinary = link('ordinary', 'missing'); delete ordinary.customData
    const result = resolveGeneration([node, note, text, ordinary, link('dep', 'missing', 'dependency'), link('a', 'note'), link('b', 'note')], files, 'generate')
    expect(result.sourceIds).toEqual(['note'])
  })

  it('uses just the linked callout heading and authored body as one prompt, even in a larger group', () => {
    const callout = (id: string, heading: string): SceneElement[] => [
      { id, type: 'rectangle', groupIds: [id, 'outer'], customData: { muraNote: 'margin-callout' } },
      { id: id + '-head', type: 'rectangle', groupIds: [id, 'outer'], customData: { muraNotePart: 'heading' } },
      { id: id + '-h', type: 'text', containerId: id + '-head', text: heading },
      { id: id + '-b', type: 'text', containerId: id, text: 'Soft\nlight', originalText: 'Soft light' },
    ]
    const result = resolveGeneration([node, ...callout('first', 'Other note'), ...callout('copy', 'Cavern'), link('wire', 'copy')], {}, 'generate')
    expect(result.prompt).toBe('Keep the lighting\n\nCavern\nSoft light')
    expect(result.sourceIds).toEqual(['copy'])
  })

  it('never hands a provider an inaccessible local image handle in place of original bytes', async () => {
    const unavailable = { original: { ...files.original, dataURL: 'mura-asset://expired/original' } }
    let submitted = false
    await expect(submitGeneration([node, picture, link('b', 'image')], unavailable, node.id,
      async () => {}, async () => { submitted = true })).rejects.toThrow()
    expect(submitted).toBe(false)
  })

  it('collects only edits explicitly started on the same still-connected stack', () => {
    const target = { coverId: 'image', collectionId: 'stack-one' }
    const stack = { ...picture, customData: { muraStack: { collectionId: target.collectionId, versions: [
      { id: 'old', type: 'image', fileId: 'archived', width: 45, height: 80 }] } } }
    const edit = { ...node, customData: { ...(node.customData as object), muraEditStack: target } }
    const resolve = (generator: SceneElement, source = stack, links = [link('wire', 'image')]) =>
      resolveGeneration([generator, source, ...links], files, node.id)
    expect(resolve(edit).stackTarget).toEqual(target)
    expect(resolve(edit, { ...stack, customData: { muraStack: { collectionId: target.collectionId, versions: [] } } }).stackTarget).toEqual(target)
    expect(resolve(node).stackTarget).toBeUndefined()
    expect(resolve(edit, stack, []).stackTarget).toBeUndefined()
    expect(resolve(edit, { ...stack, customData: { muraStack: { ...stack.customData.muraStack, collectionId: 'replacement' } } }).stackTarget).toBeUndefined()
  })

  it('reports broken references instead of silently changing the prompt', () => {
    expect(() => resolveGeneration([node, link('a', 'gone')], files, 'generate')).toThrow(/missing/i)
    expect(() => resolveGeneration([node, { ...picture, isDeleted: true }, link('a', 'image')], files, 'generate')).toThrow(/missing/i)
    expect(() => resolveGeneration([node, picture, link('a', 'image')], {}, 'generate')).toThrow(/original/i)
  })

  it('does not treat another generator as an image or automatically run it', () => {
    expect(() => resolveGeneration([node, { ...node, id: 'other' }, link('a', 'other')], files, 'generate')).toThrow(/text|image/i)
  })
})

describe('generation validation', () => {
  it('rejects malformed providers and frontend workflow exports', () => {
    expect(() => validateGenerationConfig({ version: 1, provider: 'unknown', prompt: '' })).toThrow()
    expect(() => validateComfyWorkflow({ nodes: [], links: [] })).toThrow(/API/i)
    expect(() => validateComfyWorkflow({ a: { class_type: 'SaveImage', inputs: { images: ['missing', 0] } } })).toThrow(/missing/i)
  })

  it('accepts a complete API graph without altering its settings', () => {
    const graph = { a: { class_type: 'EmptyLatentImage', inputs: { width: 768, height: 768, batch_size: 1 }, _meta: { title: 'Canvas' } } }
    expect(validateComfyWorkflow(graph)).toEqual(graph)
  })

  it('allows only explicit loopback ComfyUI endpoints for the initial local connector', () => {
    expect(validateGenerationSettings({ codexPath: '', comfyUrl: 'http://127.0.0.1:8190' }).comfyUrl).toBe('http://127.0.0.1:8190')
    for (const url of ['https://example.com', 'http://user:secret@localhost:8188', 'file:///tmp/file', 'http://localhost:8188/private?key=x']) {
      expect(() => validateGenerationSettings({ codexPath: '', comfyUrl: url })).toThrow(/local|loopback|URL/i)
    }
  })
})

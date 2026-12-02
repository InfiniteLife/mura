import { describe, expect, it } from 'vitest'
import { cloneSetup, selectedSetup, moveInput, inputAssignments, editingConfig, itemAtPoint } from '../src/board/generationEditing'
import { resolveGeneration } from '../src/board/generationGraph'
import type { SceneElement } from '../src/shared/project'
import { generationResultGroups } from '../src/board/generationLayout'

const node: SceneElement = { id: 'g', type: 'rectangle', x: 10, y: 20, customData: { muraGenerator: { version: 1, provider: 'codex', prompt: 'Edit' } } }
const image: SceneElement = { id: 'i', type: 'image', x: 0, y: 0, fileId: 'file', boundElements: [{ type: 'arrow', id: 'a' }] }
const image2 = { ...image, id: 'j' }
const arrow = (id: string, source: string): SceneElement => ({ id, type: 'arrow', startBinding: { elementId: source }, endBinding: { elementId: 'g' }, customData: { muraLink: 'generation' }, locked: true, opacity: 0 })
const setup = [image, image2, node, arrow('a', 'i'), arrow('b', 'j')]

describe('generation editing conveniences', () => {
  it('copies only internal wires, including note text and frame children', () => {
    const note = { id: 'n', type: 'rectangle', customData: { muraNote: true } }
    const text = { id: 't', type: 'text', containerId: 'n' }
    expect(selectedSetup([...setup, note, text, arrow('c', 'n')], { i: true, g: true, n: true }).map(e => e.id)).toEqual(['i', 'g', 'a', 'n', 't', 'c'])
    expect(selectedSetup(setup, { g: true }).map(e => e.id)).toEqual(['g'])
    expect(selectedSetup([...setup, { id: 'f', type: 'frame' }].map(e => e.id === 'i' || e.id === 'g' ? { ...e, frameId: 'f' } : e), { f: true }).map(e => e.id)).toEqual(['i', 'g', 'a', 'f'])
  })
  it('remaps the copied graph while preserving immutable result provenance and original media', () => {
    const result = { ...image, id: 'r', groupIds: ['group'], customData: { muraGenerationResult: { runId: 'run', generatorId: 'g', sourceIds: ['i'] } } }
    const originals: SceneElement[] = [...setup, result], before = structuredClone(originals)
    let id = 0
    const copies = cloneSetup(originals, { x: 30, y: 40 }, () => `copy-${++id}`)
    const ids = new Set(copies.map(e => e.id)), wire = copies.find(e => e.type === 'arrow')!
    expect(ids.has((wire.startBinding as any).elementId)).toBe(true)
    expect(ids.has((wire.endBinding as any).elementId)).toBe(true)
    expect(copies[0].fileId).toBe('file')
    expect(copies[0].x).toBe(30)
    expect((copies.at(-1)!.customData as any).muraGenerationResult).toEqual((result.customData as any).muraGenerationResult)
    expect(copies.at(-1)!.groupIds).not.toEqual(['group'])
    expect(originals).toEqual(before)
    const lone = cloneSetup([image], { x: 0, y: 0 })[0]
    expect(lone.boundElements).toEqual([])
  })
  it('reorders images without changing text order or their connections', () => {
    const text = { id: 't', type: 'text', text: 'Prompt' }, elements = [...setup.slice(0, 3), text, arrow('a', 'i'), arrow('t-link', 't'), arrow('b', 'j')]
    const next = moveInput(elements, 'g', 'b', -1)
    expect(next.filter(e => e.type === 'arrow').map(e => e.id)).toEqual(['b', 't-link', 'a'])
    const files = { file: { id: 'file', mimeType: 'image/png', dataURL: 'data:image/png;base64,AQID', created: 1 } }
    expect(resolveGeneration(next, files, 'g').references.map(r => r.elementId)).toEqual(['j', 'i'])
    expect(inputAssignments(next, 'g').map(a => a.slot)).toEqual(['Image 1', 'Prompt 1', 'Image 2'])
    expect(moveInput(next, 'g', 'b', -1)).toBe(next)
  })
  it('keeps editing workflow settings but clears prior instructions; rejects non-image workflows', () => {
    const config = { version: 1, provider: 'comfyui', prompt: 'Old instruction', workflow: { name: 'Edit', graph: { load: { class_type: 'LoadImage', inputs: { image: 'x.png' } } }, imageInputs: [{ nodeId: 'load', input: 'image' }] } }
    expect(editingConfig(config)).toEqual({ ...config, prompt: '' })
    expect(editingConfig({ ...config, workflow: { ...config.workflow, imageInputs: [] } })).toBeNull()
  })
  it('keeps copied output strips grouped independently from the original run', () => {
    const results = ['r1', 'r2'].map(id => ({ id, type: 'image', x: 0, y: 0, width: 20, height: 20, groupIds: ['mura-results:run'], customData: { muraGenerationResult: { runId: 'run', generatorId: 'g' } } }))
    const copies = cloneSetup(results, { x: 100, y: 0 })
    const groups = generationResultGroups([...results, ...copies])
    expect(groups).toHaveLength(2)
    expect(groups.map(g => g.images.length)).toEqual([2, 2])
  })
  it('does not open image actions through a foreground note or shape', () => {
    const image = { id: 'i', type: 'image', x: 0, y: 0, width: 100, height: 100, angle: 0 }
    expect(itemAtPoint([image], { x: 40, y: 40 })?.id).toBe('i')
    expect(itemAtPoint([image, { ...image, id: 'note', type: 'rectangle' }], { x: 40, y: 40 })?.id).toBe('note')
  })
})

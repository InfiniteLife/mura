import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { AnnotationLayer, AnnotationStroke } from '../shared/project'
import type { useProject } from './useProject'

const defaults: AnnotationLayer[] = [{ id: 'annotations', name: 'Annotations', hidden: false, locked: false, strokes: [] }]
export function useAnnotationLayers(api: ExcalidrawImperativeAPI | null, project: ReturnType<typeof useProject>) {
  const { revision } = project, layers = project.annotations ?? defaults
  const [choice, setChoice] = useState<{ revision: number; id: string } | null>(null)
  const penAssigned = choice?.revision === revision
  const active = penAssigned ? layers.find(l => l.id === choice.id && !l.hidden && !l.locked) : undefined
  useLayoutEffect(() => {
    if (choice && choice.revision !== revision) {
      setChoice(null)
      if (api && ['freedraw', 'eraser'].includes(api.getAppState().activeTool.type)) api.setActiveTool({ type: 'selection' })
    }
  }, [api, revision, choice])
  // Choosing a board editing tool explicitly leaves the ink destination.
  useEffect(() => {
    if (!api || !penAssigned) return
    return api.onChange((_elements, state) => {
      if (!['freedraw', 'eraser', 'hand'].includes(state.activeTool.type)) setChoice(null)
    })
  }, [api, penAssigned])
  const history = useRef({ revision, back: [] as AnnotationLayer[][], forward: [] as AnnotationLayer[][] })
  useEffect(() => { history.current = { revision, back: [], forward: [] } }, [revision])
  function change(next: AnnotationLayer[]) {
    if (!project.changeAnnotations(revision, next)) return false
    const h = history.current
    h.back = [...h.back.slice(-29), layers]; h.forward = []
    return true
  }
  function undo(redo = false) {
    const h = history.current, from = redo ? h.forward : h.back, to = redo ? h.back : h.forward
    if (h.revision !== revision || !from.length || !project.changeAnnotations(revision, from[from.length - 1])) return
    from.pop(); to.push(layers)
  }
  function choose(layer?: AnnotationLayer) {
    if (layer?.hidden || layer?.locked) return
    setChoice(layer ? { revision, id: layer.id } : null)
    api?.setActiveTool({ type: layer ? 'freedraw' : 'selection' })
  }
  function edit(id: string, patch: Partial<Pick<AnnotationLayer, 'name' | 'hidden' | 'locked' | 'strokes'>>) {
    const layer = layers.find(l => l.id === id)
    if (!layer || (layer.locked && patch.strokes)) return
    if (change(layers.map(l => l === layer ? { ...l, ...patch } : l)) && active === layer && (patch.hidden || patch.locked)) choose()
  }
  return { layers, active, penAssigned, choose, undo, canUndo: history.current.revision === revision && !!history.current.back.length,
    canRedo: history.current.revision === revision && !!history.current.forward.length, edit,
    add() {
      let n = 1
      while (layers.some(l => l.name === (n === 1 ? 'Annotations' : 'Annotations ' + n))) n++
      const layer = { id: crypto.randomUUID(), name: n === 1 ? 'Annotations' : 'Annotations ' + n, locked: false, hidden: false, strokes: [] }
      if (change([...layers, layer])) choose(layer)
    },
    remove(id: string) {
      if (!layers.some(l => l.id === id && !l.locked)) return
      if (change(layers.filter(l => l.id !== id)) && active?.id === id) choose()
    },
    draw(id: string, stroke: AnnotationStroke) {
      if (active?.id === id) edit(id, { strokes: [...active.strokes, stroke] })
    },
  }
}
export type AnnotationControls = ReturnType<typeof useAnnotationLayers>

import { useLayoutEffect, useRef, useState } from 'react'
import { getSceneVersion } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { isGenerator } from './generationElements'

// Generators have a transparent native hit target. Paint its label without
// handling pointer events, changing any element, or mounting generation tools.
export function InactiveGenerationNodes({ api }: { api: ExcalidrawImperativeAPI }) {
  const layer = useRef<HTMLDivElement>(null)
  const [nodes, setNodes] = useState<readonly ExcalidrawElement[]>([])
  useLayoutEffect(() => {
    let previous: readonly ExcalidrawElement[] | undefined, current: readonly ExcalidrawElement[] = [], version = 0
    const sync = () => {
      const elements = api.getSceneElements()
      const replaced = previous !== elements
      if (replaced) { previous = elements; current = elements.filter(isGenerator) }
      const next = getSceneVersion(current)
      // Excalidraw can move a shape in place during a drag.
      if (next !== version || (replaced && current.length)) { version = next; setNodes([...current]) }
      if (layer.current && current.length) {
        const { scrollX, scrollY, zoom } = api.getAppState()
        layer.current.style.transform = `translate(${scrollX * zoom.value}px, ${scrollY * zoom.value}px) scale(${zoom.value})`
      }
    }
    sync(); return api.onChange(sync)
  }, [api])
  return <div className="inactive-generation-layer"><div ref={layer} className="inactive-generation-scene">
    {nodes.map(node => <div key={node.id} className="inactive-generator" data-generator-id={node.id}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, transform: `rotate(${node.angle}rad)` }}>
      <span>Image generation</span><small>Off</small>
    </div>)}
  </div></div>
}

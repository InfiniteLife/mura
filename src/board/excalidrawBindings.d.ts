import type { updateBoundElements as updateBindings } from '@excalidraw/excalidraw/element/binding'
import '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/types'

declare module '@excalidraw/excalidraw/types' {
  interface ExcalidrawProps { projectImageBudget?: number }
}

declare module '@excalidraw/excalidraw' {
  // The maintained SDK re-exports the existing helper; reuse its pinned upstream declaration.
  export const updateBoundElements: typeof updateBindings
}

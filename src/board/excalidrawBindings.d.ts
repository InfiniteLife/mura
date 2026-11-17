import type { updateBoundElements as updateBindings } from '@excalidraw/excalidraw/element/binding'
import '@excalidraw/excalidraw'

declare module '@excalidraw/excalidraw' {
  // The maintained SDK re-exports the existing helper; reuse its pinned upstream declaration.
  export const updateBoundElements: typeof updateBindings
}

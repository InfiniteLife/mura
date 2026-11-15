import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'

export function addNote(api: ExcalidrawImperativeAPI) {
  const state = api.getAppState(), point = viewportCoordsToSceneCoords({ clientX: state.offsetLeft + state.width / 2 - 140, clientY: state.offsetTop + state.height / 2 - 90 }, state)
  const elements = convertToExcalidrawElements([{ type: 'rectangle', x: point.x, y: point.y, width: 280, height: 180,
    backgroundColor: '#fff2cc', fillStyle: 'solid', strokeColor: '#e0c58b', strokeWidth: 1, roughness: 0,
    roundness: { type: 3 }, customData: { muraNote: true },
    label: { text: 'New note\nDouble-click to edit', fontSize: 20, fontFamily: 2, strokeColor: '#382f20', textAlign: 'left', verticalAlign: 'middle' },
  }])
  api.updateScene({ elements: [...api.getSceneElements(), ...elements], appState: { selectedElementIds: { [elements[0].id]: true } }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
}

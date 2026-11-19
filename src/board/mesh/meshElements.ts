import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { BinaryFileData, ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { meshCard, type MeshCard, type MeshIndex } from '../../shared/mesh'

export function insertCard(api: API, name: string, marker: MeshCard, poster: string, at?: { clientX: number; clientY: number }) {
  const state = api.getAppState(), side = 300 / state.zoom.value
  const p = viewportCoordsToSceneCoords(at ?? { clientX: state.offsetLeft + state.width/2, clientY: state.offsetTop + state.height/2 },state)
  const fileId = addPoster(api, poster)
  const [e] = convertToExcalidrawElements([{ type:'image', x:p.x-side/2, y:p.y-side/2, width:side,height:side,fileId,status:'saved',scale:[1,1],
    customData:{ name, sourceWidth:512, sourceHeight:512, muraMesh:marker } }])
  api.setActiveTool({type:'selection'})
  api.updateScene({elements:[...api.getSceneElementsIncludingDeleted(),e], appState:{selectedElementIds:{[e.id]:true}}, captureUpdate:CaptureUpdateAction.IMMEDIATELY})
}
function addPoster(api: API, png: string) {
  const id = crypto.randomUUID() as BinaryFileData['id']
  api.addFiles([{id,dataURL:png as BinaryFileData['dataURL'],mimeType:'image/png',created:Date.now()}])
  return id
}
export function replacePoster(api: API, id: string, marker: MeshCard, png: string, undo: boolean) {
  const elements = api.getSceneElementsIncludingDeleted(), e = elements.find(e => e.id===id && !e.isDeleted)
  if (!e || e.type!=='image' || meshCard(e)?.sourceId !== marker.sourceId) return
  const fileId = addPoster(api,png)
  api.updateScene({elements:elements.map(el => el.id===id ? newElementWith(e,{fileId,customData:{...e.customData,muraMesh:marker}}) : el),
    captureUpdate: undo ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER})
}
export function safePastedMesh<T extends {customData?: Record<string,any>; type?:string}>(e:T, index?:MeshIndex):T {
  const m=meshCard(e)
  if (!m || (index && Object.hasOwn(index.sources,m.sourceId))) return e
  const data={...e.customData}; delete data.muraMesh
  return {...e,customData:data}
}

import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { BinaryFileData, ExcalidrawImperativeAPI as API } from '@excalidraw/excalidraw/types'
import { meshCard, type MeshCard, type MeshIndex } from '../../shared/mesh'
import { tripoEditorUrl, tripoMeshResult } from '../../shared/tripoStudio'

interface InsertOptions { id?:string; scene?:{x:number;y:number;side?:number}; select?:boolean; customData?:Record<string,unknown> }
export function insertCard(api: API, name: string, marker: MeshCard, poster: string, at?: { clientX: number; clientY: number }, options: InsertOptions = {}) {
  if (options.id && api.getSceneElementsIncludingDeleted().some(e => e.id === options.id)) throw new Error('This mesh card ID is already on the board.')
  const state = api.getAppState(), side = options.scene?.side ?? 300 / state.zoom.value
  const p = options.scene ?? viewportCoordsToSceneCoords(at ?? { clientX: state.offsetLeft + state.width/2, clientY: state.offsetTop + state.height/2 },state)
  const x = options.scene ? p.x : p.x-side/2, y = options.scene ? p.y : p.y-side/2
  const fileId = addPoster(api, poster)
  const [e] = convertToExcalidrawElements([{ type:'image', id:options.id, x,y, width:side,height:side,fileId,status:'saved',scale:[1,1],
    customData:{ ...options.customData, name, sourceWidth:512, sourceHeight:512, muraMesh:marker } }], {regenerateIds: !options.id})
  if (options.select !== false) api.setActiveTool({type:'selection'})
  api.updateScene({elements:[...api.getSceneElementsIncludingDeleted(),e], ...(options.select !== false && {appState:{selectedElementIds:{[e.id]:true}}}),
    captureUpdate:CaptureUpdateAction.IMMEDIATELY})
  return e.id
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
  const data={...e.customData}; delete data.muraMesh; delete data.muraTripoOutput; delete data.muraTripoStudioUrl; delete data.muraTripoMeshVersion
  return {...e,customData:data}
}
export function setTripoStudioLink(api: API, id: string, address: string | null) {
  const elements = api.getSceneElementsIncludingDeleted(), item = elements.find(e => e.id === id && !e.isDeleted)
  if (!item || item.locked || !tripoMeshResult(item)) throw new Error('Select an unlocked Tripo mesh result to change its editor link.')
  const data: Record<string, unknown> = { ...item.customData }
  if (address === null) delete data.muraTripoStudioUrl
  else {
    const url = tripoEditorUrl(address)
    if (!url) throw new Error('Copy the address of this model in the Tripo Studio editor, not a share or download link.')
    data.muraTripoStudioUrl = url
  }
  api.updateScene({ elements: elements.map(e => e.id === id ? newElementWith(item, {customData:data}) : e), captureUpdate:CaptureUpdateAction.IMMEDIATELY })
}

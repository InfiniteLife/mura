import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { expect, test, vi } from 'vitest'
import { insertCard, safePastedMesh, setTripoStudioLink } from '../src/board/mesh/meshElements'
import { tripoMeshResult } from '../src/shared/tripoStudio'
import type { MeshCard } from '../src/shared/mesh'

vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { IMMEDIATELY: 'immediate' },
  newElementWith: (e: ExcalidrawElement, changes: object) => ({ ...e, ...changes, version: e.version + 1 }),
  convertToExcalidrawElements: (shapes: {id?:string}[], opts?:{regenerateIds:boolean}) => shapes.map(s => ({
    ...s, id: opts?.regenerateIds === false && s.id ? s.id : crypto.randomUUID(), version: 1, isDeleted: false })),
  viewportCoordsToSceneCoords: () => ({ x: 0, y: 0 }),
}))
const card: MeshCard = { sourceId:'2c6fb870-eb95-4c4e-a785-e84f3d550481',posterRevision:'a'.repeat(64),shading:'material' }
const output = { runId:'run',generatorId:'setup',outputId:'result',taskId:'task',taskType:'multiview_to_model',kind:'mesh',role:'model' }
const link = 'https://studio.tripo3d.ai/workspace/generate/09d5a741-0d53-49d7-a1d7-0916f291bf67'
const poster = 'data:image/png;base64,test'
function board() {
  let live:ExcalidrawElement[] = [], selection:Record<string,boolean>={other:true}, tool='text'
  const api = {
    getSceneElementsIncludingDeleted: () => live, getSceneElements: () => live.filter(e => !e.isDeleted),
    getAppState: () => ({ zoom:{value:1}, selectedElementIds:selection }), setActiveTool: (t:{type:string}) => {tool=t.type},
    addFiles: vi.fn(), updateScene: (s:{elements:ExcalidrawElement[];appState?:{selectedElementIds:Record<string,boolean>}}) => {
      live=s.elements; if(s.appState)selection=s.appState.selectedElementIds
    },
  }
  return {api:api as unknown as ExcalidrawImperativeAPI,state:()=>({live,selection,tool}),added:api.addFiles}
}

test('delivering a generated mesh adds a traceable standard mesh card without stealing selection or tool',()=>{
  const {api,state,added}=board()
  const options={id:'generated',scene:{x:320,y:520,side:210},select:false,customData:{muraTripoOutput:output}}
  const id=insertCard(api,'Lantern',card,poster,undefined,options)
  expect(state()).toMatchObject({selection:{other:true},tool:'text',live:[{id:'generated',type:'image',x:320,y:520,width:210,height:210,
    customData:{name:'Lantern',muraMesh:card,muraTripoOutput:output}}]})
  expect(id).toBe('generated')
  expect(()=>insertCard(api,'Collision',card,poster,undefined,options)).toThrow(/already/i)
  expect(added).toHaveBeenCalledTimes(1)
})

test('ordinary mesh insertion still selects the new card and foreign mesh posters do not retain Tripo actions',()=>{
  const {api,state}=board()
  insertCard(api,'Imported',card,poster)
  const item=state().live[0]
  expect(state()).toMatchObject({tool:'selection',selection:{[item.id]:true}})
  expect(tripoMeshResult(item)).toBeUndefined()
  const foreign={...item,customData:{...item.customData,muraTripoOutput:output,muraTripoStudioUrl:link,muraTripoMeshVersion:{}}}
  expect(safePastedMesh(foreign).customData).not.toHaveProperty('muraMesh')
  expect(safePastedMesh(foreign).customData).not.toHaveProperty('muraTripoStudioUrl')
  expect(safePastedMesh(foreign).customData).not.toHaveProperty('muraTripoOutput')
  expect(safePastedMesh(foreign).customData).not.toHaveProperty('muraTripoMeshVersion')
})

test('an attached editor link belongs only to its selected result, never to an edited export automatically',()=>{
  const {api,state}=board()
  const original=insertCard(api,'Generated',card,poster,undefined,{customData:{muraTripoOutput:output}})
  expect(setTripoStudioLink).toBeTypeOf('function')
  setTripoStudioLink(api,original,link)
  const generated=tripoMeshResult(state().live[0])!
  expect(generated).toMatchObject({edited:false,editorUrl:link,origin:{originalSourceId:card.sourceId,taskId:'task',runId:'run',outputId:'result',generatorId:'setup'}})
  const changed=insertCard(api,'Edited export',{...card,sourceId:'a35001b1-5376-4e50-9317-24699302a693'},poster,undefined,
    {customData:{muraTripoMeshVersion:generated.origin}})
  expect(tripoMeshResult(state().live[1])).toMatchObject({edited:true,origin:generated.origin,editorUrl:null})
  expect(state().live[1].customData).not.toHaveProperty('muraTripoOutput')
  expect(()=>setTripoStudioLink(api,changed,link+'?token=private')).toThrow(/editor/i)
  expect(state().live[1].customData).not.toHaveProperty('muraTripoStudioUrl')
  expect(state().live[0].customData?.muraTripoStudioUrl).toBe(link)
  setTripoStudioLink(api,original,null)
  expect(state().live[0].customData).not.toHaveProperty('muraTripoStudioUrl')
  expect(state().live[0].customData?.muraMesh).toEqual(card)
})

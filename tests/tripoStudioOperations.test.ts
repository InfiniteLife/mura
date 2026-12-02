import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { buildTripoRequest, defaultTripoConfig, describeTripo, reconcileTripoSettings, type TripoConfig, type TripoInputs } from '../src/shared/tripoCatalog'
import { creationTools, studioOperations, studioQueryTools } from '../src/shared/tripoStudioSteps'
import { studioTools } from '../src/shared/tripoStudioSchema'
import { StudioClient, studioUploadPlan } from '../src/main/tripo/studioClient'
import { tripoArtifacts } from '../src/main/tripo/artifacts'

const id=randomUUID(), motion=randomUUID(),taskId=randomUUID(),imageId=randomUUID()
const empty={prompt:'',images:[]}, ref={...empty,images:[{role:'image',value:'uploads/reference.png'}]}
const submit=(op:string,inputs:TripoInputs=empty,settings:TripoConfig['settings']={},model?:string)=>
  buildTripoRequest({...defaultTripoConfig('studio-'+op),...(model&&{model}),settings},inputs).body

it('classifies every advertised Studio tool exactly once: board job, account action, or controlled upload',()=>{
  const routed=[...creationTools,...studioQueryTools,'tripo_create_image_upload_grant','tripo_create_model_upload_grant']
  expect(routed.sort()).toEqual([...studioTools].sort())
  expect(studioOperations).toHaveLength(20)
})
it('checks the actual Studio grant formats and image/model size limits',()=>{
  expect(studioUploadPlan('source.glb','model/gltf-binary',100*1024*1024).grantTool).toBe('tripo_create_model_upload_grant')
  expect(studioUploadPlan('source.webp','image/webp',20*1024*1024).args).toEqual({content_type:'image/webp',size_bytes:20*1024*1024})
  expect(()=>studioUploadPlan('source.glb','model/gltf-binary',100*1024*1024+1)).toThrow()
  expect(()=>studioUploadPlan('source.blend','application/octet-stream',80)).toThrow()
})
it('can build all twenty Studio jobs without mixing Studio asset IDs with API task routes',()=>{
  const mesh={...empty,mesh:id},prompt={...empty,prompt:'lantern'},views={...empty,images:[{role:'front',value:'view/front'},{role:'right',value:'view/right'}]}
  const cases:[string,TripoInputs,TripoConfig['settings']?][]=[
    ['text-to-model',prompt],['image-to-model',ref],['multiview-to-model',views],['generate-multiview-images',ref],['split-image',ref],['upscale-image',ref],
    ['remesh-model',mesh,{face_limit:4000,quad:false}],['smart-low-poly-model',mesh,{face_limit:8000,quad:true,do_bake:true,part_names:'["body"]'}],
    ['texture-model',{...mesh,prompt:'sandstone'},{texture_quality:'standard',delight:true}],['generate-pbr',mesh],['uv-unwrap',mesh],
    ['texture-upscale',mesh,{texture_quality:'extreme'}],['segment-model',mesh,{segmentation_granularity:'simple'}],['complete-model',mesh],
    ['rig-model',mesh,{topology:'biped',spec:'unreal'}],['retarget-model',mesh,{motion_source:'user_generated',motion_id:motion}],
    ['copy-model',mesh],['text-to-motion',empty,{segments:'[{"prompt":"walk","duration_seconds":2}]'}],
    ['export-model',mesh,{format:'fbx',texture_packaging:'embedded',fbx_preset:'blender',texture_size:'2048'}],['import-model',{...empty,mesh:'uploads/source.glb'},{skip_normalization:true}],
  ]
  expect(cases.map(([op])=>'studio-'+op).sort()).toEqual(studioOperations.map(o=>o.id).sort())
  for(const [op,inputs,settings] of cases)expect(submit(op,inputs,settings)).not.toHaveProperty('idempotency_key')
  expect(submit('export-model',mesh,{format:'glb',texture_size:'8192'})).toMatchObject({texture_size:8192,source_model_id:id})
  expect(submit('texture-model',empty,{mesh_source:'Studio model ID',source_model_id:id,image_source:'Studio view references',
    images:JSON.stringify({front:'grant/front',back:'grant/back'}),texture_quality:'extreme',delight:false,style_image_key:'style'})).toMatchObject({images:{front:'grant/front',back:'grant/back'},delight:false})
  expect(submit('split-image',empty,{image_source:'Studio image ID',image_id:imageId})).toEqual({image_id:imageId})
})
it('shows the five verified geometry versions and honors their conditional modeling controls',()=>{
  const c=defaultTripoConfig('studio-text-to-model'),prompt={...empty,prompt:'lantern'}
  expect(describeTripo(c).models).toHaveLength(5)
  expect(submit('text-to-model',prompt,{negative_prompt:'glass',generate_parts:true,segmentation_granularity:'detailed',face_limit:1000000})).toMatchObject({texture:false,negative_prompt:'glass',segmentation_granularity:'detailed'})
  expect(submit('text-to-model',prompt,{texture:true,pbr:true,delight:false,texture_quality:'extreme',symmetry:true},'Nexus-v2.0-20260801')).toMatchObject({family:'smart_mesh',pbr:true,symmetry:true})
  expect(()=>submit('text-to-model',prompt,{quad:true},'Nexus-v1.0-20260214')).toThrow()
  expect(()=>submit('text-to-model',prompt,{face_limit:2000001,geometry_quality:'detailed'})).toThrow()
  expect(reconcileTripoSettings({...c,settings:{generate_parts:true,texture:true,pbr:true}}).settings).toEqual({generate_parts:true})
  expect(()=>submit('text-to-model',prompt,{},'v3.5')).toThrow()
})
it('rejects incompatible inputs and nested arguments before transmitting a file',()=>{
  expect(()=>submit('multiview-to-model',{...empty,images:[{role:'front',value:id}]})).toThrow(/other named view/)
  expect(()=>submit('import-model',{...empty,mesh:'object-key'},{transform_matrix:'[1,2]'})).toThrow()
  expect(()=>submit('complete-model',{...empty,mesh:id},{part_names:'["cap","cap"]'})).toThrow()
  expect(()=>submit('text-to-motion',empty,{segments:'[{"prompt":"go","duration_seconds":12}]'})).toThrow()
  expect(()=>submit('export-model',{...empty,mesh:id},{format:'obj',texture_packaging:'embedded'})).toThrow(/vertex colors/)
})
it('uses image-task lookup and preserves individual output identities and view labels',async()=>{
  const call=vi.fn(),data=(structuredContent:unknown)=>({structuredContent}),parts=[randomUUID(),randomUUID()]
  const c=new StudioClient(call,vi.fn(),'tripo_generate_multiview_images')
  call.mockResolvedValueOnce(data({found:true,task:{task_id:taskId}}))
  await c.recover('tripo_generate_multiview_images',id)
  expect(call.mock.calls[0][0]).toBe('tripo_get_image_task_by_idempotency_key')
  call.mockResolvedValueOnce(data({task:{task_id:taskId,status:'success',image_ids:parts}}))
  parts.forEach((p,i)=>call.mockResolvedValueOnce(data({image:{image_id:p,source_task_id:taskId,result_key:i?'left':'front',download_url:'https://cdn.tripo3d.ai/view.png'}})))
  const result=await c.task(taskId),files=tripoArtifacts('studio-generate-multiview-images',result.output)
  expect(call.mock.calls[1][0]).toBe('tripo_get_image_task')
  expect(files.map(f=>[f.kind,f.role,f.studioAssetId])).toEqual([['image','front',parts[0]],['image','left',parts[1]]])
})
it.each([['tripo_export_model','export_id','export','tripo_get_model_export'],['tripo_text_to_motion','motion_id','motion','tripo_get_motion_asset']] as const)(
  'looks up the actual deliverable for %s, not the source model',async(op,key,kind,lookup)=>{
    const call=vi.fn().mockResolvedValueOnce({structuredContent:{task:{task_id:taskId,status:'success',[key]:id}}})
      .mockResolvedValueOnce({structuredContent:{[kind]:{[key]:id,[kind==='export'?'task_id':'source_task_id']:taskId,download_url:'https://cdn.tripo3d.ai/result.fbx'}}})
    const c=new StudioClient(call,vi.fn(),op)
    expect((await c.task(taskId)).output.studioAssets).toMatchObject([{kind,assetId:id}])
    expect(call.mock.calls[1][0]).toBe(lookup)
  })
it('delivers a successful retarget clip even without a signed model download',async()=>{
  const call=vi.fn().mockResolvedValueOnce({structuredContent:{task:{task_id:taskId,status:'success',retarget_result:{model_id:id,animation_clip:'walk'}}}})
    .mockResolvedValueOnce({structuredContent:{model:{model_id:id}}})
  const c=new StudioClient(call,vi.fn(),'tripo_retarget_model')
  expect(tripoArtifacts('studio-retarget-model',(await c.task(taskId)).output)).toMatchObject([{kind:'report',report:expect.stringContaining('Animation clip: walk\nStudio model ID: '+id)}])
})
it('does not submit a paid part operation for an unverified part name',async()=>{
  const call=vi.fn().mockResolvedValueOnce({structuredContent:{model:{model_id:id},parts_known:true,part_names:['frame']}})
  const c=new StudioClient(call,vi.fn(),'tripo_complete_model')
  await expect(c.submit('tripo_complete_model',{source_model_id:id,part_names:['stale part']},undefined,taskId)).rejects.toThrow(/No task was submitted/)
  expect(call.mock.calls.map(([tool])=>tool)).toEqual(['tripo_get_model_asset'])
})

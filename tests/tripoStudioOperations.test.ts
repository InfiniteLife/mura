import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { buildTripoRequest, defaultTripoConfig, describeTripo, reconcileTripoSettings, type TripoConfig, type TripoInputs } from '../src/shared/tripoCatalog'
import { creationTools, studioOperations, studioQueryTools, studioTool } from '../src/shared/tripoStudioSteps'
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
it('routes and recovers all twenty Studio jobs through MCP, without replaying submissions',async()=>{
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
  for(const [op,inputs,settings] of cases) {
    const body=submit(op,inputs,settings), tool=studioTool('studio-'+op), key=randomUUID()
    const isImage=['generate-multiview-images','split-image','upscale-image'].includes(op)
    const recovery=isImage?'tripo_get_image_task_by_idempotency_key':'tripo_get_model_task_by_idempotency_key'
    expect(body).not.toHaveProperty('idempotency_key')
    const call=vi.fn(async(name:string,args:Record<string,unknown>)=>{
      if(name==='tripo_get_model_asset')return {structuredContent:{model:{model_id:id},parts_known:true,part_names:['body']}}
      if(name===tool && args.idempotency_key===key)return {structuredContent:{task:{task_id:taskId},idempotency_key:key}}
      if(name===recovery && args.idempotency_key===key && args.creation_tool===tool)return {structuredContent:{found:true,task:{task_id:taskId}}}
      throw new Error('Unexpected route: '+name)
    })
    const client=new StudioClient(call,vi.fn(),tool)
    expect(await client.submit(tool,body,undefined,key)).toBe(taskId)
    expect(await client.recover(tool,key)).toBe(taskId)
    expect(call.mock.calls.filter(([name])=>name===tool)).toHaveLength(1)
  }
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
it.each(['text-to-model','image-to-model','multiview-to-model'])('enforces live topology limits for %s',op=>{
  const inputs=op==='text-to-model'?{...empty,prompt:'  lantern  '}:op==='image-to-model'?ref:
    {...empty,images:[{role:'front',value:'front-key'},{role:'back',value:'back-key'}]}
  for(const model of ['v3.1-20260211','v3.0-20250812','v2.5-20250123']) {
    expect(()=>submit(op,inputs,{face_limit:19999},model)).toThrow(/20000/)
    expect(submit(op,inputs,{face_limit:20000},model).face_limit).toBe(20000)
    expect(submit(op,inputs,{face_limit:500,quad:true},model).face_limit).toBe(500)
  }
  const p2='Nexus-v2.0-20260801'
  expect(()=>submit(op,inputs,{face_limit:20001},p2)).toThrow(/20000/)
  expect(submit(op,inputs,{face_limit:25000,quad:false},p2).face_limit).toBe(25000)
  expect(()=>submit(op,inputs,{face_limit:25001,quad:false},p2)).toThrow(/25000/)
  if(op==='text-to-model')expect(submit(op,inputs).prompt_text).toBe(inputs.prompt)
})
it('rejects incompatible inputs and nested arguments before transmitting a file',()=>{
  expect(()=>submit('multiview-to-model',{...empty,images:[{role:'front',value:id}]})).toThrow(/other named view/)
  expect(()=>submit('import-model',{...empty,mesh:'object-key'},{transform_matrix:'[1,2]'})).toThrow()
  expect(()=>submit('complete-model',{...empty,mesh:id},{part_names:'["cap","cap"]'})).toThrow()
  expect(()=>submit('text-to-motion',empty,{segments:'[{"prompt":"go","duration_seconds":12}]'})).toThrow()
  expect(()=>submit('export-model',{...empty,mesh:id},{format:'obj',texture_packaging:'embedded'})).toThrow(/vertex colors/)
})
it.each(studioOperations.filter(o=>o.output==='image'))('uses image-task lookup and preserves individual outputs for $id',async op=>{
  const call=vi.fn(),data=(structuredContent:unknown)=>({structuredContent}),parts=[randomUUID(),randomUUID()]
  const c=new StudioClient(call,vi.fn(),studioTool(op.id))
  call.mockResolvedValueOnce(data({found:true,task:{task_id:taskId}}))
  await c.recover(op.path,id)
  expect(call.mock.calls[0][0]).toBe('tripo_get_image_task_by_idempotency_key')
  call.mockResolvedValueOnce(data({task:{task_id:taskId,status:'success',image_ids:parts}}))
  parts.forEach((p,i)=>call.mockResolvedValueOnce(data({image:{image_id:p,source_task_id:taskId,result_key:i?'left':'front',download_url:'https://cdn.tripo3d.ai/view.png'}})))
  const result=await c.task(taskId),files=tripoArtifacts(op.id,result.output)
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
it('downloads the standalone retarget clip, never the source mesh',async()=>{
  const url='https://cdn.tripo3d.ai/walk.glb'
  const call=vi.fn().mockResolvedValueOnce({structuredContent:{task:{task_id:taskId,status:'success',
    retarget_result:{model_id:id,animation_clip:'walk.glb',download_url:url}}}})
  const c=new StudioClient(call,vi.fn(),'tripo_retarget_model')
  expect(tripoArtifacts('studio-retarget-model',(await c.task(taskId)).output)).toMatchObject([{kind:'file',url,extension:'glb',role:'Animation clip'}])
  expect(call).toHaveBeenCalledOnce()
})
it('recovers a missing clip URL only from the matching model, task and filename',async()=>{
  const task={task_id:taskId,status:'success',retarget_result:{model_id:id,animation_clip:'walk.fbx'}}
  const clip={task_id:taskId,animation_clip:'walk.fbx',download_url:'https://cdn.tripo3d.ai/clip.fbx'}
  const call=vi.fn(), client=new StudioClient(call,vi.fn(),'tripo_retarget_model')
  for(const data of [{model:{model_id:motion},animations:[clip]}, {model:{model_id:id},animations:[{...clip,task_id:motion}]},
    {model:{model_id:id,model_url:clip.download_url},animations:[{...clip,animation_clip:'run.fbx'}]}]) {
    call.mockResolvedValueOnce({structuredContent:data})
    await expect(client.animation(task,taskId)).rejects.toThrow(/Resume the existing task/)
  }
  call.mockResolvedValueOnce({structuredContent:{model:{model_id:id},animations:[clip]}})
  expect(await client.animation(task,taskId)).toMatchObject({url:clip.download_url})
})
it('does not submit a paid part operation for an unverified part name',async()=>{
  const call=vi.fn().mockResolvedValueOnce({structuredContent:{model:{model_id:id},parts_known:true,part_names:['frame']}})
  const c=new StudioClient(call,vi.fn(),'tripo_complete_model')
  await expect(c.submit('tripo_complete_model',{source_model_id:id,part_names:['stale part']},undefined,taskId)).rejects.toThrow(/No task was submitted/)
  expect(call.mock.calls.map(([tool])=>tool)).toEqual(['tripo_get_model_asset'])
})

it.each(studioOperations.filter(o=>o.output==='mesh'))('collects the delivered models for $id, including multiple parts and quad FBX',async op=>{
  const ids=[randomUUID(),randomUUID()]
  const call=vi.fn().mockResolvedValueOnce({structuredContent:{task:{task_id:taskId,status:'success',model_ids:ids}}})
  for(const [i,model_id] of ids.entries())call.mockResolvedValueOnce({structuredContent:{model:{
    model_id,source_task_id:taskId,model_url:'https://cdn.tripo3d.ai/result.'+(i?'fbx':'glb')}}})
  const client=new StudioClient(call,vi.fn(),studioTool(op.id))
  expect(tripoArtifacts(op.id,(await client.task(taskId)).output)).toMatchObject([
    {kind:'mesh',extension:'glb',studioAssetId:ids[0]}, {kind:'file',extension:'fbx',studioAssetId:ids[1]},
  ])
  expect(call.mock.calls.map(([tool])=>tool)).toEqual(['tripo_get_model_task','tripo_get_model_asset','tripo_get_model_asset'])
})

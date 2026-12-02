import { flag, imageSlot, meshSlot, promptSlot, select, VIEWS, type TripoConfig, type TripoInputs, type TripoField, type TripoDescriptor, type TripoSlot } from './tripoCatalogSchema'
import { studioContracts } from './tripoStudioContracts'
import { studioField, studioLabel, studioSchema, studioWireValue, validateStudioValue, type StudioTool } from './tripoStudioSchema'

const imageTools = studioContracts.tripo_get_image_task_by_idempotency_key.properties.creation_tool.enum
const modelTools = studioContracts.tripo_get_model_task_by_idempotency_key.properties.creation_tool.enum
export const creationTools = [...modelTools,...imageTools] as const
export type CreationTool = typeof creationTools[number]
export const isCreationTool = (s:string):s is CreationTool => creationTools.some(t=>t===s)
export const isStudioImageTask = (s:string) => imageTools.some(t=>t===s)
const byId = new Map(creationTools.map(t=>['studio-'+t.slice(6).replaceAll('_','-'),t]))
export const isStudioStep = (id:string) => byId.has(id)
export function studioTool(id:string) {
  const t=byId.get(id)
  if (!t) throw new Error('Unknown Studio step.')
  return t
}
const models = ['v3.1-20260211','v3.0-20250812','v2.5-20250123','Nexus-v2.0-20260801','Nexus-v1.0-20260214']
const names:Partial<Record<CreationTool,string>>={tripo_text_to_model:'Studio text to mesh',tripo_image_to_model:'Studio image to mesh',
  tripo_multiview_to_model:'Studio views to mesh',tripo_generate_multiview_images:'Generate turnaround images',tripo_split_image:'Split image into subjects',
  tripo_upscale_image:'Upscale image',tripo_smart_low_poly_model:'Smart low-poly mesh',tripo_texture_upscale:'Upscale mesh textures'}
export const studioOperations:Array<Pick<TripoDescriptor,'id'|'label'|'group'|'path'|'models'|'output'|'maxCount'>>=Array.from(byId,([id,t])=>({
  id,label:names[t]??studioLabel(t),group:isStudioImageTask(t)?'Studio MCP: Images':t.endsWith('_to_model')?'Studio MCP: Modeling':'Studio MCP: Processing',
  path:t,models:t.endsWith('_to_model')?models:[],output:isStudioImageTask(t)?'image':['tripo_text_to_motion','tripo_retarget_model','tripo_export_model'].includes(t)?'file':'mesh',maxCount:1,
}))
export const studioModelLabel = (m:string) => ({'v3.1-20260211':'HD 3.1','v3.0-20250812':'HD 3.0','v2.5-20250123':'HD 2.5',
  'Nexus-v2.0-20260801':'Smart Mesh P2','Nexus-v1.0-20260214':'Smart Mesh P1'}[m]??m)

export function studioStage(c:TripoConfig) {
  const t=studioTool(c.operation),s=c.settings,schema=studioSchema(t),p=schema.properties!, fields:TripoField[]=[],slots:TripoSlot[]=[]
  const skip=new Set(['family','model_version','idempotency_key'])
  const local=(key:string,label:string,options:string[])=>{
    fields.push(select(key,label,options,options[0],{local:true}))
    return s[key]??options[0]
  }
  if (t.endsWith('_to_model')) {
    const hd=!c.model?.startsWith('Nexus'), p2=c.model===models[3], parts=hd && s.generate_parts===true
    if (!hd) ['negative_prompt','generate_parts'].forEach(k=>skip.add(k))
    if (c.model!==models[0]) skip.add('geometry_quality')
    if (!p2) skip.add('symmetry')
    if (!hd&&!p2 || parts) skip.add('quad')
    if (!parts) skip.add('segmentation_granularity')
    if (parts) skip.add('texture')
    else {fields.push(flag('texture','Generate textures',false,{required:true}));skip.add('texture')}
    if (parts || s.texture!==true) ['delight','texture_quality','pbr'].forEach(k=>skip.add(k))
  }
  if ('source_model_id' in p && local('mesh_source','Source model',['Board result','Studio model ID'])==='Board result') {
    slots.push(meshSlot('task','Studio model result'));skip.add('source_model_id')
  }
  if (t==='tripo_import_model' && local('mesh_source','Import source',['Board mesh','Uploaded model key'])==='Board mesh') {
    slots.push(meshSlot('file','Original mesh'));skip.add('resource_key')
  }
  if (t==='tripo_texture_model' || 'image_id' in p) {
    const texture=t==='tripo_texture_model', key='image_key' in p?'image_key':'resource_key'
    const mode=local('image_source','Reference source',texture?['Prompt','Board image','Studio image ID','Uploaded image key','Board views','Studio view references']:
      ['Board image','Studio image ID','Uploaded image key'])
    for (const k of ['image_id',key,'prompt_text','images']) skip.add(k)
    if(mode==='Board image') slots.push(imageSlot('image','Reference image',1))
    if(mode==='Studio image ID') skip.delete('image_id')
    if(mode==='Uploaded image key') skip.delete(key)
    if(mode==='Prompt') slots.push(promptSlot(true))
    if(mode==='Studio view references') skip.delete('images')
    if(mode==='Board views') for(const v of VIEWS) slots.push(imageSlot(v,studioLabel(v)+' view',v==='front'?1:0))
  }
  if (t==='tripo_text_to_model') {slots.push(promptSlot(true));skip.add('prompt_text')}
  if (t==='tripo_multiview_to_model' && local('view_source','View source',['Board views','Studio view references'])==='Board views') {
    for(const v of VIEWS) { slots.push(imageSlot(v,studioLabel(v)+' view',v==='front'?1:0));skip.add(v) }
  }
  if (t==='tripo_export_model') {
    if(s.format!=='fbx') skip.add('fbx_preset')
    if(s.format!=='obj') skip.add('export_vertex_colors')
    if(!['fbx','obj'].includes(String(s.format))) skip.add('texture_packaging')
  }
  for (const [key,prop] of Object.entries(p)) if (!skip.has(key)) {
    const f=studioField(key,prop,schema.required?.includes(key)??false)
    if (key==='face_limit' && t.endsWith('_to_model')) {
      const smart=c.model?.startsWith('Nexus'), quad=s.quad??c.model===models[3]
      f.min=smart || quad ? 500 : 20000
      f.max=smart ? (c.model===models[3] && !quad ? 25000 : 20000) : quad ? 50000 : s.geometry_quality==='detailed'?2000000:1000000
      f.help=`Range: ${f.min} to ${f.max} faces. Leave blank for Studio's default.`
    }
    if (key==='texture_quality') f.help='Standard: 2K. Detailed: 4K. Extreme: 8K. Higher tiers may require a paid plan and more credits.'
    if (key==='delight') f.label='Remove baked lighting'
    if (key==='image_id' && (t==='tripo_texture_model' || t==='tripo_image_to_model')) f.help='Use a Studio ID backed by an upload. For a generated image, select the board image to upload its original instead.'
    if (key==='motion_id') f.help=s.motion_source==='user_generated'?'Use a personal motion asset ID, not its task ID.':'Find preset IDs under Studio assets & tasks > List motion presets.'
    if (key==='part_names') f.help='Look up the source model under Studio assets & tasks > Get model asset to find its part names.'
    if (key==='segmentation_granularity' && s.generate_parts===true) { f.required=true;f.default='balanced' }
    if (key==='texture_packaging') f.required=true
    if (key==='quad' && c.model===models[3]) f.default=true
    if (key==='face_limit' && t==='tripo_smart_low_poly_model' && s.quad===true) f.max=10000
    fields.push(f)
  }
  const notes:Partial<Record<CreationTool,string>>={
    tripo_remesh_model:'Requires an untextured, unsegmented, unrigged whole model. For textured or segmented models use Smart low-poly mesh.',
    tripo_rig_model:'Use a whole model that is not already rigged. The skeleton target does not change the file format.',
    tripo_retarget_model:'Requires a rigged model. Returns a standalone animation clip, not an animated mesh.',
    tripo_text_to_motion:'Produces a standalone motion. Use its Studio motion ID in Retarget model.',
    tripo_export_model:'Exports geometry and rig, not retargeted clips. Use Save original instead if you already have the native format.',
    tripo_complete_model:'Use a segmented model. Omit part names to complete all available parts.',
    tripo_import_model:'Board import uses the original GLB. For FBX, OBJ or STL use Upload model under Studio assets & tasks.',
  }
  return {fields,slots,note:t.endsWith('_to_model')?'Triangles return a GLB for the mesh viewer. Quads (P2 default) can return an FBX; use Save original or export to GLB.':
    isStudioImageTask(t)?'Produces images from an existing reference, not a prompt.':notes[t]}
}

export function studioRequest(c:TripoConfig, inputs:TripoInputs) {
  const t=studioTool(c.operation), schema=studioSchema(t),props=schema.properties!, body:Record<string,unknown>={}
  for(const field of studioStage(c).fields) {
    if(field.local) continue
    const v=c.settings[field.key]??(field.required?field.default:undefined)
    if(v!==undefined && v!=='') body[field.key]=studioWireValue(props[field.key],v)
    else if(field.required) throw new Error(field.label+' is required.')
  }
  if(t.endsWith('_to_model')) Object.assign(body,{model_version:c.model,family:c.model?.startsWith('Nexus')?'smart_mesh':'hd',texture:c.settings.texture===true})
  if(inputs.prompt) body.prompt_text=inputs.prompt
  if(inputs.mesh) body[t==='tripo_import_model'?'resource_key':'source_model_id']=inputs.mesh
  const views:Record<string,string>={}
  for(const i of inputs.images) if(i.role==='image') body['image_key' in props?'image_key':'resource_key']=i.value
    else views[i.role]=i.value
  if(t==='tripo_multiview_to_model') Object.assign(body,views)
  else if(Object.keys(views).length) body.images=views
  if ('image_id' in props && ![body.image_id,body.image_key,body.resource_key,body.prompt_text,body.images].some(Boolean)) throw new Error('Choose a Studio reference input.')
  if(body.image_id) validateStudioValue({type:'string',format:'uuid'},body.image_id,'Studio image ID')
  if(body.motion_source==='user_generated') validateStudioValue({type:'string',format:'uuid'},body.motion_id,'Studio motion ID')
  if (t==='tripo_multiview_to_model' || body.images) {
    const v=(body.images??body) as Record<string,unknown>
    if (!v.front || ![v.left,v.right,v.back].some(Boolean)) throw new Error('Choose a front view and at least one other named view.')
  }
  if (body.format==='obj' && body.texture_packaging==='embedded' && body.export_vertex_colors!==true) throw new Error('Embedded OBJ requires vertex colors; otherwise choose ZIP.')
  if (typeof body.name==='string' && (/[\\/:*?"<>|\x00-\x1f]/.test(body.name)||new TextEncoder().encode(body.name).length>240)) throw new Error('Use a safe export filename, up to 240 bytes.')
  validateStudioValue(schema,{...body,idempotency_key:'preflight'},studioLabel(t))
  if(Array.isArray(body.segments)) {
    for(let i=1;i<body.segments.length;i++) {
      const end=body.segments[i-1].waypoints?.points[1].coordinates,start=body.segments[i].waypoints?.points[0].coordinates
      if(end && start && (start[0]!==end[0] || start[1]!==end[1]))throw new Error('Adjacent motion paths must share their end and start coordinates.')
    }
  }
  return body
}

export const studioQueryTools=Object.keys(studioContracts).filter(k=>k.startsWith('tripo_list_')||k.startsWith('tripo_get_')||k==='tripo_cancel_model_task') as StudioTool[]

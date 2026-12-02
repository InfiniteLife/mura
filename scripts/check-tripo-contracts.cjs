const assert = require('node:assert/strict')
const { mkdtemp, rm, rmdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { buildSync } = require('esbuild')

// Verify the output fields the adapter consumes, not incidental descriptions
// or extra fields. In particular a model URL is not a retarget clip.
function checkOutput(tool,schema) {
  const needs=(path,type='string')=>{
    const field=path.split('.').reduce((s,k)=>k==='[]'?s?.items:s?.properties?.[k],schema)
    assert([field?.type].flat().includes(type),tool+' output changed: '+path+' must support '+type)
  }
  if(tool.startsWith('tripo_create_')) {
    for(const k of ['object_key','upload_url','expire_time'])needs('upload_grant.'+k)
    needs('upload_grant.required_headers','object')
  } else if(tool.startsWith('tripo_list_')) {
    const key=tool.includes('_tasks')?'task':tool.includes('exports')?'export':tool.includes('motion')?'motion':tool.includes('image')?'image':'model'
    needs(key+'s','array');needs(key+'s.[].'+key+'_id');needs('next_page_token')
  } else if(tool.endsWith('_asset') || tool==='tripo_get_model_export') {
    const key=tool.endsWith('_export')?'export':tool.split('_')[2]
    needs(key+'.'+key+'_id')
    needs(key+'.'+(key==='export'?'task_id':'source_task_id'))
    needs(key+'.'+(key==='model'?'model_url':'download_url'))
    if(key==='model') {
      needs('parts_known','boolean');needs('part_names.[]')
      for(const k of ['task_id','animation_clip','download_url'])needs('animations.[].'+k)
    }
    if(key==='image')needs('image.result_key')
  } else {
    needs('task.task_id');needs('task.status')
    if(tool==='tripo_get_model_task') {
      for(const k of ['model_ids.[]','motion_id','export_id','retarget_result.model_id','retarget_result.animation_clip','retarget_result.download_url'])needs('task.'+k)
    } else if(tool==='tripo_get_image_task')needs('task.image_ids.[]')
    else if(tool.endsWith('_by_idempotency_key')) {needs('found','boolean');needs('admission_unconfirmed','boolean')}
    else if(tool.endsWith('_progress'))needs('task.progress','integer')
    else if(tool!=='tripo_cancel_model_task')needs('idempotency_key')
  }
}

// Explicit, read-only check using the existing Mura login. Never calls a Studio tool.
async function check() {
  const root=join(__dirname,'..'),temp=await mkdtemp(join(tmpdir(),'mura-studio-schema-'))
  const bundle=join(temp,'probe.cjs')
  let connection
  try {
    buildSync({stdin:{contents:"export {StudioConnection} from './src/main/tripo/studioConnection'; export {studioContracts} from './src/shared/tripoStudioContracts'",resolveDir:root},
      bundle:true,platform:'node',format:'cjs',outfile:bundle})
    const {StudioConnection,studioContracts}=require(bundle)
    connection=await StudioConnection.open(join(process.env.APPDATA,'Mura-Excalidraw-Development'))
    const {signedIn,tools}=await connection.catalog(true)
    assert(signedIn,'Sign in through Mura before checking contracts.')
    const expected=Object.keys(studioContracts)
    for(const k of expected) {
      assert(tools[k],k+' not available: check permissions in AI connections > Tripo.')
      const live=JSON.parse(JSON.stringify(tools[k].inputSchema,(k,v)=>k==='description'||k==='additionalProperties'&&v===false?undefined:v))
      assert.deepEqual(live,studioContracts[k],k+' inputs changed; review the provider contract.')
      checkOutput(k,tools[k].outputSchema)
    }
    console.log('PASS: '+expected.length+' input contracts and consumed output fields match authenticated Studio discovery; no asset or task calls.')
  } finally { if(connection)await connection.close();await rm(bundle,{force:true});await rmdir(temp) }
}
check().catch(e=>{console.error(e.message);process.exitCode=1})

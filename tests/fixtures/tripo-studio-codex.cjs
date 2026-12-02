// Copied as "app-server" next to a disposable Codex home, then invoked with Node instead of Codex.
const {appendFileSync, readFileSync} = require('node:fs')
const {createInterface} = require('node:readline')
const log = 'fixture-calls.jsonl', task_id = 'b425c44f-0a95-4022-8eb6-57b79ddec882', model_id = '613e3083-a298-495f-92ab-c5f9cd2229d5'
const imageTask='0206a838-3c83-4e02-a753-bbe93529a9af',imageIds=['9984d3d5-c849-4913-ab19-4ef4846e071d','51e70ebf-4a83-49ab-8ec2-07c519e26f31']
const tools = Object.fromEntries(['tripo_text_to_model','tripo_image_to_model','tripo_create_image_upload_grant','tripo_get_model_task',
  'tripo_get_model_asset','tripo_get_model_task_by_idempotency_key','tripo_generate_multiview_images','tripo_get_image_task','tripo_get_image_asset',
  'tripo_list_model_assets','tripo_cancel_model_task','tripo_export_model'].map(k=>[k,{name:k,inputSchema:{
    type:'object',properties:{model_version:{type:'string',minLength:1,maxLength:128,description:'Explicit model version'}}}}]))
const toolResult = structuredContent => ({content:[],structuredContent})
function result({method,params:p}) {
  if (method==='initialize') return {}
  if (method==='mcpServerStatus/list') return {data:[{name:p.serverName,authStatus:'oAuth',tools}]}
  if (method==='thread/start') return {thread:{id:'offline-thread'}}
  if (method!=='mcpServer/tool/call') throw Error('Unexpected RPC: '+method)
  appendFileSync(log,JSON.stringify({tool:p.tool,args:p.arguments})+'\n')
  switch(p.tool) {
    case 'tripo_create_image_upload_grant': return toolResult({upload_grant:{upload_url:'https://cdn.tripo3d.ai/input',object_key:'test/ref.png',
      required_headers:{'content-type':'image/png'},expire_time:new Date(Date.now()+60_000).toISOString()}})
    case 'tripo_image_to_model': throw Error('Fixture lost the response after the service received the request.')
    case 'tripo_get_model_task_by_idempotency_key': {
      const calls=readFileSync(log,'utf8').trim().split('\n').map(v=>JSON.parse(v))
      const original=calls.find(c=>c.tool===p.arguments.creation_tool && c.args.idempotency_key===p.arguments.idempotency_key)
      return toolResult(original ? {found:true,task:{task_id},admission_unconfirmed:false} : {found:false})
    }
    case 'tripo_get_model_task': return toolResult({task:{task_id,status:'success',model_ids:[model_id]}})
    case 'tripo_get_model_asset': return toolResult({model:{model_id,source_task_id:task_id,model_url:'https://cdn.tripo3d.ai/result.glb?sig=fake'}})
    case 'tripo_generate_multiview_images': return toolResult({task:{task_id:imageTask},idempotency_key:p.arguments.idempotency_key})
    case 'tripo_get_image_task': return toolResult({task:{task_id:imageTask,status:'success',image_ids:imageIds}})
    case 'tripo_get_image_asset': return toolResult({image:{image_id:p.arguments.image_id,source_task_id:imageTask,
      result_key:p.arguments.image_id===imageIds[0]?'right':'front',download_url:'https://cdn.tripo3d.ai/view.png'}})
    case 'tripo_list_model_assets':return toolResult({models:[{model_id,model_url:'https://cdn.tripo3d.ai/result.glb?sig=private'}]})
    default: throw Error('Unexpected tool: '+p.tool)
  }
}
createInterface({input:process.stdin}).on('line',line=>{
  const m=JSON.parse(line)
  if(m.id===undefined)return
  try { console.log(JSON.stringify({id:m.id,result:result(m)})) }
  catch(e){ console.log(JSON.stringify({id:m.id,error:{code:-32000,message:e.message}})) }
})

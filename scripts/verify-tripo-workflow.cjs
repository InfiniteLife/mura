const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdir, mkdtemp, readFile, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')

const root = join(__dirname,'..'), captures = join(root,'output','design','tripo-workflow-2026-11-22')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
let app, page
const button = name => page.getByRole('button',{name,exact:true})

// One generated test prop supplies both hand-painted-style fixture views and a self-contained, colored GLB.
async function prop() {
  const THREE=await import('three')
  const parts=[], materials=['#335546','#987349','#ffe199','#293833']
  const metal=(rt,rb,h,y,m) => parts.push([new THREE.CylinderGeometry(rt,rb,h,16).translate(0,y,0),m])
  metal(.50,.45,.16,.09,0); metal(.44,.50,.17,.25,0); metal(.34,.43,.09,.38,1)
  metal(.32,.32,.89,.86,2); metal(.45,.33,.08,1.35,1); metal(.35,.46,.20,1.48,0); metal(.19,.36,.12,1.63,0); metal(.17,.17,.12,1.72,1)
  for (const a of [.25,.75,1.25,1.75].map(n => n*Math.PI)) {
    parts.push([new THREE.CylinderGeometry(.032,.04,.98,8).translate(.36*Math.cos(a),.86,.36*Math.sin(a)),0])
  }
  for (const y of [.51,1.22]) parts.push([new THREE.TorusGeometry(.34,.026,6,24).rotateX(Math.PI/2).translate(0,y,0),1])
  parts.push([new THREE.TorusGeometry(.47,.048,8,32,Math.PI).translate(0,1.5,0),3])
  for (const x of [-.45,.45]) parts.push([new THREE.SphereGeometry(.079,10,8).translate(x,1.49,0),1])
  const chunks=[], bufferViews=[], accessors=[], primitives=[], faces=[]
  let offset=0
  function attribute(attr, min, max) {
    const bytes=Buffer.from(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength)
    const view=bufferViews.push({buffer:0,byteOffset:offset,byteLength:bytes.length})-1
    chunks.push(bytes);offset+=bytes.length
    return accessors.push({bufferView:view,componentType:5126,count:attr.count,type:'VEC3',...(min && {min,max})})-1
  }
  for (const [indexed,m] of parts) {
    const g=indexed.toNonIndexed(), p=g.getAttribute('position')
    g.computeBoundingBox()
    const pos=attribute(p,g.boundingBox.min.toArray(),g.boundingBox.max.toArray()), normal=attribute(g.getAttribute('normal'))
    primitives.push({attributes:{POSITION:pos,NORMAL:normal},material:m})
    for(let i=0;i<p.count;i+=3) faces.push([m,...[i,i+1,i+2].map(j=>new THREE.Vector3().fromBufferAttribute(p,j))])
  }
  const json=JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives}],
    buffers:[{byteLength:offset}],bufferViews,accessors,materials:materials.map(c=>({pbrMetallicRoughness:{
      baseColorFactor:[...new THREE.Color(c).toArray(),1],metallicFactor:.18,roughnessFactor:.55}}))})
  const header=Buffer.alloc(20), jsonBytes=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4)), binHeader=Buffer.alloc(8)
  header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+jsonBytes.length+offset,8);header.writeUInt32LE(jsonBytes.length,12);header.write('JSON',16)
  binHeader.writeUInt32LE(offset);binHeader.write('BIN\0',4)
  function view(angle,tint) {
    const camera=new THREE.PerspectiveCamera(26,1,.1,20)
    camera.position.set(Math.sin(angle)*5,2.6,Math.cos(angle)*5);camera.lookAt(0,1,0);camera.updateMatrixWorld()
    const sun=new THREE.Vector3(-.5,1,.8).normalize(), palette=[tint,...materials.slice(1)]
    return faces.flatMap(([m,a,b,c])=>{
      const tri=new THREE.Triangle(a,b,c), n=tri.getNormal(new THREE.Vector3()), center=tri.getMidpoint(new THREE.Vector3())
      if(n.dot(camera.position.clone().sub(center))<=0)return []
      const color=new THREE.Color(palette[m]).multiplyScalar(.47+.67*Math.max(0,n.dot(sun))).getStyle()
      const points=[a,b,c].flatMap(v=>{const p=v.clone().project(camera);return [Math.round((p.x+1)*180),Math.round((1-p.y)*180)]})
      return [{d:center.distanceToSquared(camera.position),poly:[color,...points]}]
    }).sort((a,b)=>b.d-a.d).map(face=>face.poly)
  }
  return {glb:Buffer.concat([header,jsonBytes,binHeader,...chunks]),views:[view(.35,'#386c55'),view(-.63,'#965f36')]}
}
async function rasterFixtures(views) {
  return page.evaluate(views => {
    const images=views.map((polys,i)=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=360
      const ctx=canvas.getContext('2d'), bg=ctx.createLinearGradient(0,0,0,360)
      bg.addColorStop(0,i?'#504740':'#484d47');bg.addColorStop(1,'#252624');ctx.fillStyle=bg;ctx.fillRect(0,0,360,360)
      ctx.fillStyle='#171a1880';ctx.beginPath();ctx.ellipse(180,306,66,12,0,0,Math.PI*2);ctx.fill()
      for(const [color,x1,y1,x2,y2,x3,y3] of polys) {
        ctx.fillStyle=ctx.strokeStyle=color;ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.lineTo(x3,y3);ctx.closePath();ctx.fill();ctx.stroke()
      }
      return canvas.toDataURL('image/png').split(',')[1]
    })
    const canvas=document.createElement('canvas');canvas.width=120;canvas.height=48
    const ctx=canvas.getContext('2d')
    ;['#456950','#9f7943','#e3cb96'].forEach((c,i)=>{ctx.fillStyle=c;ctx.fillRect(i*40,0,40,48)})
    return {images,palette:canvas.toDataURL('image/png').split(',')[1]}
  },views)
}

async function installFixture(project, images, glb) {
  await app.evaluate(({dialog,session},{project,images,glb})=>{
    const f=global.muraTripoFixture={posts:[],polls:[],downloads:[],confirms:[],violations:[],wire:[],failMesh:true}
    f.imageGate=new Promise(resolve=>{f.releaseImages=resolve})
    f.meshGate=new Promise(resolve=>{f.releaseMesh=resolve})
    const key='offline-fixture-not-a-credential'
    const api='https://openapi.tripo3d.ai', cdn='https://cdn.tripo3d.ai'
    const reject=reason=>{f.violations.push(reason);throw Error(reason)}
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,callback)=>{
      f.wire.push(new URL(details.url).hostname);callback({cancel:true})
    })
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[project]})
    dialog.showMessageBox=async(_window,options)=>{
      if(options.title!=='Submit to Tripo API?') return {response:0}
      f.confirms.push({message:options.message,detail:options.detail,buttons:options.buttons,defaultId:options.defaultId})
      if(f.cancelNext){f.cancelNext=false;return {response:0}}
      return {response:1}
    }
    global.fetch=async(raw,opts={})=>{
      const url=new URL(raw), path=url.pathname, auth=new Headers(opts.headers).get('authorization'), method=opts.method||'GET'
      const json=data=>Response.json({code:0,data})
      if(f.localStatus && method==='GET' && !auth && ['http://127.0.0.1:8188/system_stats','http://127.0.0.1:8219/system_stats'].includes(url.href))
        return Response.json({system:{comfyui_version:'fixture'}})
      if(url.origin===api){
        if(auth!=='Bearer '+key)return reject('Fixture received unexpected API authentication')
        if(method==='POST' && ['/v3/generation/text-to-image','/v3/generation/image-to-model'].includes(path)){
          const id='00000000-0000-4000-8000-'+String(f.posts.length+1).padStart(12,'0')
          f.posts.push({path,body:JSON.parse(opts.body),id});return json({task_id:id})
        }
        if(method==='GET' && path.startsWith('/v3/tasks/')){
          const id=path.slice('/v3/tasks/'.length), index=f.posts.findIndex(p=>p.id===id)
          if(index<0)return reject('Unknown task poll')
          f.polls.push(id)
          if(f.posts[index].path.endsWith('/text-to-image')){
            await f.imageGate
            return json({task_id:id,status:'success',progress:100,output:{generated_image_url:cdn+'/test/candidate-'+index+'.png'}})
          }
          return json({task_id:id,status:'success',progress:100,output:{model_url:cdn+'/test/lantern.glb'}})
        }
      }
      if(url.origin===cdn && method==='GET' && !auth){
        f.downloads.push(path)
        const index=['/test/candidate-0.png','/test/candidate-1.png'].indexOf(path)
        if(index>=0)return new Response(Buffer.from(images[index],'base64'),{headers:{'Content-Type':'image/png'}})
        if(path==='/test/lantern.glb'){
          if(f.failMesh){f.failMesh=false;return new Response('fixture expired download',{status:403})}
          await f.meshGate;return new Response(Buffer.from(glb,'base64'),{headers:{'Content-Type':'model/gltf-binary'}})
        }
      }
      return reject('Unexpected fixture request: '+method+' '+url.origin+path)
    }
    // Set an inert token only after replacing fetch. No fallback to real transport or OS credentials.
    process.env.TRIPO_API_KEY=key
  },{project,images,glb:glb.toString('base64')})
}

const state = () => app.evaluate(()=>{
  const {posts,polls,downloads,confirms,violations,wire}=global.muraTripoFixture
  return {posts,polls,downloads,confirms,violations,wire}
})
async function waitForFixture(check, message) {
  const until=Date.now()+12000
  for(let last;Date.now()<until;){
    last=await state();assert.deepEqual(last.violations,[])
    if(check(last))return last
    await new Promise(r=>setTimeout(r,60))
  }
  throw Error(message)
}
async function assertSaved(path, expected) {
  const until=Date.now()+8000
  while(true){
    try { assert.deepEqual(await readFile(path),expected);return }
    catch(error){if(error.code!=='ENOENT' || Date.now()>=until)throw error}
    await new Promise(r=>setTimeout(r,50))
  }
}
const select = id => page.evaluate(id=>{
  const api=window.trial.api
  api.updateScene({appState:{selectedElementIds:id?{[id]:true}:{}}})
}, id)
const output = kind => page.evaluate(kind=>window.trial.api.getSceneElements().filter(e=>e.customData?.muraTripoOutput?.kind===kind),kind)
async function capture(name, ids) {
  await page.evaluate(async ids=>{
    const api=window.trial.api, items=api.getSceneElements().filter(e=>ids.includes(e.id))
    api.scrollToContent(items,{fitToViewport:true,viewportZoomFactor:.82,maxZoom:1})
    await document.fonts.ready
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  },ids)
  await page.mouse.move(0,0)
  const png=await app.evaluate(async({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows()[0], [width,height]=win.getContentSize()
    if(win.isVisible())throw Error('Expected the verification window to stay hidden.')
    const image=await win.capturePage({x:0,y:0,width,height},{stayHidden:true})
    if(image.isEmpty() || win.isVisible())throw Error('Could not capture the hidden board.')
    return image.toPNG().toString('base64')
  })
  await writeFile(join(captures,name),Buffer.from(png,'base64'))
}
async function verify() {
  const temp=await mkdtemp(join(tmpdir(),'mura-tripo-flow-')),project=join(temp,'Field kit'),profile=join(temp,'profile'),errors=[]
  await mkdir(project);await mkdir(captures,{recursive:true})
  const env={...process.env}
  for(const k of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','TRIPO_API_KEY'])delete env[k]
  app=await _electron.launch({executablePath:require('electron'),args:[root,'--verify-board','--user-data-dir='+profile],env})
  app.process().stderr.on('data',data=>{
    const line=String(data)
    if(line.includes('tripo') || line.includes('Tripo'))console.error('Electron main:',line.trim())
  })
  page=await app.firstWindow();page.setDefaultTimeout(16000);page.on('pageerror',e=>errors.push(String(e)))
  assert.equal(await app.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows()[0];win.setContentSize(1480,960)
    return BrowserWindow.getAllWindows().every(w=>!w.isVisible())
  }),true)
  await page.waitForFunction(()=>window.trial?.api)
  await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled',{enabled:true})
  const mesh=await prop(), rasters=await rasterFixtures(mesh.views)
  await installFixture(project,rasters.images,mesh.glb)
  await button('Save project as...').click();await page.getByRole('status').filter({hasText:/^Saved$/}).waitFor()
  assert.equal(await button('Tripo step').count(),0)
  await button('Settings').click();await page.getByRole('checkbox',{name:'Tripo',exact:true}).click()
  await page.locator('input[aria-label="Tripo"]:checked').waitFor();await button('Done').click()
  await page.locator('input[type=file][accept*="image/png"]').setInputFiles({name:'Palette study.png',mimeType:'image/png',buffer:Buffer.from(rasters.palette,'base64')})
  await page.waitForFunction(()=>window.trial.api.getSceneElements().some(e=>e.customData?.name==='Palette study.png'))
  const reference=await page.evaluate(()=>{
    const api=window.trial.api, ref=api.getSceneElements().find(e=>e.customData?.name==='Palette study.png')
    api.updateScene({elements:api.getSceneElements().map(e=>e.id===ref.id?{...e,x:e.x-900,version:e.version+1,versionNonce:e.versionNonce+1}:e),appState:{selectedElementIds:{}}})
    return ref.id
  })
  await button('Image generation').click()
  const provider=page.getByRole('combobox',{name:'Provider',exact:true})
  assert.deepEqual(await provider.locator('option').allTextContents(),['Codex','ComfyUI','Tripo (developer API)'])
  assert.equal(await provider.inputValue(),'tripo','Tripo-only profiles use the shared image node without enabling local providers')
  await require('./check-ai-connections.cjs')(app,page,captures)
  const count=page.getByRole('group',{name:'Output image count'})
  await count.getByRole('button',{name:'2',exact:true}).click()
  const prompt='Design a compact field lantern with a brass handle, frosted glass and a painted metal base.'
  await page.getByLabel('Additional prompt').fill(prompt)
  for(const value of ['codex','comfyui','tripo']) await provider.selectOption(value)
  assert.equal(await page.getByLabel('Additional prompt').inputValue(),prompt)
  assert.equal(await count.getByRole('button',{name:'2',exact:true}).getAttribute('aria-pressed'),'true')
  assert.deepEqual((await state()).posts,[],'Changing providers and settings must never submit work')
  await button('Generate 2 images').click()
  assert.equal(await provider.isDisabled(),true,'Provider switching is blocked during a paid run')
  await waitForFixture(s=>s.posts.length===1,'Image submission did not reach the isolated transport')
  await select(reference)
  await page.getByRole('button',{name:'Rename image'}).click()
  const field=page.getByRole('textbox',{name:'Image name'});await field.fill('Palette draft')
  const view=()=>page.evaluate(()=>{const s=window.trial.api.getAppState();return [s.scrollX,s.scrollY,s.zoom.value]})
  const before=await view()
  await app.evaluate(()=>global.muraTripoFixture.releaseImages())
  await page.waitForFunction(()=>window.trial.api.getSceneElements().filter(e=>e.customData?.muraTripoOutput?.kind==='image').length===2)
  assert.equal(await field.inputValue(),'Palette draft');assert.equal(await field.evaluate(el=>el===document.activeElement),true)
  assert.deepEqual(await page.evaluate(()=>Object.keys(window.trial.api.getAppState().selectedElementIds)),[reference]);assert.deepEqual(await view(),before)
  await field.press('Escape')
  const images=await output('image'), imageNode=images[0].customData.muraTripoOutput.generatorId
  assert.equal(new Set(images.map(e=>e.fileId)).size,2)
  for(const [i,item] of images.entries()){
    assert.equal(item.customData.muraTripoOutput.generatorId,imageNode)
    const bytes=Buffer.from(rasters.images[i],'base64')
    await assertSaved(join(project,'assets',hash(bytes)+'.png'),bytes)
  }
  await select(imageNode);await button('Generate 2 images').waitFor()
  assert.equal(await count.getByRole('button',{name:'2',exact:true}).getAttribute('aria-pressed'),'true')
  await capture('actual-01-image-count.png',[imageNode,...images.map(e=>e.id)])
  await select(images[0].id);await button('Tripo step').click()
  assert.equal(await page.getByLabel('Reference image board input 1').inputValue(),images[0].id)
  await page.locator('.tripo-panel select').filter({has:page.locator('option').filter({hasText:/^P2-20260801$/})}).selectOption('P2-20260801')
  await button('Run Image to mesh').click()
  const resume=button('Resume existing task / download')
  await resume.waitFor()
  assert.equal((await output('mesh')).length,0)
  await resume.click();await waitForFixture(s=>s.downloads.filter(p=>p.endsWith('.glb')).length===2,'Resume did not refresh the existing task')
  await select(images[1].id);await app.evaluate(()=>global.muraTripoFixture.releaseMesh())
  await page.waitForFunction(()=>window.trial.api.getSceneElements().some(e=>e.customData?.muraTripoOutput?.kind==='mesh' && e.customData.muraMesh))
  assert.deepEqual(await page.evaluate(()=>Object.keys(window.trial.api.getAppState().selectedElementIds)),[images[1].id])
  const [result]=await output('mesh'), marker=result.customData.muraTripoOutput, source=result.customData.muraMesh
  assert.equal(source.shading,'material');assert.equal(source.posterRevision,hash(mesh.glb))
  assert.equal(result.id,marker.outputId);assert.equal((await output('image')).length,2)
  assert.deepEqual(await readFile(join(project,'assets',hash(mesh.glb)+'.glb')),mesh.glb)
  const index=JSON.parse(await readFile(join(project,'mesh-sources.json'),'utf8'))
  assert.equal(index.sources[source.sourceId].location,'copy');assert.equal(index.sources[source.sourceId].policy,'copy')
  const proof=await state()
  assert.deepEqual(proof.posts.map(p=>p.path),['/v3/generation/text-to-image','/v3/generation/text-to-image','/v3/generation/image-to-model'])
  assert.deepEqual(proof.posts.slice(0,2).map(p=>p.body.prompt),[prompt,prompt])
  assert.equal(proof.posts[2].body.input,images[0].customData.muraTripoOutput.taskId)
  assert.equal(proof.posts[2].body.model,'P2-20260801')
  assert.deepEqual(proof.polls.filter(id=>id===proof.posts[2].id),[proof.posts[2].id,proof.posts[2].id])
  assert.deepEqual(proof.confirms.map(c=>c.message),['Send 2 API tasks to Tripo?','Send 1 API task to Tripo?'])
  assert(proof.confirms.every(c=>c.defaultId===0 && c.detail.includes('Studio retries are separate')))
  assert.deepEqual(proof.violations,[]);assert.deepEqual(proof.wire,[])
  await select(result.id);await button('Attach Studio editor link').click()
  await page.getByLabel('Model editor URL').fill('https://studio.tripo3d.ai/workspace/generate/fixture-lantern-3060cc2b-1ab2-4b00-8fbc-101901a5b7a0')
  await button('Save editor link').click();await button('Open in Tripo Studio').waitFor()
  await capture('actual-02-mesh-result.png',[...images.map(e=>e.id),marker.generatorId,result.id])
  await button('New API generation...').click();await page.getByRole('heading',{name:'Image to mesh',exact:true}).waitFor()
  assert.deepEqual(await page.evaluate(()=>Object.keys(window.trial.api.getAppState().selectedElementIds)),[marker.generatorId])
  const afterReview=await state()
  assert.deepEqual(afterReview.posts,proof.posts);assert.deepEqual(afterReview.confirms,proof.confirms)
  assert.deepEqual(errors,[]);assert.deepEqual(afterReview.wire,[])
  const converted=await page.evaluate(({imageNode,reference})=>{
    const api=window.trial.api, template=api.getSceneElements().find(e=>e.id===imageNode)
    const legacy={...template,id:crypto.randomUUID(),index:null,x:template.x+450,groupIds:[],boundElements:[],customData:{muraTripoNode:{
      version:1,prompt:'Preserved legacy prompt',config:{...template.customData.muraGenerator.tripo,operation:'image-to-image',model:'banana',count:1,settings:{output_format:'png'}},
      inputs:[{role:'image',elementId:reference}]}}}
    api.updateScene({elements:[...api.getSceneElements(),legacy],appState:{selectedElementIds:{[legacy.id]:true}},captureUpdate:'IMMEDIATELY'})
    return legacy.id
  },{imageNode,reference:images[0].id})
  await button('Use shared Image Generation node').click()
  await provider.waitFor();assert.equal(await provider.inputValue(),'tripo')
  const beforeSwitch=await page.evaluate(id=>{
    const elements=window.trial.api.getSceneElements()
    return {node:elements.find(e=>e.id===id),links:elements.filter(e=>e.type==='arrow' && e.endBinding?.elementId===id)}
  },converted)
  assert.equal(beforeSwitch.node.customData.muraTripoNode,undefined)
  assert.equal(beforeSwitch.links.length,1);assert.equal(beforeSwitch.links[0].startBinding.elementId,images[0].id)
  await page.evaluate(()=>document.querySelector('.excalidraw').focus())
  await page.keyboard.press('Control+z')
  await page.waitForFunction(id=>!!window.trial.api.getSceneElements().find(e=>e.id===id)?.customData?.muraTripoNode,converted)
  assert.equal(await page.evaluate(id=>window.trial.api.getSceneElements().filter(e=>e.type==='arrow' && e.endBinding?.elementId===id).length,converted),0)
  await page.keyboard.press('Control+Shift+z')
  await page.waitForFunction(id=>window.trial.api.getSceneElements().find(e=>e.id===id)?.customData?.muraGenerator?.provider==='tripo',converted)
  await select(converted);await provider.waitFor()
  for(const value of ['comfyui','codex','tripo']) await provider.selectOption(value)
  assert.equal(await page.getByLabel('Additional prompt').inputValue(),'Preserved legacy prompt')
  assert.equal(await page.getByRole('combobox',{name:'Model',exact:true}).inputValue(),'banana')
  assert.equal(await page.getByLabel('Tripo image mode').inputValue(),'image-to-image')
  const afterSwitch=await page.evaluate(id=>window.trial.api.getSceneElements().filter(e=>e.type==='arrow' && e.endBinding?.elementId===id),converted)
  const bindings=links=>links.map(({id,startBinding,endBinding})=>({id,startBinding,endBinding}))
  assert.deepEqual(bindings(afterSwitch),bindings(beforeSwitch.links),'Switching providers preserves native input wires')
  await app.evaluate(()=>{global.muraTripoFixture.cancelNext=true})
  await button('Generate 1 image').click()
  await page.getByRole('alert').filter({hasText:/Cancelled.*No files/}).waitFor()
  assert.deepEqual((await state()).posts,proof.posts,'Declining confirmation cannot submit an image edit')
  // Wire an original into an existing text-only node, then generate from the canvas.
  await select(imageNode)
  const mode=page.getByLabel('Tripo image mode'), model=page.getByRole('combobox',{name:'Model',exact:true})
  assert.equal(await mode.inputValue(),'text-to-image')
  await model.selectOption('banana2')
  await select(reference)
  await page.evaluate(ids=>{
    const api=window.trial.api
    api.scrollToContent(api.getSceneElements().filter(e=>ids.includes(e.id)),{fitToViewport:true,viewportZoomFactor:.65,maxZoom:1})
  },[reference,imageNode])
  const pill=page.locator(`[data-generator-id="${imageNode}"]`)
  await button('Drag generation connection').dragTo(pill)
  await select(imageNode)
  await page.locator(`[data-input-id="${reference}"]`).waitFor()
  assert.equal(await mode.inputValue(),'image-to-image')
  assert.equal(await mode.isDisabled(),true)
  assert.equal(await model.inputValue(),'banana2')
  await app.evaluate(()=>{global.muraTripoFixture.cancelNext=true})
  await pill.getByRole('button',{name:'Generate 2',exact:true}).click()
  const edit=await waitForFixture(s=>s.confirms.length===proof.confirms.length+2,'Connected image did not reach confirmation')
  assert.match(edit.confirms.at(-1).detail,/image-to-image \| banana2/)
  assert.match(edit.confirms.at(-1).detail,/1 board file.*to upload/)
  assert.deepEqual(edit.posts,proof.posts)
  await button('Disconnect Palette study.png').click()
  assert.equal(await mode.inputValue(),'text-to-image')
  assert.deepEqual((await state()).wire,[])
  await require('./check-tripo-mcp-fixture.cjs')({app,page,profile,reference,original:rasters.palette,glb:mesh.glb})
  assert.deepEqual(errors,[])
  const closed=page.waitForEvent('close')
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await closed;await app.close()
  app=await _electron.launch({executablePath:require('electron'),args:[root,'--verify-board','--user-data-dir='+profile],env})
  page=await app.firstWindow();page.setDefaultTimeout(16000)
  await page.waitForFunction(()=>window.trial?.api)
  await page.waitForFunction(id=>window.trial.api.getSceneElements().some(e=>e.id===id),converted)
  await select(converted)
  assert.equal(await page.getByRole('combobox',{name:'Provider',exact:true}).inputValue(),'tripo')
  assert.equal(await page.getByLabel('Additional prompt').inputValue(),'Preserved legacy prompt')
  assert.equal(await page.getByRole('combobox',{name:'Model',exact:true}).inputValue(),'banana')
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().every(w=>!w.isVisible())),true)
  const savedLinks=await page.evaluate(id=>window.trial.api.getSceneElements().filter(e=>e.type==='arrow' && e.endBinding?.elementId===id),converted)
  assert.equal(savedLinks.length,1);assert.equal(savedLinks[0].startBinding.elementId,images[0].id)
  console.log('PASS: shared provider selector; settings and wires preserved across provider switches and native restart; legacy conversion; cancelled billing confirmation sends nothing.')
  console.log('PASS: hidden offline UI; 2 image tasks under one explicit confirmation, intact focus/draft/selection and original pixels; selected candidate to P2 GLB; expired download resumed with zero extra POSTs. Temporary project:',temp)
  console.log('Actual hidden-window screenshots:',captures)
}
verify().catch(async e=>{
  console.error(e)
  if(page && !page.isClosed()){
    console.error('Last visible UI:',(await page.locator('body').innerText().catch(()=>'' )).slice(-2700))
    await page.evaluate(()=>document.querySelector('.notification-log-button')?.click())
    console.error('Notifications:',await page.locator('.notification-dialog').innerText({timeout:1500}).catch(()=>'none'))
    console.error('Offline transport:',await state().catch(()=>({})))
  }
  process.exitCode=1
}).finally(async()=>{if(app)await app.evaluate(({app})=>app.exit()).catch(()=>{})})

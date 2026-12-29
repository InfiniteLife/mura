const assert=require('node:assert/strict')
const {mkdtemp,mkdir,readdir,readFile,realpath,rename,stat}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const {join}=require('node:path')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {createHash}=require('node:crypto')
const {_electron}=require('playwright')
const run=promisify(execFile), root=join(__dirname,'..')
let app,page
const errors=[]
const btn=name=>page.getByRole('button',{name,exact:true})
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
async function launch(profile){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL
  app=await _electron.launch({executablePath:require('electron'),args:[root,'--verify-board','--user-data-dir='+profile],env})
  page=await app.firstWindow();page.setDefaultTimeout(16000);page.on('pageerror',e=>errors.push(String(e)))
  await page.waitForFunction(()=>window.trial?.api)
  await (await page.context().newCDPSession(page)).send('Emulation.setFocusEmulationEnabled',{enabled:true})
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isVisible())),false)
}
async function close(){
  const closed=page.waitForEvent('close');await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await closed;await app.close();app=null
}
const choose=path=>app.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]});dialog.showMessageBox=async()=>({response:1})},path)
async function changeMode(mode,response=1){
  await app.evaluate(({dialog},response)=>{dialog.showMessageBox=async()=>({response})},response)
  await btn('Mesh').click()
  const field=page.getByLabel('Project mesh storage');await field.selectOption(mode)
  await page.waitForFunction(mode=>{const field=document.querySelector('[aria-label="Project mesh storage"]');return field?.value===mode&&!field.disabled},mode)
  await btn('Close').click()
}
async function saveView(){
  const prior=(await cards())[0].fileId
  await btn('Use view as preview').click()
  await page.waitForFunction(prior=>window.trial.api.getSceneElements()[0]?.fileId!==prior,prior)
}
async function add(path,policy){
  await btn('Mesh').click();await choose(path);await btn('Choose mesh file').click()
  await page.getByLabel('Import storage').selectOption(policy)
  await btn('Add to board').click();await page.waitForFunction(()=>!document.querySelector('dialog.mesh-dialog[open]')||document.querySelector('.mesh-dialog [role=alert]'),undefined,{timeout:90000})
  const alert=page.locator('.mesh-dialog [role=alert]');if(await alert.count())throw new Error(await alert.innerText())
}
const cards=()=>page.evaluate(()=>window.trial.api.getSceneElements().filter(e=>e.customData?.muraMesh))
async function checkSourcePath(card,path){
  await app.evaluate(({clipboard})=>{clipboard.writeText=value=>{globalThis.meshLocation=value}})
  await page.evaluate(id=>window.trial.api.updateScene({appState:{selectedElementIds:{[id]:true}}}),card.id)
  await page.locator('.excalidraw').focus();await page.keyboard.press('Alt+c')
  await page.getByRole('status').filter({hasText:/^File path copied$/}).waitFor()
  assert.equal(await app.evaluate(()=>globalThis.meshLocation),path)
}
const view=()=>page.evaluate(()=>{const{scrollX,scrollY,zoom}=window.trial.api.getAppState();return [scrollX,scrollY,zoom.value]})
async function inspect(id){
  const p=await page.evaluate(id=>{const a=window.trial.api,s=a.getAppState(),e=a.getSceneElements().find(e=>e.id===id)
    return [s.offsetLeft+(s.scrollX+e.x+e.width/2)*s.zoom.value,s.offsetTop+(s.scrollY+e.y+e.height/2)*s.zoom.value]},id)
  await page.mouse.dblclick(...p);await page.locator('.mesh-count').waitFor()
  return Number((await page.locator('.mesh-count').innerText()).replace(/[^0-9]/g,''))
}
async function originalPixels(id){
  return page.evaluate(async id=>{const a=window.trial.api,e=a.getSceneElements().find(e=>e.id===id),url=a.getFiles()[e.fileId].dataURL
    const image=new Image();image.src=url;await image.decode();const c=document.createElement('canvas');c.width=c.height=64
    const ctx=c.getContext('2d');ctx.drawImage(image,0,0,64,64);const px=ctx.getImageData(0,0,64,64).data
    const surface=[]
    for(let i=4;i<px.length;i+=4)if(Math.abs(px[i]-px[0])+Math.abs(px[i+1]-px[1])+Math.abs(px[i+2]-px[2])>20)
      surface.push(Math.round(0.2126*px[i]+0.7152*px[i+1]+0.0722*px[i+2]))
    surface.sort((a,b)=>a-b)
    const percentile=p=>surface[Math.floor((surface.length-1)*p)]
    return {colored:surface.length,url,shadow:percentile(.1),midtone:percentile(.5),highlight:percentile(.9)}},id)
}
async function main(){
  const temp=await realpath(await mkdtemp(join(tmpdir(),'mura-verify-mesh-'))),profile=join(temp,'profile'),project=join(temp,'project')
  await mkdir(project);console.log('Temporary evidence:',temp)
  const blender=await (await import('../src/main/mesh/blender.ts')).findBlender(), fixture=mode=>run(blender,['--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1','--python',join(__dirname,'fixtures','mesh-viewer-blender.py'),'--',temp,mode],{windowsHide:true,timeout:60000})
  const blend=join(temp,'Work.blend'),glb=join(temp,'Reference.glb')
  await fixture('initial');const initialHash=hash(await readFile(blend))
  await launch(profile);await choose(project);await btn('Save project as...').click();await page.getByRole('status').filter({hasText:/^Saved$/}).waitFor()
  await add(blend,'follow')
  const [first]=await cards(),initial=await originalPixels(first.id);assert(initial.colored>80);assert.equal(hash(await readFile(blend)),initialHash)
  console.log('Material surface luminance (shadow, midtone, highlight):',initial.shadow,initial.midtone,initial.highlight)
  assert(initial.midtone>=95 && initial.midtone<=205,'Neutral material should be readable without washing out')
  assert(initial.highlight-initial.shadow>=22,'Different-facing surfaces should read distinctly')
  assert.equal((await readdir(join(project,'assets'))).some(n=>n.endsWith('.blend')),false)
  await checkSourcePath(first,blend)
  const before=await view(),triangles=await inspect(first.id);assert(triangles>10)
  const gpu=await page.locator('.mesh-surface canvas').evaluate(c=>{const g=c.getContext('webgl2'),x=g.getExtension('WEBGL_debug_renderer_info');return x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER)})
  console.log('PASS linked original, rendered poster, double-click inspection;',triangles,'triangles;',gpu)
  const surface=page.locator('.mesh-surface canvas'),rect=await surface.boundingBox()
  await saveView()
  const image1=(await originalPixels(first.id)).url
  await page.mouse.move(rect.x+rect.width*.4,rect.y+rect.height*.5);await page.mouse.down();await page.mouse.move(rect.x+rect.width*.65,rect.y+rect.height*.6,{steps:8});await page.mouse.up()
  await page.mouse.wheel(0,-100);await page.waitForTimeout(100)
  await saveView()
  assert.notEqual(hash((await originalPixels(first.id)).url),hash(image1));assert.deepEqual(await view(),before)
  await btn('Clay').click();await saveView();await page.keyboard.press('Escape')
  await page.locator('.mesh-inspector').waitFor({state:'hidden'});assert.equal(await page.locator('.mesh-surface canvas').count(),0)
  const saved=(await cards())[0];assert(saved.customData.muraMesh.camera);assert.equal(saved.customData.muraMesh.shading,'clay');const poster=await originalPixels(first.id);assert.notEqual(poster.url,initial.url)
  await page.keyboard.press('ControlOrMeta+z');await page.waitForFunction(()=>window.trial.api.getSceneElements()[0]?.customData?.muraMesh?.shading==='material')
  await page.keyboard.press('ControlOrMeta+Shift+z');await page.waitForFunction(()=>window.trial.api.getSceneElements()[0]?.customData?.muraMesh?.shading==='clay')
  console.log('PASS real orbit/zoom input, clay, saved angle, Escape and stable board camera')
  await fixture('edit');await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await page.waitForFunction(id=>window.trial.api.getSceneElements().some(e=>e.id===id.id&&e.customData?.muraMesh?.posterRevision!==id.revision),{id:first.id,revision:first.customData.muraMesh.posterRevision},{timeout:90000})
  assert.notEqual((await originalPixels(first.id)).url,poster.url);assert.deepEqual((await cards())[0].customData.muraMesh.camera,saved.customData.muraMesh.camera)
  assert((await inspect(first.id))>triangles);await btn('Done').click();console.log('PASS normal Blender save changed both poster pixels and live geometry without exporting')
  await page.evaluate(id=>window.trial.api.updateScene({appState:{selectedElementIds:{[id]:true}}}),first.id)
  await btn('Details').click();await page.getByLabel('Asset storage').selectOption('link')
  await page.waitForFunction(()=>document.querySelector('[aria-label="Asset storage"]')?.value==='link'&&!document.querySelector('[aria-label="Asset storage"]').disabled)
  await btn('Details').click()
  await changeMode('copy')
  const sourceIndex=async()=>JSON.parse(await readFile(join(project,'mesh-sources.json'),'utf8'))
  assert.equal((await sourceIndex()).sources[first.customData.muraMesh.sourceId].location,'link')
  await add(glb,'follow');assert.equal((await cards()).length,2);const original=await readFile(glb)
  await changeMode('link')
  assert.equal((await sourceIndex()).sources[(await cards())[1].customData.muraMesh.sourceId].location,'copy')
  console.log('PASS Copy project keeps a pinned WIP linked; returning to Link leaves existing copies in place')
  assert.deepEqual(await readFile(join(project,'assets',hash(original)+'.glb')),original);await rename(glb,glb+'.moved')
  await checkSourcePath((await cards())[1],join(project,'assets',hash(original)+'.glb'))
  await close();await launch(profile);const restored=await cards();assert.equal(restored.length,2)
  assert.equal(await page.locator('.mesh-surface canvas').count(),0);assert.equal(await inspect(restored[1].id),triangles);await btn('Done').click()
  await rename(blend,blend+'.moved');await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.waitForTimeout(850)
  assert.equal((await cards()).length,2);assert((await originalPixels(first.id)).colored>80)
  assert.equal((await JSON.parse(await readFile(join(project,'boards',(await readdir(join(project,'boards')))[0]),'utf8'))).version,4)
  console.log('PASS moved originals, version 4 reopen, independent copied card and last-good linked poster')
  await rename(blend+'.moved',blend);await changeMode('copy',2)
  const entry=(await sourceIndex()).sources[first.customData.muraMesh.sourceId]
  assert.equal(entry.location,'copy');assert.equal(entry.policy,'follow');assert.deepEqual(await readFile(join(project,'assets',entry.hash+'.blend')),await readFile(blend))
  console.log('PASS explicitly including a pinned WIP collects the byte-identical Blender original')
  const portable=join(temp,'portable');await mkdir(portable);await choose(portable)
  await btn('Project menu').click();await btn('Copy board as project...').click()
  await page.getByRole('status').filter({hasText:/^Saved$/}).waitFor()
  const portableIndex=JSON.parse(await readFile(join(portable,'mesh-sources.json'),'utf8'))
  assert.equal(Object.keys(portableIndex.sources).length,2)
  for(const s of Object.values(portableIndex.sources))assert.equal(hash(await readFile(join(portable,'assets',s.hash+'.'+s.kind))),s.hash)
  assert.equal((await cards()).length,2);assert.equal(await page.locator('.mesh-surface canvas').count(),0)
  console.log('PASS portable board copy keeps both original models and starts with posters only')
  await fixture('unpacked')
  await assert.rejects(add(join(temp,'Unpacked.blend'),'follow'),/Blender preview failed: Unpacked or linked Blender resources: Wood\.png\. Pack resources/)
  console.log('PASS a scene with an unpacked picture is refused with the reason')
  assert.deepEqual(errors,[]);await close()
}
main().catch(async e=>{console.error(e);if(page&&!page.isClosed())console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-2500),errors);process.exitCode=1})
  .finally(async()=>{if(app)await app.evaluate(({app})=>app.exit()).catch(()=>{})})

const assert = require('node:assert/strict')
const { mkdir, mkdtemp } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { _electron } = require('playwright')
const { hiddenFrameArgs, enableHiddenFrames } = require('./fixtures/hidden-frames.cjs')

let app, page
const output = join(__dirname, '../output/playwright/note-layout')
const scene = () => page.evaluate(() => window.trial.api.getSceneElements())
const parts = es => {
  const part = name => es.find(e => e.customData?.muraNotePart === name)
  const body = es.find(e => e.customData?.muraNote === 'margin-callout'), heading = part('heading')
  return { body, heading, title: es.find(e => e.containerId === heading.id), text: es.find(e => e.containerId === body.id),
    bracket: part('bracket'), leader: part('leader'), ring: part('anchor') }
}
const screen = (x, y) => page.evaluate(([x, y]) => {
  const s = window.trial.api.getAppState()
  return [s.offsetLeft + (x + s.scrollX) * s.zoom.value, s.offsetTop + (y + s.scrollY) * s.zoom.value]
}, [x,y])
function closeTo(a, b, description) { assert.ok(Math.abs(a-b) < 1, description + ': ' + a + ' vs ' + b) }
function check(es, bodyText) {
  const { bracket, leader, ring, body, heading, text, title } = parts(es)
  const points = e => e.points.map(([x,y]) => [x+e.x, y+e.y])
  const [top, spine,, bottom] = points(bracket), [atRing, atSpine] = points(leader)
  closeTo(atRing[0], ring.x + ring.width, 'Leader starts on the ring')
  closeTo(atRing[1], ring.y + ring.height/2, 'Leader is centered on the ring')
  closeTo(atSpine[0], spine[0], 'Leader reaches the bracket spine')
  closeTo(atSpine[1], (top[1]+bottom[1])/2, 'Leader bisects bracket')
  assert.ok(top[0]-spine[0] < body.width * .06 && top[0] > spine[0], 'Bracket has short, right-facing tips')
  assert.equal(text?.originalText, bodyText)
  assert.equal(title?.originalText, 'Margin note')
  assert.ok(title.y + title.height <= text.y && text.x >= body.x && title.x >= heading.x)
  assert.ok(text.y + text.height <= bottom[1] + 1, 'Bracket spans the body text')
  for (const e of [bracket, leader]) {
    const xs = e.points.map(p => p[0]), ys = e.points.map(p => p[1])
    closeTo(e.width, Math.max(...xs)-Math.min(...xs), 'Line width agrees with drawn points')
    closeTo(e.height, Math.max(...ys)-Math.min(...ys), 'Line height agrees with drawn points')
  }
}
async function editBody(value) {
  const { body, text } = parts(await scene())
  const [x,y] = await screen((text?.x ?? body.x)+12, (text?.y ?? body.y)+10)
  await page.mouse.dblclick(x,y)
  const editor = page.locator('textarea.excalidraw-wysiwyg')
  await editor.fill(value); await page.keyboard.press('Escape'); await editor.waitFor({state:'hidden'})
}
async function resize() {
  const { body, heading, bracket } = parts(await scene())
  await page.mouse.click(...await screen(body.x-60,heading.y-22))
  await page.mouse.click(...await screen(heading.x+20, heading.y+16))
  const [x,y] = await screen(body.x+body.width, bracket.y+bracket.points[3][1])
  const canvas = page.locator('canvas.interactive')
  for (const d of [4,6,2,8,0]) {
    await page.mouse.move(x+d,y+d)
    if ((await canvas.evaluate(c => c.style.cursor)).includes('resize')) {
      await page.mouse.down(); await page.mouse.move(x+d+100,y+d+45,{steps:9}); await page.mouse.up()
      assert.ok(parts(await scene()).body.width > body.width+30, 'Native group resize changed note width')
      return
    }
  }
  throw Error('Could not find the note resize handle')
}
async function run() {
  const dir=await mkdtemp(join(tmpdir(),'mura-callout-')), root=join(dir,'project')
  await mkdir(root); await mkdir(output,{recursive:true})
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL
  app=await _electron.launch({executablePath:require('electron'),args:[join(__dirname,'..'),'--verify-board','--user-data-dir='+join(dir,'profile'),...hiddenFrameArgs],env})
  page=await app.firstWindow();await enableHiddenFrames(page);page.setDefaultTimeout(6000)
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isVisible())),false)
  await page.waitForFunction(()=>window.trial?.api)
  const button=name=>page.getByRole('button',{name,exact:true})
  await app.evaluate(({dialog},root)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[root]})},root)
  await button('Save project as...').click();await page.getByRole('status').filter({hasText:/^Saved$/}).waitFor()
  await page.evaluate(()=>window.trial.api.updateScene({appState:{zoom:{value:2.35}}}))
  await page.waitForFunction(()=>window.trial.api.getAppState().zoom.value===2.35)
  await button('Add note').click()
  check(await scene(),'Double-click to write your note.')
  const { text,ring,bracket:initialBracket,body:initialBody }=parts(await scene())
  await page.mouse.click(...await screen(ring.x+5,initialBracket.y-9))
  const [x,y]=await screen(ring.x-8,initialBracket.y-8), [right,bottom]=await screen(initialBody.x+initialBody.width+6,initialBracket.y+initialBracket.height+8)
  await page.screenshot({path:join(output,'fresh-placement.png'),clip:{x,y,width:right-x,height:bottom-y}})
  await page.mouse.dblclick(...await screen(text.x+12,text.y+10))
  const editor=page.locator('textarea.excalidraw-wysiwyg')
  await editor.press('ControlOrMeta+a');await editor.press('Backspace')
  await editor.press('Enter');await editor.press('Enter')
  assert.equal((await editor.inputValue()).trim(),'')
  await editor.press('Escape');await editor.waitFor({state:'hidden'})
  assert.equal(parts(await scene()).text?.originalText?.trim() ?? '','')
  await button('New board').click();await page.getByLabel('Name',{exact:true}).fill('Other board')
  await button('Apply').click();await page.getByRole('tab',{name:'Other board',selected:true}).waitFor()
  const visitMain=async()=>{
    await page.getByRole('tab',{name:'Main board',exact:true}).click()
    await page.waitForFunction(()=>window.trial.api.getSceneElements().some(e=>e.customData?.muraNote))
  }
  await visitMain()
  assert.equal(parts(await scene()).text?.originalText?.trim() ?? '','','Reopening must not refill a cleared note')
  const long='Cavern lighting\nKeep the entrance warm.\nLet the far wall fall into blue.\nKeep this last line visible.'
  await editBody(long)
  check(await scene(),long)
  const restoredBody=parts(await scene()).text
  assert.equal(restoredBody.textAlign,'left');assert.equal(restoredBody.strokeColor,text.strokeColor)
  assert.equal(restoredBody.fontSize,text.fontSize);assert.equal(restoredBody.fontFamily,text.fontFamily)
  assert.equal((await scene()).filter(e=>e.type==='text').length,2,'Retyping must not leave standalone text behind')
  console.log('PASS zoomed placement; clearing the body, pressing Enter twice and retyping in the same note')
  await page.evaluate(()=>window.trial.api.updateScene({appState:{zoom:{value:1}}}))
  await page.waitForFunction(()=>window.trial.api.getAppState().zoom.value===1)
  await page.evaluate(()=>window.trial.api.scrollToContent(undefined,{animate:false}))
  await resize()
  check(await scene(),long)
  await page.locator('.excalidraw').focus();await page.keyboard.press('ControlOrMeta+z')
  check(await scene(),long)
  await page.keyboard.press('ControlOrMeta+Shift+z');check(await scene(),long)
  console.log('PASS native resize, undo and redo keep long body text, bracket and pointer together')
  // A pre-fix callout which has already been resized has stretched *points*,
  // not just stale dimensions. Loading it should not opt the user into repair.
  await page.evaluate(()=>{
    const api=window.trial.api
    api.updateScene({elements:api.getSceneElements().map(e=>{
      const part=e.customData?.muraNotePart
      if(part!=='bracket' && part!=='leader')return e
      return {...e,width:100,points:part==='bracket'?[[0,0],[-100,0],[-100,e.height],[0,e.height]]:[[0,0],[100,0]],
        version:e.version+1,versionNonce:e.versionNonce+1}
    }),captureUpdate:'IMMEDIATELY'})
  })
  await page.getByRole('tab',{name:'Other board',exact:true}).click()
  await page.waitForFunction(()=>!window.trial.api.getSceneElements().length)
  await visitMain()
  const damaged=await scene(), old=parts(damaged)
  assert.equal(old.bracket.points[1][0],-100)
  await page.mouse.click(...await screen(old.title.x+12,old.title.y+10))
  await button('Details').click();await button('Realign callout').click()
  const repaired=await scene()
  check(repaired,long)
  assert.deepEqual(repaired.map(e=>e.id),damaged.map(e=>e.id))
  assert.deepEqual(repaired.filter(e=>e.type==='text'||e.type==='rectangle'),damaged.filter(e=>e.type==='text'||e.type==='rectangle'))
  await page.keyboard.press('ControlOrMeta+z');assert.equal(parts(await scene()).bracket.points[1][0],-100)
  await page.keyboard.press('ControlOrMeta+Shift+z');check(await scene(),long)
  await page.getByRole('tab',{name:'Other board',exact:true}).click()
  await page.waitForFunction(()=>!window.trial.api.getSceneElements().length)
  await visitMain()
  check(await scene(),long)
  console.log('PASS explicit repair of a distorted saved callout preserves fields, IDs, undo and reopened geometry')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(app)await app.evaluate(({app})=>app.exit()).catch(()=>{})})

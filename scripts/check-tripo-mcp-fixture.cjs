const assert = require('node:assert/strict')
const {copyFile, mkdir, readFile, writeFile} = require('node:fs/promises')
const {join} = require('node:path')

module.exports = async function checkStudio({app,page,profile,reference,original,glb}) {
  const home=join(profile,'tripo-studio-codex'), calls=join(home,'fixture-calls.jsonl')
  await mkdir(home,{recursive:true})
  await copyFile(join(__dirname,'../tests/fixtures/tripo-studio-codex.cjs'),join(home,'app-server'))
  await writeFile(join(profile,'generation-settings.json'),JSON.stringify({codexPath:process.execPath,comfyUrl:'http://localhost:8188'}))
  await app.evaluate(({dialog,net},{encoded,original})=>{
    delete process.env.TRIPO_API_KEY
    const proof=global.muraMcpFixture={confirms:[],transfers:[]}
    dialog.showMessageBox=async(_w,o)=>{
      if(o.title!=='Use Tripo Studio credits?')throw Error('Unexpected Studio confirmation')
      proof.confirms.push({detail:o.detail,defaultId:o.defaultId})
      return {response:proof.confirms.length===1 ? 0 : 1}
    }
    net.fetch=async(raw,options)=>{
      const target=new URL(raw)
      if(target.origin!=='https://cdn.tripo3d.ai' || options.credentials!=='omit' || options.redirect!=='manual')throw Error('Unsafe fixture transfer')
      if(options.method==='PUT' && target.pathname==='/input'){
        proof.transfers.push(Buffer.from(await options.body.arrayBuffer()).toString('base64'))
        return new Response()
      }
      if(options.method==='GET' && target.pathname==='/result.glb')return new Response(Buffer.from(encoded,'base64'))
      if(options.method==='GET' && target.pathname==='/view.png')return new Response(Buffer.from(original,'base64'))
      throw Error('Unexpected fixture transfer')
    }
  },{encoded:glb.toString('base64'),original})
  const button=name=>page.getByRole('button',{name,exact:true})
  await button('Settings').click();await button('Check Studio connection').click()
  await page.getByText('Connected. Both modeling tools are available.').waitFor();await button('Done').click()
  await page.evaluate(id=>window.trial.api.updateScene({appState:{selectedElementIds:{[id]:true}}}),reference)
  await button('Tripo step').click()
  await page.locator('.tripo-panel select').filter({has:page.locator('option[value="studio-image-to-model"]')}).selectOption('studio-image-to-model')
  assert.equal(await page.getByLabel('Reference image board input 1').inputValue(),reference)
  await page.getByLabel('Model',{exact:true}).selectOption('Nexus-v2.0-20260801')
  await page.getByLabel('Symmetry',{exact:true}).selectOption('true')
  await page.getByLabel('Generate textures',{exact:true}).selectOption('true')
  await page.getByLabel('Texture quality',{exact:true}).selectOption('detailed')
  const generate=button('Generate mesh with Studio…')
  await generate.click();await page.getByText(/Cancelled. No files or requests were sent/).first().waitFor()
  await assert.rejects(readFile(calls),{code:'ENOENT'})
  await generate.click();await button('Look up original Studio task').click()
  await page.waitForFunction(()=>window.trial.api.getSceneElements().some(e=>e.customData?.muraTripoOutput?.taskType==='studio_image_to_model' && e.customData.muraMesh))
  const history=(await readFile(calls,'utf8')).trim().split('\n').map(v=>JSON.parse(v))
  assert.deepEqual(history.map(c=>c.tool),['tripo_create_image_upload_grant','tripo_image_to_model','tripo_get_model_task_by_idempotency_key','tripo_get_model_task','tripo_get_model_asset'])
  assert.equal(history[1].args.image_key,'test/ref.png')
  assert.equal(history[1].args.symmetry,true);assert.equal(history[1].args.texture_quality,'detailed')
  assert.equal(history[2].args.idempotency_key,history[1].args.idempotency_key)
  const proof=await app.evaluate(()=>global.muraMcpFixture)
  assert.deepEqual(proof.transfers,[original])
  assert.equal(proof.confirms.length,2)
  assert(proof.confirms.every(c=>c.defaultId===0 && c.detail.includes('Studio credit balance') && c.detail.includes('1 board file')))
  await page.locator('.tripo-panel select').filter({has:page.locator('option[value="studio-generate-multiview-images"]')}).selectOption('studio-generate-multiview-images')
  await button('Run Generate turnaround images…').click()
  await page.waitForFunction(()=>window.trial.api.getSceneElements().filter(e=>e.type==='image' && e.customData?.muraTripoOutput?.taskType==='studio_generate_multiview_images').length===2)
  await page.locator('.tripo-panel .studio-library summary').click()
  await button('Look up in Studio').click()
  const summary=await page.getByLabel('Studio results').innerText()
  assert.match(summary,/613e3083/);assert(!summary.includes('sig=')&&!summary.includes('model_url'))
  console.log('PASS: Studio geometry settings reach the request, turnaround returns two ordinary board images, and asset lookup exposes IDs without signed links.')
  console.log('PASS: hidden MCP Studio connection check, cancelled submission with zero transfers, original image upload, lost response recovered without another submission, and local mesh card.')
}

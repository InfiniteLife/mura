import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TripoRuns } from '../src/main/tripo/runs'
import { tripoArtifacts } from '../src/main/tripo/artifacts'
import { TripoRejectedError } from '../src/main/tripo/clientHttp'
import * as projectStore from '../src/main/projectStore'

const origin = { root: 'test-project', projectId: 'project', boardId: 'first' }
const setup = { generatorId: 'gen', config: { operation: 'text-to-image', count: 3, settings: {} }, prompt: 'A lamp', inputs: [] }
const submission = { path: '/generation/text-to-image', body: { prompt: 'A lamp' } }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2h/QAAAABJRU5ErkJggg==','base64')
const taskId = 'dab672e9-9bb1-4a87-809e-c7783ca802f5'
const link = 'https://cdn.tripo3d.ai/image.png?temporary=secret'
let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'mura-tripo-')) })
afterEach(async () => { await rm(dir, { force: true, recursive: true }) })
function client() {
  return { submit: vi.fn(async () => taskId), task: vi.fn(async () => ({ status:'success', output:{generated_image_url:link}, credits:3 })), download:vi.fn(async () => png) }
}
describe('Tripo run recovery and ownership', () => {
  it('keeps credential affinity native and never resumes another key\'s task',async()=>{
    const api=client(),runs=new TripoRuns(dir,()=>{})
    api.download.mockRejectedValueOnce(new Error('Offline'))
    const run=await runs.start(origin,setup,submission,api,'fingerprint-a'); await runs.settle()
    expect(JSON.stringify(await runs.list(origin))).not.toContain('fingerprint-a')
    expect(await runs.canReuseTask(origin,run.id,'fingerprint-b')).toBe(false)
    await expect(runs.resume(origin,run.id,api,'fingerprint-b')).rejects.toThrow(/original API key/i)
    expect(api.task).toHaveBeenCalledTimes(1)
    await runs.resume(origin,run.id,api,'fingerprint-a'); await runs.settle()
    expect(api.submit).toHaveBeenCalledTimes(1)
  })
  it('waits out a Windows sharing violation on the local journal without repeating the paid task',async()=>{
    const api=client(),runs=new TripoRuns(dir,()=>{}), original=projectStore.atomicWrite
    let held=0
    const writes=vi.spyOn(projectStore,'atomicWrite').mockImplementation(async (path,data)=>{
      if (path.endsWith('run.json') && typeof data==='string' && data.includes('"status":"submitting"') && ++held===1) {
        const reader=await open(path,'r'); setTimeout(()=>void reader.close(),60)
      }
      await original(path,data)
    })
    try {
      const run=await runs.start(origin,{...setup,config:{...setup.config,count:1}},submission,api)
      await runs.settle()
      expect((await runs.get(origin,run.id)).status).toBe('done')
      expect(api.submit).toHaveBeenCalledTimes(1); expect(held).toBeGreaterThan(0)
    } finally { writes.mockRestore() }
  })
  it('shutting down while start is recording its intent cannot submit after shutdown',async()=>{
    const api=client(), runs=new TripoRuns(dir,()=>{})
    const starting=runs.start(origin,setup,submission,api)
    await runs.shutdown(); await starting; await runs.settle()
    expect(api.submit).not.toHaveBeenCalled()
    await expect(runs.start(origin,setup,submission,api)).rejects.toThrow(/clos/i)
  })
  it('does not confuse a definite API rejection with a lost submission',async()=>{
    const api=client(), runs=new TripoRuns(dir,()=>{})
    api.submit.mockRejectedValueOnce(new TripoRejectedError('Insufficient credits'))
    const run=await runs.start(origin,setup,submission,api); await runs.settle()
    expect(await runs.get(origin,run.id)).toMatchObject({status:'failed',attempts:[{status:'failed'}]})
    expect(api.submit).toHaveBeenCalledTimes(1); expect(api.task).not.toHaveBeenCalled()
  })
  it('opens a journal left between paid submissions without replaying work or losing completed results',async()=>{
    const api=client(), runs=new TripoRuns(dir,()=>{}), config={...setup.config,count:1}
    const run=await runs.start(origin,{...setup,config},submission,api); await runs.settle()
    const path=runs.manifestPath(run.id), saved=JSON.parse(await readFile(path,'utf8'))
    saved.run.config.count=3; saved.run.status='running'; await writeFile(path,JSON.stringify(saved))
    // Process was killed after creating another run directory but before recording any intent.
    await mkdir(join(dir,'tripo-runs',randomUUID()))
    const reopened=new TripoRuns(dir,()=>{}), [retrieved]=await reopened.list(origin)
    expect(retrieved.status).toBe('done'); expect(retrieved.message).toMatch(/not submitted/i)
    expect(retrieved.outputs).toHaveLength(1); expect(api.submit).toHaveBeenCalledTimes(1)
  })
  it('retains completed candidates after a later submit is ambiguous; never replays it', async () => {
    const api = client(), runs = new TripoRuns(dir, () => {})
    api.submit.mockResolvedValueOnce(taskId).mockRejectedValueOnce(new Error('Connection lost'))
    const run = await runs.start(origin, setup, submission, api)
    await runs.settle()
    const [saved] = await runs.list(origin)
    expect(api.submit).toHaveBeenCalledTimes(2)
    expect(saved.status).toBe('interrupted')
    expect(saved.attempts.map(a => a.status)).toEqual(['done','unconfirmed'])
    expect(saved.outputs).toHaveLength(1)
    expect(await readFile(runs.manifestPath(run.id), 'utf8')).not.toContain('temporary=secret')
    await expect(runs.resume(origin, run.id, api)).rejects.toThrow(/confirmed task/i)
    expect(await runs.list({ ...origin, boardId:'other' })).toEqual([])
    await expect(runs.get({ ...origin, root:'copy' },run.id)).rejects.toThrow()
  })
  it('resumes a confirmed task after a download error without charging or sending the other candidates', async () => {
    const api = client(), runs = new TripoRuns(dir, () => {})
    api.download.mockRejectedValueOnce(new Error('Download interrupted'))
    const run = await runs.start(origin, setup, submission, api)
    await runs.settle()
    const reopened = new TripoRuns(dir, () => {})
    await reopened.resume(origin, run.id, api)
    await reopened.settle()
    expect(api.submit).toHaveBeenCalledTimes(1)
    const saved = await reopened.get(origin, run.id)
    expect(saved.outputs).toHaveLength(1)
    expect(saved.attempts[0].credits).toBe(3)
    expect(saved.message).toMatch(/not submitted/i)
    expect(await reopened.read(origin, run.id, saved.outputs[0].id)).toEqual(png)
    await expect(reopened.read(origin, run.id, '../file')).rejects.toThrow()
  })
})
it('uses named view outputs, not arbitrary links, and preserves segmentation provenance', () => {
  const views = tripoArtifacts('image-to-multiview', {generate_multiview_image:{right_view_url:link,front_view_url:link,other_url:link}})
  expect(views.map(o=>o.role)).toEqual(['front','right'])
  const [model] = tripoArtifacts('smartsegment-model', {seg_model_url:'https://cdn.tripo3d.ai/a.glb',seg_task_id:taskId})
  expect(model).toMatchObject({kind:'mesh',taskType:'mesh_segmentation',taskId})
  expect(tripoArtifacts('rig-check',{riggable:false,rig_type:'biped',debug_url:link})[0].report).toContain('Not riggable')
})

import { EventEmitter } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, expect, test, vi } from 'vitest'
import { registerMeshIpc } from '../src/main/mesh/ipc'
import type { ProjectSession } from '../src/main/projectStore'

const { openDialog, openExternal }=vi.hoisted(()=>({openDialog:vi.fn(),openExternal:vi.fn()}))
vi.mock('electron', () => ({ app: { getAppPath: () => '.' }, dialog: {showOpenDialog:openDialog}, shell:{openExternal} }))
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root,{recursive:true,force:true}) })
function glb(scene: number) {
  const json=Buffer.from(JSON.stringify({asset:{version:'2.0'},scene}).padEnd(96,' '))
  const bytes=Buffer.alloc(20+json.length)
  bytes.write('glTF'); bytes.writeUInt32LE(2,4); bytes.writeUInt32LE(bytes.length,8)
  bytes.writeUInt32LE(json.length,12); bytes.write('JSON',16); json.copy(bytes,20)
  return bytes
}
async function fixture() {
  const root=await realpath(await mkdtemp(join(tmpdir(),'mura-mesh-ipc-')));roots.push(root)
  await mkdir(join(root,'assets'))
  const originals=join(root,'Blender WIPs');await mkdir(originals)
  const path=join(originals,'wip.glb');await writeFile(path,glb(0))
  const handlers=new Map<string,(...args:any[])=>unknown>()
  const active=(token:string)=>{
    if(token!=='current')throw new Error('Inactive board')
    return {root,project:{id:'test-project'}} as ProjectSession
  }
  const mesh=registerMeshIpc(new EventEmitter() as BrowserWindow,join(root,'profile'),active,(name,handler)=>handlers.set(name,handler))
  const invoke=async (name:string,...args:unknown[]):Promise<any>=>handlers.get('mesh-'+name)!(...args)
  const candidate=await invoke('drop','current',path)
  return {invoke,candidate,path,root,mesh,handlers}
}
test('Locate starts at the linked file, its former folder when moved, or the project if neither exists',async()=>{
  const {invoke,candidate,path,root}=await fixture()
  const {revision}=await invoke('prepare-import','current',candidate.id)
  const source=await invoke('finish-import','current',candidate.id,'link',revision)
  openDialog.mockResolvedValue({canceled:true,filePaths:[]})
  async function locate(expected:string) {
    await invoke('locate','current',source.id)
    expect(openDialog).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({defaultPath:expected}))
  }
  await locate(path)
  const moved=join(root,'moved.glb')
  await rename(path,moved);await locate(dirname(path))
  await rm(dirname(path),{recursive:true});await locate(root)
  openDialog.mockResolvedValueOnce({canceled:false,filePaths:[moved]})
  await invoke('locate','current',source.id)
  await locate(moved)
})
test('preparing or abandoning an import never registers a source; changed inputs must be prepared again',async()=>{
  const {invoke,candidate,path}=await fixture()
  await expect(invoke('prepare-import','obsolete',candidate.id)).rejects.toThrow(/Inactive/)
  await expect(invoke('prepare-import','current',randomUUID())).rejects.toThrow(/Choose the mesh/)
  const staged=await invoke('prepare-import','current',candidate.id)
  expect((await invoke('index','current')).sources).toEqual({})
  await writeFile(path,Buffer.concat([glb(1),Buffer.alloc(8)]))
  await expect(invoke('finish-import','current',candidate.id,'follow',staged.revision)).rejects.toThrow(/changed/i)
  expect((await invoke('index','current')).sources).toEqual({})
})
test('a save during rendering cannot acknowledge a stale linked revision',async()=>{
  const {invoke,candidate,path}=await fixture()
  const {revision}=await invoke('prepare-import','current',candidate.id)
  const source=await invoke('finish-import','current',candidate.id,'follow',revision)
  await writeFile(path,glb(1))
  const preview=await invoke('inspect','current',source.id,randomUUID())
  expect(preview.revision).not.toBe(revision)
  await writeFile(path,Buffer.concat([glb(2),Buffer.alloc(4)]))
  await expect(invoke('ack','current',source.id,preview.revision)).rejects.toThrow(/changed/i)
  expect((await invoke('index','current')).sources[source.id].hash).toBe(revision)
})

test('native generated GLB delivery validates bytes, adopts one pinned project copy and reuses it on redelivery',async()=>{
  const {mesh,invoke,handlers,path,root}=await fixture()
  expect(mesh).toHaveProperty('adoptGenerated')
  expect([...handlers.keys()]).not.toContain('mesh-adopt-generated')
  const bytes=await readFile(path), hash=createHash('sha256').update(bytes).digest('hex')
  await expect(mesh.adoptGenerated('obsolete',path,hash)).rejects.toThrow(/inactive/i)
  await expect(mesh.adoptGenerated('current',path,'0'.repeat(64))).rejects.toThrow(/hash|changed|match/i)
  expect((await invoke('index','current')).sources).toEqual({})
  const [a,b]=await Promise.all([mesh.adoptGenerated('current',path,hash),mesh.adoptGenerated('current',path,hash)])
  expect(a.source).toMatchObject({kind:'glb',policy:'copy',location:'copy',hash})
  expect(b.source.id).toBe(a.source.id)
  expect(Object.keys((await invoke('index','current')).sources)).toEqual([a.source.id])
  expect(a.revision).toBe(hash)
  expect(Buffer.from(a.glb)).toEqual(bytes)
  const projectCopy=join(root,'assets',hash+'.glb')
  expect(await readFile(projectCopy)).toEqual(bytes)
  await writeFile(projectCopy,glb(1))
  await expect(mesh.adoptGenerated('current',path,hash)).rejects.toThrow(/damaged|integrity/i)
})

test('native generated delivery refuses invalid GLB bytes and never interprets a Blender scene',async()=>{
  const {mesh,invoke,path}=await fixture()
  expect(mesh).toHaveProperty('adoptGenerated')
  const bytes=Buffer.from('not a model'), hash=createHash('sha256').update(bytes).digest('hex')
  await writeFile(path,bytes)
  await expect(mesh.adoptGenerated('current',path,hash)).rejects.toThrow(/glb/i)
  await rename(path,path+'.blend')
  await expect(mesh.adoptGenerated('current',path+'.blend',hash)).rejects.toThrow(/glb/i)
  expect((await invoke('index','current')).sources).toEqual({})
})

test('the edited-version picker grants only a GLB and can only make a separate project copy',async()=>{
  const {invoke,handlers,path,candidate}=await fixture()
  expect(handlers.has('mesh-pick-edited-glb')).toBe(true)
  const staged=await invoke('prepare-import','current',candidate.id)
  const original=await invoke('finish-import','current',candidate.id,'copy',staged.revision)
  openDialog.mockResolvedValueOnce({canceled:true,filePaths:[]})
  expect(await invoke('pick-edited-glb','current')).toBeNull()
  openDialog.mockResolvedValueOnce({canceled:false,filePaths:[path+'.blend']})
  await expect(invoke('pick-edited-glb','current')).rejects.toThrow(/\.glb/i)
  await writeFile(path,glb(1))
  openDialog.mockResolvedValueOnce({canceled:false,filePaths:[path]})
  const edited=await invoke('pick-edited-glb','current')
  expect(openDialog).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({filters:[expect.objectContaining({extensions:['glb']})]}))
  const changed=await invoke('prepare-import','current',edited.id)
  await expect(invoke('finish-import','current',edited.id,'link',changed.revision)).rejects.toThrow(/copy/i)
  const version=await invoke('finish-import','current',edited.id,'copy',changed.revision)
  expect(version).toMatchObject({kind:'glb',location:'copy'})
  expect(version.id).not.toBe(original.id)
  const originalBytes=await invoke('inspect','current',original.id,randomUUID())
  expect(originalBytes.glb).toEqual(glb(0))
})

test('only an attached model workspace address on the official host can reach the system browser',async()=>{
  const {invoke,handlers,candidate}=await fixture()
  expect(handlers.has('mesh-open-tripo-studio')).toBe(true)
  const {revision}=await invoke('prepare-import','current',candidate.id)
  const source=await invoke('finish-import','current',candidate.id,'copy',revision)
  const origin='https://studio.tripo3d.ai', id='123e4567-e89b-42d3-a456-426614174000'
  const asset=origin+'/workspace/generate/signal-lantern-'+id
  openExternal.mockClear()
  for(const invalid of [id,origin,origin+'/workspace/generate',origin+'/3d-model/'+id,origin+'/workspace/overview?project='+id,
    origin+'/share/'+id,origin+'/workspace/generate/example.glb','https://cdn.tripo3d.ai/'+id+'.glb',asset+'?signature=secret',asset+'#token',
    asset.replace('https:','http:'),asset.replace('studio.', 'attacker@studio.'),asset.replace('.ai/', '.ai.evil.test/'),
    asset.replace('.ai/', '.ai:444/'),asset.replace('/workspace','/download/../workspace'),'file:///tmp/model.glb']) {
    await expect(invoke('open-tripo-studio','current',source.id,invalid)).rejects.toThrow(/editor/i)
  }
  await expect(invoke('open-tripo-studio','obsolete',source.id,asset)).rejects.toThrow(/inactive/i)
  await expect(invoke('open-tripo-studio','current',randomUUID(),asset)).rejects.toThrow(/unknown mesh/i)
  expect(openExternal).not.toHaveBeenCalled()
  await invoke('open-tripo-studio','current',source.id,asset)
  expect(openExternal).toHaveBeenLastCalledWith(asset)
  const plain=origin+'/workspace/generate/'+id
  await invoke('open-tripo-studio','current',source.id,plain)
  expect(openExternal).toHaveBeenLastCalledWith(plain)
})

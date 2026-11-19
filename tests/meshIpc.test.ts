import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, expect, test, vi } from 'vitest'
import { registerMeshIpc } from '../src/main/mesh/ipc'
import type { ProjectSession } from '../src/main/projectStore'

const { openDialog }=vi.hoisted(()=>({openDialog:vi.fn()}))
vi.mock('electron', () => ({ app: { getAppPath: () => '.' }, dialog: {showOpenDialog:openDialog} }))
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
  const root=await mkdtemp(join(tmpdir(),'mura-mesh-ipc-'));roots.push(root)
  await mkdir(join(root,'assets'))
  const originals=join(root,'Blender WIPs');await mkdir(originals)
  const path=join(originals,'wip.glb');await writeFile(path,glb(0))
  const handlers=new Map<string,(...args:any[])=>unknown>()
  const active=(token:string)=>{
    if(token!=='current')throw new Error('Inactive board')
    return {root,project:{id:'test-project'}} as ProjectSession
  }
  registerMeshIpc(new EventEmitter() as BrowserWindow,join(root,'profile'),active,(name,handler)=>handlers.set(name,handler))
  const invoke=async (name:string,...args:unknown[]):Promise<any>=>handlers.get('mesh-'+name)!(...args)
  const candidate=await invoke('drop','current',path)
  return {invoke,candidate,path,root}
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

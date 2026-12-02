import { mkdtemp, writeFile, rm, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import * as blender from '../src/main/mesh/blender'
import { validateGLB, MeshPreparer } from '../src/main/mesh/prepare'
function glb(extra = {}) {
  const json = JSON.stringify({ asset: { version: '2.0' }, ...extra })
  const body = Buffer.from(json.padEnd(Math.max(128, Math.ceil(json.length/4)*4), ' '))
  const bin = Buffer.alloc(20 + body.length)
  bin.write('glTF'); bin.writeUInt32LE(2,4); bin.writeUInt32LE(bin.length,8)
  bin.writeUInt32LE(body.length,12); bin.write('JSON',16); body.copy(bin,20); return bin
}
test('accepts self-contained glTF 2 and refuses external resources before rendering', () => {
  expect(() => validateGLB(glb())).not.toThrow()
  expect(() => validateGLB(glb({ images: [{ uri: 'textures/face.png' }] }))).toThrow(/external/i)
  expect(() => validateGLB(glb({ extensionsRequired: ['SOME_unknown'] }))).toThrow(/extension/i)
  expect(() => validateGLB(glb().subarray(0, 40))).toThrow(/GLB/i)
})
test('admits Studio meshopt views but bounds their decoded size', () => {
  const packed = (count:number, byteLength=count*12) => glb({extensionsRequired:['EXT_meshopt_compression'],
    bufferViews:[{byteLength, extensions:{EXT_meshopt_compression:{count,byteStride:12}}}]})
  expect(()=>validateGLB(packed(3))).not.toThrow()
  expect(()=>validateGLB(packed(3,12))).toThrow(/GLB/)
  expect(()=>validateGLB(packed(100000000))).toThrow(/large/)
})
test('metadata checks distinguish changed, unchanged and missing linked sources across restarts', async () => {
  const root = await mkdtemp(join(tmpdir(),'mura-prepare-'))
  try {
    const path = join(root,'wip.glb'), profile = join(root,'profile')
    await writeFile(path, glb())
    const prepared = await new MeshPreparer(profile).read(path)
    const next = new MeshPreparer(profile)
    expect(await next.changed(path, prepared.revision)).toBe(false)
    await utimes(path,new Date(0),new Date(0))
    expect(await next.stillPrepared(path, prepared.revision)).toBe(true)
    await writeFile(path, glb({ scene: 0 }))
    expect(await next.changed(path, prepared.revision)).toBe(true)
    expect(await next.stillPrepared(path, prepared.revision)).toBe(false)
    await rm(path); await expect(next.changed(path, prepared.revision)).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('a shared preparation converts once; canceled inspector work releases the queue', async () => {
  const root=await mkdtemp(join(tmpdir(),'mura-convert-')), path=join(root,'source.blend'), profile=join(root,'profile')
  let notify!:()=>void
  const started=new Promise<void>(resolve=>{notify=resolve})
  const convert=vi.spyOn(blender,'convertBlend')
    .mockImplementationOnce(async (_script,_src,_dest,signal)=>{
      notify(); await new Promise<void>((_,reject)=>signal!.addEventListener('abort',()=>reject(signal!.reason),{once:true}))
    })
    .mockImplementation(async (_script,_src,dest)=>{await writeFile(dest,glb())})
  try {
    await writeFile(path,'saved Blender scene')
    const prep=new MeshPreparer(profile), controller=new AbortController()
    const abandoned=prep.read(path,controller.signal)
    await started
    const first=prep.read(path), same=prep.read(path)
    expect(same).toBe(first);expect(convert).toHaveBeenCalledTimes(1)
    controller.abort();await expect(abandoned).rejects.toThrow()
    const result=await first;expect(convert).toHaveBeenCalledTimes(2)
    await utimes(path,new Date(0),new Date(0))
    expect(await new MeshPreparer(profile).read(path)).toEqual(result)
    expect(convert).toHaveBeenCalledTimes(2)
  } finally { convert.mockRestore(); await rm(root,{recursive:true,force:true}) }
})

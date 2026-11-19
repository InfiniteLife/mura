import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { validateGLB, MeshPreparer } from '../src/main/mesh/prepare'
function glb(extra = {}) {
  const body = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...extra }).padEnd(128, ' '))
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
test('metadata checks distinguish changed, unchanged and missing linked sources across restarts', async () => {
  const root = await mkdtemp(join(tmpdir(),'mura-prepare-'))
  try {
    const path = join(root,'wip.glb'), profile = join(root,'profile')
    await writeFile(path, glb())
    const prepared = await new MeshPreparer(profile).read(path)
    const next = new MeshPreparer(profile)
    expect(await next.changed(path, prepared.revision)).toBe(false)
    await writeFile(path, glb({ scene: 0 }))
    expect(await next.changed(path, prepared.revision)).toBe(true)
    await rm(path); await expect(next.changed(path, prepared.revision)).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})

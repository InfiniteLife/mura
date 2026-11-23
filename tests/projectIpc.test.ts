import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { registerProjectIpc } from '../src/main/projectIpc'
import { createProject, openProject } from '../src/main/projectStore'
import type { BoardSnapshot, ProjectDocument } from '../src/shared/project'
import { SceneCache } from '../src/board/sceneCache'
import { createHash, randomUUID } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), message: vi.fn(), choose: vi.fn() }))
vi.mock('../src/main/generation/ipc', () => ({ registerGenerationIpc: () => ({ shutdown: async () => {} }) }))
vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, handler: (...args: any[]) => any) => ipc.handlers.set(name, handler) },
  dialog: { showMessageBox: ipc.message, showOpenDialog: ipc.choose },
}))
let profile: string
beforeEach(async () => {
  ipc.handlers.clear(); ipc.choose.mockReset(); ipc.message.mockReset(); ipc.message.mockResolvedValue({ response: 0 })
  profile = await mkdtemp(join(tmpdir(), 'mura-close-'))
})
afterEach(async () => { await rm(profile, { recursive: true, force: true }) })
async function fixture() {
  const window = Object.assign(new EventEmitter(), { webContents: Object.assign(new EventEmitter(), { send: vi.fn() }), close: vi.fn() })
  const request = () => { const event = { preventDefault: vi.fn() }; window.emit('close', event); return event }
  window.close.mockImplementation(request)
  const serve = await registerProjectIpc(window as unknown as BrowserWindow, profile, () => {})
  const invoke = (name: string, ...args: unknown[]) => ipc.handlers.get(`mura:${name}`)?.({}, ...args)
  return { window, request, invoke, serve }
}

function png(value: number) {
  const chunk = (name: string, data: Buffer) => {
    const bytes = Buffer.concat([Buffer.from(name), data]), result = Buffer.alloc(bytes.length + 8)
    result.writeUInt32BE(data.length); bytes.copy(result, 4); result.writeUInt32BE(crc32(bytes), result.length - 4); return result
  }
  const header = Buffer.from('00000001000000010802000000', 'hex')
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, value, 10, 30]))), chunk('IEND', Buffer.alloc(0))])
}
function originals(count = 16): BoardSnapshot {
  const elements = Array.from({length: count}, (_, i) => ({ id: 'image-' + i, type: 'image', fileId: 'original-' + i,
    width: 1, height: 1, x: i, y: 0, angle: 0, customData: { sourceWidth: 1, sourceHeight: 1 } }))
  return { elements, files: Object.fromEntries(elements.map((e, i) =>
    [e.fileId, {id: e.fileId, mimeType: 'image/png', created: i, dataURL: 'data:image/png;base64,' + png(i).toString('base64')} ])), appState: {} }
}
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const choose = (root: string) => ipc.choose.mockResolvedValueOnce({ canceled: false, filePaths: [root] })
async function heavyBoard() {
  const root = join(profile, 'Project'), input = originals(), writer = await createProject(root, join(profile,'views'), input)
  const secondId = await writer.edit({type:'create-board', folderId:null, name:'Second'})
  const app = await fixture(); choose(root)
  const doc: ProjectDocument = await app.invoke('open-project')
  expect(doc.snapshot.files['original-0'].dataURL).toMatch(/^mura-asset:\/\//)
  return { ...app, root, input, doc, secondId }
}

test('large tab returns use stable compact originals, but still validate current disk contents before activating', async () => {
  const { doc, invoke, root, secondId } = await heavyBoard()
  const empty = await invoke('switch-board', doc.token, secondId)
  const back = await invoke('switch-board', empty.token, doc.boardId, doc.assetVersions)
  expect(back.snapshot.files).toEqual(doc.snapshot.files)
  expect(JSON.stringify(back)).not.toContain('base64,')
  const path = join(root, 'assets', sha(png(4)) + '.png'), second = await invoke('switch-board', back.token, secondId)
  await writeFile(path, png(33))
  await expect(invoke('switch-board', second.token, doc.boardId)).rejects.toThrow(/integrity/i)
  await rm(path)
  await expect(invoke('switch-board', second.token, doc.boardId)).rejects.toThrow()
  await expect(invoke('save-project', second.token, second.snapshot)).resolves.toBeUndefined()
})

test('only the active project can serve signed originals, never paths, untrusted origins, damaged bytes or linked asset directories', async () => {
  const { doc, root, serve, invoke } = await heavyBoard(), url = doc.snapshot.files['original-0'].dataURL
  const request = (url: string, origin = 'null', method = 'GET') => new Request(url, { method, headers: { origin } })
  for (const [app, origin] of [['file:///mura/index.html', 'null'], ['http://localhost:5173', 'http://localhost:5173']]) {
    const response = await serve(request(url, origin), app)
    expect(response.status).toBe(200)
    expect([origin, '*']).toContain(response.headers.get('Access-Control-Allow-Origin'))
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png(0))
  }
  expect((await serve(request(url, 'https://elsewhere.test'), 'https://elsewhere.test')).ok).toBe(false)
  expect((await serve(Object.assign(request(url), { initiatorOrigin: 'https://elsewhere.test' }), 'file:///mura/index.html')).ok).toBe(false)
  const outside = sha(png(255))
  await writeFile(join(root, 'assets', outside + '.png'), png(255))
  for (const invalid of [url.replace(sha(png(0)), outside), url + '?path=project.json', url.replace(sha(png(0)), '..%2Fproject.json')]) {
    expect((await serve(request(invalid), 'file:///mura/index.html')).ok).toBe(false)
  }
  expect((await serve(request(url, 'https://elsewhere.test'), 'http://localhost:5173')).ok).toBe(false)
  expect((await serve(request(url, 'null', 'POST'), 'file:///mura/index.html')).ok).toBe(false)
  const assetDir = join(root, 'assets'), moved = join(root, 'moved')
  await rename(assetDir, moved); await symlink(moved, assetDir, 'junction')
  expect((await serve(request(url), 'file:///mura/index.html')).ok).toBe(false)
  await rm(assetDir); await rename(moved, assetDir)
  await writeFile(join(assetDir, sha(png(0)) + '.png'), png(99))
  const damaged = await serve(request(url), 'file:///mura/index.html')
  expect(damaged.ok).toBe(false); expect(damaged.headers.get('cache-control')).toBe('no-store')
  await writeFile(join(assetDir, sha(png(0)) + '.png'), png(0))
  const copy = join(profile,'Other'); choose(copy); await invoke('create-project', originals(1))
  expect((await serve(request(url), 'file:///mura/index.html')).ok).toBe(false)
})

test('editing and copying a large board preserves native originals, fresh imports and new file IDs without sending base64 back', async () => {
  const { doc, root, invoke, input, serve } = await heavyBoard()
  const id = 'new-id', imported = 'imported', copy = join(profile, 'Copy')
  const importedFile = { ...input.files['original-0'], id: imported, dataURL: 'data:image/png;base64,' + png(200).toString('base64') }
  const elements = [...doc.snapshot.elements, ...[id, imported].map(key => ({ ...doc.snapshot.elements[0], id:key, fileId:key }))]
  const files = { [id]: { ...doc.snapshot.files['original-0'], id }, [imported]: importedFile }
  await invoke('save-project', doc.token, { ...doc.snapshot, elements, files })
  const renamed = await invoke('edit-project', doc.token, {type:'rename-board', id:doc.boardId, name:'Art'})
  expect(JSON.stringify(renamed)).not.toContain('base64,')
  const disk = (await openProject(root,profile)).document().snapshot
  expect(disk.files[id]).toEqual({ ...input.files['original-0'], id }); expect(disk.files[imported]).toEqual(importedFile)
  choose(copy); const copied = await invoke('create-project', renamed.snapshot)
  expect(JSON.stringify(copied)).not.toContain('base64,')
  expect((await openProject(copy,profile)).document().snapshot.files).toEqual(disk.files)
  expect((await serve(new Request(doc.snapshot.files['original-0'].dataURL), 'file:///mura/index.html')).ok).toBe(false)
  await expect(invoke('save-project', copied.token, renamed.snapshot)).rejects.toThrow(/original|image/i)
  expect(await readFile(join(copy,'assets',sha(png(200))+'.png'))).toEqual(png(200))
})

test('recovery validates large previous originals before replacing the board and restores compact files', async () => {
  const { doc, root, invoke, secondId } = await heavyBoard()
  await invoke('save-project', doc.token, { ...doc.snapshot, elements: doc.snapshot.elements.map(e => ({...e, x:200})), files: {} })
  const second = await invoke('switch-board', doc.token, secondId), path = join(root, 'boards', doc.boardId + '.json')
  await writeFile(path, '{damaged')
  const asset = join(root, 'assets', sha(png(0)) + '.png')
  await writeFile(asset, png(99)); ipc.message.mockResolvedValue({response:1})
  await expect(invoke('switch-board', second.token, doc.boardId)).rejects.toThrow(/integrity/i)
  expect(await readFile(path, 'utf8')).toBe('{damaged')
  await writeFile(asset, png(0))
  const restored = await invoke('switch-board', second.token, doc.boardId)
  expect(restored.snapshot.elements[0].x).toBe(0)
  expect(restored.snapshot.files).toEqual(doc.snapshot.files)
})

test('a single 16 MiB original uses disk-backed transport while a small shared original stays inline', async () => {
  const root = join(profile,'One-large'), input = originals(1), tiny = png(0)
  // An unknown, ancillary PNG chunk. Keep the pixel valid while increasing the actual compressed file size.
  const padding = Buffer.alloc(16 * 1024 * 1024 - tiny.length)
  padding.writeUInt32BE(padding.length - 12); padding.write('muRa', 4)
  padding.writeUInt32BE(crc32(padding.subarray(4, -4)), padding.length - 4)
  const bytes = Buffer.concat([tiny.subarray(0, -12), padding, tiny.subarray(-12)])
  const small = originals(1)
  input.files['original-0'].dataURL = 'data:image/png;base64,' + bytes.toString('base64')
  const writer = await createProject(root, profile, input)
  const secondId = await writer.edit({type:'create-board', folderId:null, name:'Small'})
  await (await openProject(root, profile, secondId)).save(small)
  const { invoke } = await fixture(); choose(root)
  const doc = await invoke('open-project')
  expect(doc.snapshot.files['original-0'].dataURL).toMatch(/^mura-asset:\/\//)
  const second = await invoke('switch-board', doc.token, secondId, doc.assetVersions)
  expect(second.snapshot.files).toEqual(small.files)
})

test.each([['inline','hash'], ['inline','created'], ['disk','hash'], ['disk','created']])('shared originals keep their exact resident %s representation across repeated heavy/small switches until %s changes', async (first, change) => {
  const { doc, invoke, secondId, root } = await heavyBoard(), small = originals(1), id = 'original-0'
  await (await openProject(root,profile,secondId)).save(small)
  const cache = new SceneCache(), initial = first === 'disk' ? doc : await invoke('switch-board', doc.token, secondId)
  let active = cache.prepare(initial, { files:{}, elements:[], appState:{} }).document
  const original = active.snapshot.files[id], version = active.assetVersions![id]
  expect(original.dataURL.startsWith('mura-asset://')).toBe(first === 'disk')
  for (let i = 0; i < 4; i++) {
    const target = active.boardId === doc.boardId ? secondId : doc.boardId
    const next = await invoke('switch-board', active.token, target, cache.knownAssets(active.snapshot.files))
    expect(next.assetVersions[id]).toBe(version)
    if (first === 'inline') expect(next.snapshot.files[id]).toBeUndefined()
    const adopted = cache.prepare(next, active.snapshot)
    expect(adopted.reuseEditor).toBe(true)
    expect(adopted.document.snapshot.files[id]).toEqual(original)
    active = adopted.document
  }
  const target = active.boardId === doc.boardId ? secondId : doc.boardId, writer = await openProject(root,profile,target)
  const replacement = writer.document().snapshot
  replacement.files[id] = {...replacement.files[id], ...(change === 'hash' ? {dataURL:'data:image/png;base64,' + png(155).toString('base64')} : {created:100})}
  await writer.save(replacement)
  const changed = await invoke('switch-board', active.token, target, cache.knownAssets(active.snapshot.files))
  expect(changed.assetVersions[id]).not.toBe(version); expect(changed.snapshot.files[id].created).toBe(replacement.files[id].created)
  expect(cache.prepare(changed,active.snapshot).reuseEditor).toBe(false)
})

test('switching into an externally replaced project ignores exact versions advertised by the old scope', async () => {
  const { doc, invoke, secondId, root } = await heavyBoard(), small = originals(1)
  await (await openProject(root,profile,secondId)).save(small)
  const current = await invoke('switch-board', doc.token, secondId), path = join(root,'project.json')
  const manifest = JSON.parse(await readFile(path,'utf8'))
  await writeFile(path, JSON.stringify({...manifest, id:randomUUID()}))
  const next = await invoke('switch-board', current.token, secondId, current.assetVersions)
  expect(next.project.id).not.toBe(current.project.id); expect(next.snapshot.files).toEqual(small.files)
})

test('decoded source pixels, including archived stack versions, qualify on save and cold open without double-counting placements', async () => {
  const { invoke } = await fixture(), root = join(profile,'Pixel-cost'), data = originals(4)
  data.elements = data.elements.map(e => ({ ...e, customData:{sourceWidth:2048, sourceHeight:1024} }))
  const [cover,...others] = data.elements, archived = { ...others[0], version:1, versionNonce:1, updated:1, scale:[1,1], groupIds:[],
    opacity:100, locked:false, isDeleted:false, seed:1, status:'saved', fillStyle:'solid', strokeStyle:'solid', strokeColor:'transparent',
    backgroundColor:'transparent', roughness:1, strokeWidth:1 }
  data.elements = [{...cover,customData:{sourceWidth:2048,sourceHeight:1024,muraStack:{versions:[archived]}}},...others.slice(1)]
  choose(root); const created = await invoke('create-project',data)
  expect(Object.values(created.snapshot.files).every((f:any) => f.dataURL.startsWith('mura-asset://'))).toBe(true)
  choose(root); const opened = await invoke('open-project')
  expect(opened.snapshot.files).toEqual(created.snapshot.files)
  const one = originals(1), base = {...one.elements[0], customData:{sourceWidth:2048,sourceHeight:1024}}
  one.elements = Array.from({length:12},(_,i)=>({...base,id:'repeat-'+i}))
  choose(join(profile,'Repeated')); expect((await invoke('create-project',one)).snapshot.files).toEqual(one.files)
})

test.each(['missing','damaged'])('a scene-only save with a %s deferred original preserves both the board and its good pre-import recovery', async failure => {
  const { invoke } = await fixture(), root = join(profile,'Recovery'), initial = originals(15), added = originals()
  choose(root); const doc = await invoke('create-project',initial)
  await invoke('save-project',doc.token,{ ...added, files:{'original-15':added.files['original-15']} })
  const previous = join(root,'.mura-local',doc.boardId+'.previous.json'), path = join(root,'boards',doc.boardId+'.json')
  const good = await readFile(previous,'utf8'), before = await readFile(path,'utf8')
  expect(Object.keys(JSON.parse(good).assets)).toHaveLength(15); expect(Object.keys(JSON.parse(before).assets)).toHaveLength(16)
  const original = join(root,'assets',sha(png(15))+'.png')
  if (failure === 'missing') await rm(original); else await writeFile(original,png(99))
  await expect(invoke('save-project',doc.token,{...added,files:{},elements:added.elements.map(e=>({...e,x:42}))})).rejects.toThrow()
  expect(await readFile(previous,'utf8')).toBe(good); expect(await readFile(path,'utf8')).toBe(before)
})

test.each(['missing','damaged'])('Save As with a %s source leaves its empty destination retryable and does not touch unrelated files', async failure => {
  const { doc, invoke, root } = await heavyBoard(), copy = join(profile,'Copy'), path = join(root,'assets',sha(png(15))+'.png')
  if (failure === 'missing') await rm(path); else await writeFile(path,png(33))
  choose(copy); await expect(invoke('create-project',doc.snapshot)).rejects.toThrow()
  expect(await readdir(copy)).toEqual([])
  const untouched = join(copy,'user-work.txt'); await writeFile(untouched,'mine')
  await writeFile(path,png(15)); choose(copy); await expect(invoke('create-project',doc.snapshot)).rejects.toThrow(/empty/i)
  expect(await readFile(untouched,'utf8')).toBe('mine')
  await rm(untouched); choose(copy); const retried = await invoke('create-project',doc.snapshot)
  expect(retried.project.name).toBe('Copy'); expect(await readFile(join(copy,'assets',sha(png(15))+'.png'))).toEqual(png(15))
})

test('unavailable renderer can keep open or explicitly close without an acknowledgement deadlock', async () => {
  const { window, request } = await fixture()
  expect(request().preventDefault).toHaveBeenCalled()
  await vi.waitFor(() => expect(ipc.message).toHaveBeenCalledTimes(1))
  expect(window.close).not.toHaveBeenCalled()
  ipc.message.mockResolvedValue({ response: 1 }); request()
  await vi.waitFor(() => expect(window.close).toHaveBeenCalledTimes(1))
  expect(window.close.mock.results[0].value.preventDefault).not.toHaveBeenCalled()
})

test('a renderer crash releases a pending close into native confirmation', async () => {
  const { window, request, invoke } = await fixture()
  await invoke('close-handler-ready', true)
  request(); expect(window.webContents.send).toHaveBeenCalledTimes(1)
  expect(ipc.message).not.toHaveBeenCalled()
  window.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  await vi.waitFor(() => expect(ipc.message).toHaveBeenCalledTimes(1))
  ipc.message.mockResolvedValue({ response: 1 }); request()
  await vi.waitFor(() => expect(window.close).toHaveBeenCalledTimes(1))
})

test('unsubscribing the editor close handler uses native confirmation on subsequent close', async () => {
  const { request, invoke } = await fixture()
  await invoke('close-handler-ready', true); await invoke('close-handler-ready', false)
  request(); await vi.waitFor(() => expect(ipc.message).toHaveBeenCalledTimes(1))
})

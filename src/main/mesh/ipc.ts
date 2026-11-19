import { app, dialog, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { meshHash, meshId, meshPolicy, type MeshSource, type MeshStatus } from '../../shared/mesh'
import { MeshSources, fileDigest, regular } from './sources'
import { MeshPreparer } from './prepare'
import { changeStorage, collecting, setPolicy } from './storagePolicy'
import type { ProjectSession } from '../projectStore'

type Register = (name: string, fn: (...args: any[]) => unknown) => void
export function registerMeshIpc(win: BrowserWindow, profile: string, active: (token: string) => ProjectSession, handle: Register) {
  const store = (token: string) => { const s = active(token); return new MeshSources(s.root, s.project.id, profile) }
  let worker: MeshPreparer | undefined, candidate: { token: string; id: string; path: string } | undefined
  const prep = () => worker ??= new MeshPreparer(profile, join(app.getAppPath(),'scripts','mesh-preview.py'))
  const latest = new Map<string, string>()
  let tail: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>) => { const task = tail.then(fn); tail = task.catch(() => {}); return task }
  const choose = async () => {
    const result = await dialog.showOpenDialog(win, { title: 'Choose a trusted Blender scene or self-contained GLB', properties: ['openFile'],
      filters: [{ name: 'Mesh files', extensions: ['blend','glb'] }] })
    return result.canceled ? null : result.filePaths[0] ?? null
  }
  const offer = async (token: string, path: string | null) => {
    active(token); if (!path) return null
    if (!/\.(blend|glb)$/i.test(path)) throw new Error('Choose a .blend or self-contained .glb file')
    await regular(path); candidate = { token, id: randomUUID(), path }; return { id: candidate.id, name: basename(path) }
  }
  const verifyCopy = async (s: MeshSource, path: string) => {
    if (s.kind === 'blend' && (await prep().read(path)).revision !== s.hash) throw new Error('Refresh the changed Blender file before copying: ' + s.name)
  }
  handle('mesh-pick', async token => { active(token); return offer(token, await choose()) })
  handle('mesh-drop', (token, path) => offer(token, path))
  handle('mesh-index', token => store(token).index())
  handle('mesh-import', (token, id, policy) => serial(async () => {
    const db = store(token), current = candidate; candidate = undefined
    if (!current || current.token !== token || current.id !== id || !meshPolicy(policy)) throw new Error('Choose the mesh file again')
    const result = await prep().read(current.path); active(token)
    const source = await db.add(current.path, policy, result.revision, result.portable)
    latest.set(token + source.id, result.revision)
    return { ...result, source }
  }))
  handle('mesh-inspect', async (token, id) => {
    const db = store(token), source = await db.entry(id), result = await prep().read(await db.path(id))
    active(token)
    if (source.location === 'copy' && source.hash !== result.revision) throw new Error('Project mesh failed its integrity check: ' + source.name)
    latest.set(token + id, result.revision); return { ...result, source }
  })
  handle('mesh-ack', (token, id, revision) => serial(async () => {
    const db = store(token), before = await db.index()
    if (!meshId(id) || !meshHash(revision) || !before.sources[id] || (latest.get(token + id) !== revision && before.sources[id].hash !== revision)) throw new Error('The mesh revision changed. Refresh again.')
    if (before.sources[id].hash !== revision) { const next = structuredClone(before); next.sources[id].hash = revision; await db.commit(before, next) }
    latest.delete(token + id)
  }))
  handle('mesh-check', async (token, cards): Promise<MeshStatus[]> => {
    const db = store(token), index = await db.index()
    if (!Array.isArray(cards) || cards.length > 10000) throw new Error('Invalid mesh check')
    const results: MeshStatus[] = []
    for (const c of cards) {
      const s = c && meshId(c.id) && meshHash(c.revision) && index.sources[c.id]
      if (!s) throw new Error('Unknown mesh source')
      try { results.push(s.location === 'copy' ? s.hash === c.revision ? 'current' : 'changed' : await prep().changed(await db.external(s.id), c.revision) ? 'changed' : 'current') }
      catch { results.push('missing') }
    }
    return results
  })
  handle('mesh-policy', (token, id, policy) => serial(async () => {
    if (!meshPolicy(policy)) throw new Error('Invalid mesh policy')
    await setPolicy(store(token), id, policy, choose, verifyCopy)
  }))
  handle('mesh-locate', (token, id) => serial(async () => {
    const db = store(token), src = await db.entry(id)
    if (src.location !== 'link') throw new Error('Only linked meshes need locating')
    const path = await choose(); if (!path) return
    if (!path.toLowerCase().endsWith('.' + src.kind)) throw new Error('Choose the same type of mesh source')
    if (await fileDigest(path) !== src.hash) {
      const choice = await dialog.showMessageBox(win, { message: 'Link this changed revision of ' + src.name + '?', buttons: ['Cancel','Use this file'], defaultId: 0, cancelId: 0 })
      if (choice.response !== 1) return
    }
    active(token); await db.grant(id, path)
  }))
  handle('mesh-mode', (token, mode) => serial(async () => {
    if (mode !== 'copy' && mode !== 'link') throw new Error('Invalid mesh storage setting')
    const db = store(token), before = await db.index()
    if (before.mode === mode) return
    let pins = false
    if (mode === 'copy') {
      const linked = collecting(before, mode, false), pinned = Object.values(before.sources).filter(s => s.location === 'link' && s.policy === 'link')
      if (linked.length || pinned.length) {
        const size = async (list: MeshSource[]) => {
          let bytes = 0, unavailable = 0
          for (const s of list) { try { bytes += (await regular(await db.external(s.id))).size } catch { unavailable++ } }
          return Math.ceil(bytes / 1048576) + ' MiB' + (unavailable ? '; missing: ' + unavailable : '')
        }
        const choice = await dialog.showMessageBox(win, { message: 'Collect linked originals into this project?',
          detail: linked.length + ' following project (' + await size(linked) + '). ' + pinned.length + ' explicitly linked (' + await size(pinned) + '). Including those switches them to Follow project.',
          buttons: pinned.length ? ['Cancel','Keep explicit links','Copy these too'] : ['Cancel','Copy originals'], defaultId: 0, cancelId: 0 })
        if (!choice.response) return
        pins = choice.response === 2
      }
    }
    active(token); await changeStorage(db, before, mode, pins, verifyCopy)
  }))
  win.on('closed', () => { worker?.stop(); latest.clear() })
  return { verifyCopy }
}

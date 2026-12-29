import { app, dialog, shell, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, realpath } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { meshHash, meshId, meshPolicy, type MeshPrepared, type MeshSource, type MeshStatus } from '../../shared/mesh'
import { tripoEditorUrl } from '../../shared/tripoStudio'
import { MeshSources, fileDigest, regular } from './sources'
import { MeshPreparer } from './prepare'
import { changeStorage, collecting, setPolicy } from './storagePolicy'
import { atomicWrite, optionalText, type ProjectSession } from '../projectStore'
import { prompt } from '../fileDialog'

type Register = (name: string, fn: (...args: any[]) => unknown) => void
export function registerMeshIpc(win: BrowserWindow, profile: string, active: (token: string) => ProjectSession, handle: Register) {
  const store = (token: string) => { const s = active(token); return new MeshSources(s.root, s.project.id, profile) }
  let worker: MeshPreparer | undefined, candidate: { token: string; id: string; path: string; edited: boolean } | undefined
  const prep = () => worker ??= new MeshPreparer(profile, join(app.getAppPath(),'scripts','mesh-preview.py'))
  const inspections = new Map<string, AbortController>()
  let tail: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>) => { const task = tail.then(fn); tail = task.catch(() => {}); return task }
  const choose = async (defaultPath?: string) => {
    const result = await dialog.showOpenDialog(win, { ...prompt('Choose a trusted Blender scene or self-contained GLB'), defaultPath, properties: ['openFile'],
      filters: [{ name: 'Mesh files', extensions: ['blend','glb'] }] })
    return result.canceled ? null : result.filePaths[0] ?? null
  }
  const offer = async (token: string, path: string | null, edited = false) => {
    active(token); if (!path) return null
    if (edited && !/\.glb$/i.test(path)) throw new Error('Choose a self-contained edited .glb file.')
    if (!/\.(blend|glb)$/i.test(path)) throw new Error('Choose a .blend or self-contained .glb file')
    await regular(path); candidate = { token, id: randomUUID(), path: await realpath(path), edited }; return { id: candidate.id, name: basename(path) }
  }
  const approved = join(profile,'mesh-trusted-blends')
  async function trust(hash: string) {
    await mkdir(approved,{recursive:true}); await atomicWrite(join(approved,hash),'trusted')
  }
  async function verifyBlendCopy(s: MeshSource, path: string, interactive: boolean) {
    if (s.location !== 'copy' || s.kind !== 'blend') return
    if (await fileDigest(path) !== s.hash) throw new Error('Project mesh failed its integrity check: ' + s.name)
    if (await optionalText(join(approved,s.hash)) === 'trusted') return
    if (!interactive) throw new Error('Inspect this copied Blender file to trust it on this computer.')
    const choice = await dialog.showMessageBox(win,{message:'Trust this Blender file?',detail:s.name + ': Blender may read linked local files while opening this scene. Only open files from a trusted source.',buttons:['Cancel','Trust file'],defaultId:0,cancelId:0})
    if (choice.response !== 1) throw new Error('Blender file was not opened.')
    await trust(s.hash)
  }
  const verifyCopy = async (s: MeshSource, path: string) => {
    await verifyBlendCopy(s,path,true)
    if (s.kind === 'blend' && (await prep().read(path)).revision !== s.hash) throw new Error('Refresh the changed Blender file before copying: ' + s.name)
  }
  handle('mesh-pick', async token => { active(token); return offer(token, await choose()) })
  handle('mesh-pick-edited-glb', async token => {
    active(token)
    const file = await dialog.showOpenDialog(win, { ...prompt('Import an edited version as a new mesh card'),
      properties: ['openFile'], filters: [{name: 'Self-contained GLB', extensions: ['glb']}] })
    return offer(token, file.canceled ? null : file.filePaths[0] ?? null, true)
  })
  handle('mesh-open-tripo-studio', async (token, id, attachedUrl) => {
    const db = store(token), url = tripoEditorUrl(attachedUrl)
    if (!url) throw new Error('Attach the model-specific Tripo Studio editor address, not a share or download link.')
    if ((await db.entry(id)).kind !== 'glb') throw new Error('The Studio editor action requires a GLB mesh result.')
    active(token)
    await shell.openExternal(url)
  })
  handle('mesh-drop', (token, path) => offer(token, path))
  handle('mesh-index', token => store(token).index())
  function chosen(token: string, id: string) {
    active(token)
    if (!candidate || candidate.token !== token || candidate.id !== id) throw new Error('Choose the mesh file again')
    return candidate.path
  }
  handle('mesh-prepare-import', async (token, id) => {
    const result = await prep().read(chosen(token,id)); chosen(token,id); return result
  })
  handle('mesh-finish-import', (token, id, policy, revision) => serial(async () => {
    const db = store(token), path = chosen(token,id)
    if (candidate!.edited && policy !== 'copy') throw new Error('An edited mesh version must keep a separate project copy.')
    if (!meshPolicy(policy) || !meshHash(revision) || !await prep().stillPrepared(path,revision)) throw new Error('Mesh changed during import. Add it again.')
    if (/\.blend$/i.test(path)) await trust(revision)
    const source = await db.add(path, policy, revision, true)
    candidate = undefined
    return source
  }))
  handle('mesh-inspect', async (token, id, requestId, interactive) => {
    const db = store(token), controller = new AbortController()
    if (requestId !== undefined) {
      if (!meshId(requestId) || inspections.has(requestId)) throw new Error('Invalid mesh inspection')
      inspections.set(requestId, controller)
    }
    try {
      const source = await db.entry(id), path = await db.path(id)
      await verifyBlendCopy(source,path,interactive === true)
      active(token); controller.signal.throwIfAborted()
      const result = await prep().read(path, requestId ? controller.signal : undefined)
      active(token); controller.signal.throwIfAborted()
      if (source.location === 'copy' && source.hash !== result.revision) throw new Error('Project mesh failed its integrity check: ' + source.name)
      return { ...result, source }
    } finally { if (requestId) inspections.delete(requestId) }
  })
  handle('mesh-cancel-inspect', (token, requestId) => {
    active(token); inspections.get(requestId)?.abort()
  })
  handle('mesh-ack', (token, id, revision) => serial(async () => {
    const db = store(token), before = await db.index()
    if (!meshId(id) || !meshHash(revision) || !before.sources[id] || !await prep().stillPrepared(await db.path(id),revision)) throw new Error('The mesh changed while rendering. Refresh again.')
    if (before.sources[id].hash !== revision) { const next = structuredClone(before); next.sources[id].hash = revision; await db.commit(before, next) }
  }))
  handle('mesh-check', async (token, cards): Promise<MeshStatus[]> => {
    const db = store(token), index = await db.index()
    if (!Array.isArray(cards) || cards.length > 10000) throw new Error('Invalid mesh check')
    const results: MeshStatus[] = []
    const checks = new Map<string, MeshStatus>()
    for (const c of cards) {
      const s = c && meshId(c.id) && meshHash(c.revision) && index.sources[c.id]
      if (!s) throw new Error('Unknown mesh source')
      const key = s.id + c.revision
      if (!checks.has(key)) {
        try {
          if (s.location === 'copy') {
            await regular(await db.path(s.id)); checks.set(key,s.hash === c.revision ? 'current' : 'changed')
          } else checks.set(key, await prep().changed(await db.external(s.id), c.revision) ? 'changed' : 'current')
        } catch { checks.set(key,'missing') }
      }
      results.push(checks.get(key)!)
    }
    return results
  })
  handle('mesh-policy', (token, id, policy) => serial(async () => {
    if (!meshPolicy(policy)) throw new Error('Invalid mesh policy')
    const db = store(token)
    await setPolicy(db, id, policy, async () => choose(await db.pickerStart(id)), verifyCopy)
  }))
  handle('mesh-locate', (token, id) => serial(async () => {
    const db = store(token), src = await db.entry(id)
    if (src.location !== 'link') throw new Error('Only linked meshes need locating')
    const path = await choose(await db.pickerStart(id)); if (!path) return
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
  function deactivate() {
    worker?.stop(); worker=undefined; candidate=undefined
    for (const controller of inspections.values()) controller.abort()
    inspections.clear()
  }
  // Only the native Tripo result store supplies this path. Do not register it as renderer IPC.
  const adoptGenerated = (token: string, path: string, hash: string): Promise<MeshPrepared> => serial(async () => {
    const db = store(token)
    if (!/\.glb$/i.test(path) || !meshHash(hash)) throw new Error('Expected a generated GLB and its content hash.')
    const result = await prep().read(path)
    if (result.revision !== hash) throw new Error('The generated mesh does not match its recorded hash.')
    const pinned = Object.values((await db.index()).sources).find(s => s.kind === 'glb' && s.policy === 'copy' && s.location === 'copy' && s.hash === hash)
    active(token)
    if (pinned && await fileDigest(await db.path(pinned.id)) !== hash) throw new Error('The project mesh copy is damaged.')
    const source = pinned ?? await db.add(path, 'copy', hash, result.portable)
    active(token)
    return { ...result, source }
  })
  win.on('closed', deactivate)
  return { verifyCopy, deactivate, adoptGenerated }
}

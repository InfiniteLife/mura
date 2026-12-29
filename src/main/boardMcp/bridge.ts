import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer, type Socket } from 'node:net'
import { rmSync, unlinkSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'
import { boardTools, type BoardReply, type BoardRequest, type Sharing } from '../../shared/boardMcp'
import { isSharing, permitsAppend } from '../../shared/agentAccess'
import { atomicWrite, type ProjectSession } from '../projectStore'
import { record } from '../projectFormat'
import { batchOf, importFiles, listBoards, preparePreview, readBoard } from './content'
import { boardAddress } from './address'

type Scope = { root: string; projectId: string; mode: Sharing; inbox: string; stop: () => void }
const changed = 'Mura sharing or the active board changed. Refresh list_boards.'

// One authenticated, bounded request per local connection. Never accept
// renderer commands, paths or scene JSON from the stdio process.
export function registerBoardMcp(window: BrowserWindow, userData: string, current: () => ProjectSession | null,
  handle: (name: string, action: (...args: any[]) => unknown) => void) {
  let scope: Scope | undefined, busy = false
  let pending: { id: string; valid: () => boolean; finish: (reply: BoardReply) => void } | undefined
  const descriptor = join(userData, 'board-mcp.json')
  function stop() {
    if (!scope) return
    scope.stop()
    scope = undefined
    pending?.finish({ error: changed })
    try { unlinkSync(descriptor) }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Could not remove inactive Mura MCP descriptor', e) }
  }
  window.once('closed', stop)
  window.webContents.on('render-process-gone', stop)
  window.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => { if (main && !inPlace) stop() })
  handle('mcp-valid', (id: string) => pending?.id === id && pending.valid())
  handle('mcp-reply', (id: string, reply: BoardReply) => {
    if (pending?.id === id) pending.finish(reply)
  })

  async function dispatch(request: Record<string, unknown>, grant: Scope, socket: Socket) {
    const owner = current()
    if (!owner || scope !== grant) throw Error(changed)
    const token = owner.token
    const check = () => {
      if (scope !== grant || current() !== owner || socket.destroyed) throw Error(changed)
    }
    async function editor(action: BoardRequest['action']) {
      check()
      const id = randomUUID(), expires = Date.now() + 30_000
      const reply = await new Promise<BoardReply>((resolve, reject) => {
        const timer = setTimeout(() => finish({ error: 'Mura timed out. Check the board before retrying with the same requestId.' }), 30_000)
        const finish = (result: BoardReply) => {
          clearTimeout(timer); pending = undefined
          if ('error' in result) reject(Error(result.error))
          else resolve(result)
        }
        pending = { id, valid: () => scope === grant && current() === owner && !socket.destroyed && Date.now() < expires, finish }
        try { window.webContents.send('mura:mcp-request', { id, expires, token, action } satisfies BoardRequest) }
        catch { finish({ error: 'Mura editor unavailable' }) }
      })
      check()
      return reply
    }
    const { name, args } = request
    if (name === 'list_boards') return { data: {
      ...listBoards(owner.project, boardTools.list_boards.inputSchema.parse(args)), currentBoard: owner.boardId,
      access: grant.mode, inbox: permitsAppend(grant.mode) ? grant.inbox : undefined,
    } }
    if (name === 'read_board') {
      const query = boardTools.read_board.inputSchema.parse(args)
      const data = readBoard(await owner.savedBoard(query.board), query)
      check()
      return { data }
    }
    if (name === 'view_region') {
      const query = boardTools.view_region.inputSchema.parse(args)
      const board = await owner.savedBoard(query.board)
      if (!owner.originals) throw Error('No project originals available.')
      const scene = await preparePreview(board, owner.originals, query)
      const reply = await editor(scene)
      if (!('png' in reply) || !reply.png.startsWith('iVBOR') || reply.png.length > 9_000_000) throw Error('Invalid preview')
      return { data: { board: board.id, source: 'saved', items: scene.elements.length }, png: reply.png }
    }
    if (!permitsAppend(grant.mode)) throw Error('Read-only. Choose Read and append in Mura Settings > Agents to allow additions.')
    if (name !== 'add_section' && name !== 'connect_items') throw Error('Unknown Mura tool')
    const edit = boardTools[name].inputSchema.parse(args)
    const inactive = edit.board !== owner.boardId
    if (inactive && !('title' in edit)) throw Error('Open the target board in Mura to connect existing items.')
    if (inactive && grant.mode !== 'append-any')
      throw Error('Open the target board or choose Read and append to any board in Mura Settings > Agents. No tabs were changed.')
    const version = await owner.savedVersion(edit.board)
    const saved = version.board
    const hash = createHash('sha256').update(JSON.stringify(edit)).digest('hex').slice(0, 16)
    const batch = 'mcp_' + edit.requestId + '_' + hash
    // A surviving marker prevents a retry from recreating deliberately removed pieces.
    const images = 'title' in edit ? edit.images ?? [] : []
    const expected = 'title' in edit ? 1 + Number(!!edit.description) + images.length +
      images.filter(i => i.caption).length + (edit.layout === 'flow' ? images.length - 1 : 0) : 1
    const previous = saved.elements.filter(e => batchOf(e)?.slice(0, -16) === batch.slice(0, -16))
    if (previous.some(e => batchOf(e) !== batch)) throw Error('requestId already used with different arguments.')
    if (previous.length && (previous.length !== expected || previous.some(e => e.isDeleted)))
      throw Error('This section was changed. Inspect the saved board instead of retrying.')
    if (inactive && 'title' in edit) {
      check()
      if (previous.length) return { data: { board: edit.board, batch, saved: true, ids: previous.map(e => e.id), repeated: true } }
      const files = await importFiles(grant.inbox, images)
      const expires = Date.now() + 30_000
      const reply = await editor({ kind: 'section', batch, section: edit, files, inactiveElements: saved.elements })
      if (!('additions' in reply) || reply.additions.length !== expected ||
          reply.additions.some(e => batchOf(e) !== batch || e.isDeleted || !['text', 'image', 'arrow'].includes(e.type)))
        throw Error('Invalid background section. No items added.')
      await owner.appendSection(version, reply.additions, files, () => {
        check()
        if (Date.now() >= expires) throw Error('Expired request. Retry with the same requestId.')
      })
      const verified = (await owner.savedBoard(edit.board)).elements.filter(e => batchOf(e) === batch)
      check()
      if (verified.length !== expected || verified.some((e, i) => e.id !== reply.additions[i].id))
        throw Error('Could not verify the saved items. Inspect the board before retrying.')
      return { data: { board: edit.board, batch, saved: true, ids: verified.map(e => e.id), repeated: false } }
    }
    const reply = await editor('title' in edit
      ? { kind: 'section', batch, section: edit, files: previous.length ? [] : await importFiles(grant.inbox, images) }
      : { kind: 'arrow', batch, arrow: edit })
    if (!('ids' in reply) || reply.ids.length !== expected) throw Error('Unexpected save receipt. Inspect the board before retrying.')
    const ids = new Set(owner.savedElements.filter(e => batchOf(e) === batch).map(e => e.id))
    if (reply.ids.some(id => !ids.has(id))) throw Error('Could not verify the saved items. Inspect the board before retrying.')
    return { data: { board: edit.board, batch, saved: true, ...reply } }
  }

  async function enable(owner: ProjectSession, mode: Sharing) {
    stop()
    if (mode === 'off') return
    if (!['win32', 'darwin'].includes(process.platform)) throw Error('Board MCP currently requires Windows or macOS.')
    const pipe = randomBytes(16).toString('hex'), secret = randomBytes(32).toString('hex')
    const address = boardAddress(userData, pipe)
    const inbox = join(userData, 'mcp-inbox-' + owner.project.id)
    const sockets = new Set<Socket>()
    const server = createServer(socket => {
      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
      socket.on('error', () => socket.destroy())
      socket.setTimeout(5000, () => socket.destroy())
      socket.setEncoding('utf8')
      let line = ''
      socket.on('data', async chunk => {
        line += chunk
        if (line.length > 64 * 1024) return socket.destroy()
        if (!line.includes('\n')) return
        socket.pause()
        socket.setTimeout(34_000)
        try {
          const request: unknown = JSON.parse(line)
          if (grant !== scope || !record(request) || request.secret !== secret) return socket.destroy()
          if (busy) throw Error('Another agent request is in progress. Retry shortly.')
          busy = true
          try { socket.end(JSON.stringify(await dispatch(request, grant, socket))) }
          finally { busy = false }
        } catch (e) { socket.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) })) }
      })
    })
    server.maxConnections = 8
    const grant = { mode, inbox, root: owner.root, projectId: owner.project.id, stop: () => {
      server.close()
      for (const connection of sockets) connection.destroy()
    } }
    scope = grant
    try {
      // A crash leaves the socket file behind. Only one Mura runs per profile, so it cannot be in use.
      if (process.platform !== 'win32') rmSync(address, { force: true })
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(address, resolve)
      })
      if (permitsAppend(mode)) await mkdir(inbox, { recursive: true })
      if (scope !== grant) throw Error(changed)
      await atomicWrite(descriptor, JSON.stringify({ pipe, secret }))
      if (scope !== grant) throw Error(changed)
    } catch (e) { if (scope === grant) stop(); throw e }
  }
  handle('mcp-settings', async (token: string, mode?: Sharing) => {
    const owner = current()
    if (!owner || owner.token !== token) throw Error(changed)
    if (mode !== undefined) {
      if (!isSharing(mode)) throw Error('Invalid MCP access')
      // Each board switch gets a new token, but the same project keeps its connection.
      if (mode !== (scope?.mode ?? 'off')) await enable(owner, mode)
    }
    return { mode: scope?.mode ?? 'off', script: join(app.getAppPath(), 'scripts', 'mura-mcp.mjs') }
  })
  return (next: ProjectSession) => {
    if (scope && (scope.root !== next.root || scope.projectId !== next.project.id)) stop()
  }
}

import { randomUUID } from 'node:crypto'
import { link, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { boardTools } from '../src/shared/boardMcp'
import { importFiles, listBoards, readBoard } from '../src/main/boardMcp/content'
import type { BoardFile } from '../src/main/projectFormat'

const board = randomUUID()
const fixture: BoardFile = {
  format: 'mura-board', version: 1, id: board, assets: {}, viewBackgroundColor: '#ffffff',
  elements: [
    { type: 'text', id: 'title', text: 'First study', fontSize: 34, x: 0, y: 0, width: 200, height: 40, angle: 0 },
    { type: 'text', id: 'body', text: 'A'.repeat(1000) + ' Decision: keep V2', x: 0, y: 60, width: 320, height: 60, angle: 0 },
    { type: 'image', id: 'image', x: 40, y: 200, width: 200, height: 100, angle: Math.PI / 2,
      customData: { name: 'texture.png', muraFeedBatch: 'version-1', muraMesh: { localPath: 'private.json' } } },
    { type: 'arrow', id: 'arrow', x: 350, y: 250, width: 100, height: 0, angle: 0, points: [[0, 0], [-100, 0]],
      endBinding: { elementId: 'image' } },
    { type: 'text', id: 'old', isDeleted: true, text: 'secret', fontSize: 34 },
  ],
}
test('discovery pages logical folder paths; summaries exclude arbitrary metadata and deleted text', () => {
  const result = listBoards({ format: 'mura-project', version: 1, name: 'Example', id: randomUUID(),
    folders: [{ id: 'p', name: 'Characters', parentId: null }, { id: 'c', name: 'Faces', parentId: 'p' }],
    boards: [{ id: board, name: 'Process', folderId: 'c' }, { id: 'b', name: 'Other', folderId: null }],
  }, { limit: 1 })
  expect(result.items[0].folders).toEqual(['Characters', 'Faces'])
  expect(result.nextOffset).toBe(1)
  const outline = readBoard(fixture, { board })
  expect(outline.counts).toEqual({ text: 2, mesh: 1, arrow: 1 })
  expect(outline.items.map(i => i.id)).toEqual(['title'])
  const detail = readBoard(fixture, { board, mode: 'items', limit: 2, offset: 2 })
  expect(detail.items[1].to).toBe('image')
  expect(JSON.stringify(detail)).not.toContain('private.json')
  expect(readBoard(fixture, { board, batch: 'version-1' }).items[0].text).toBe('texture.png')
  expect(readBoard(fixture, { board, search: 'decision' }).items[0].text).toContain('keep V2')
  expect(readBoard(fixture, { board, ids: ['body'] }).items[0].text).toHaveLength(1018)
  expect(() => readBoard(fixture, { board, ids: ['old'] })).toThrow('missing')
})

test('region matching accounts for rotated images and arrows drawn backwards', () => {
  const hit = (x: number, y: number) => readBoard(fixture, { board, region: { x, y, width: 10, height: 10 } }).items.map(i => i.id)
  expect(hit(135, 160)).toEqual(['image'])
  expect(hit(260, 245)).toEqual(['arrow'])
  expect(hit(410, 245)).toEqual([])
})

test('tool boundaries reject arbitrary actions, paths, invalid geometry and unbounded requests', () => {
  const input = { board, requestId: 'one', title: 'Step' }
  const section = boardTools.add_section.inputSchema
  expect(section.parse({ ...input, images: [{ file: 'Front view.webp' }] }).title).toBe('Step')
  for (const file of ['../escape.png', 'D:\\x.jpg', 'x:t.png', 'COM1.png', 'x.svg', 'https://site/x.png', 'a/b.png'])
    expect(section.safeParse({ ...input, images: [{ file }] }).success).toBe(false)
  for (const invalid of [{ board: '../board' }, { title: ' ' }, { requestId: '' }, { images: Array(9).fill({ file: 'a.png' }) },
    { elements: [] }, { customData: {} }, { command: 'exec' }])
    expect(section.safeParse({ ...input, ...invalid }).success).toBe(false)
  expect(boardTools.view_region.inputSchema.safeParse({ board, region: { x: 0, y: 0, width: 0, height: 10 } }).success).toBe(false)
  expect(boardTools.read_board.inputSchema.safeParse({ board, limit: 10000 }).success).toBe(false)
})

test('image staging rejects hardlinks, non-images and huge headers before IPC', async () => {
  const inbox = await mkdtemp(join(tmpdir(), 'mura-inbox-')), path = join(inbox, 'file.png'), alias = join(inbox, 'alias.png')
  const load = () => importFiles(inbox, [{ file: 'file.png' }])
  try {
    await writeFile(path, 'Not an image')
    await expect(load()).rejects.toThrow('PNG')
    const header = Buffer.from('89504e470d0a1a0a0000000d494844520000200100000001', 'hex')
    await writeFile(path, header)
    await expect(load()).rejects.toThrow('8192')
    await link(path, alias)
    await expect(load()).rejects.toThrow('regular')
  } finally {
    await unlink(alias).catch(() => {})
    await unlink(path); await rmdir(inbox)
  }
})

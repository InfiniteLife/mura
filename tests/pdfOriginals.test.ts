import { expect, test } from 'vitest'
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkPdf, copyPdfs, readPdf, storePdf } from '../src/main/pdfOriginals'
import { createProject, openProject, recoverProject } from '../src/main/projectStore'
import { validateBoard } from '../src/main/projectFormat'
import { readerAsset } from '../src/main/pdfReaderProtocol'
import { pdfCard } from '../src/shared/pdf'

test('only bundled reader resources and validated card identities are accepted', () => {
  for (const file of ['index.html', 'pdf.worker.min.mjs', 'cmaps/Adobe-Korea1-0.bcmap', 'wasm/jbig2.wasm']) {
    expect(readerAsset('mura-reader://viewer/' + file)).toBe(file)
  }
  for (const path of ['file:///D:/secret.pdf', 'mura-reader://elsewhere/reader.mjs', 'mura-reader://viewer/boards/project.json',
    'mura-reader://viewer/wasm/%5cother.js', 'mura-reader://viewer/assets/example.pdf']) expect(readerAsset(path)).toBeUndefined()
  const data = { hash: '0'.repeat(64), name: 'Title.pdf', pages: 12 }
  expect(pdfCard({ type: 'image', customData: { muraPdf: data } })).toEqual(data)
  for (const bad of [{ ...data, hash: '../source' }, { ...data, pages: 0 }, { ...data, name: '' }, null]) {
    expect(() => pdfCard({ type: 'image', customData: { muraPdf: bad } })).toThrow(/PDF/)
  }
})

test('missing or damaged PDF originals do not silently replace the saved board or publish a broken copy', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'mura-pdf-store-'))
  try {
    const root = join(temp, 'Project'), local = join(temp, 'Local')
    const session = await createProject(root, local, { elements: [], files: {}, appState: {} })
    const bytes = Buffer.from('%PDF-1.7\noriginal'), hash = await storePdf(root, bytes)
    const card = { type: 'image', id: 'card', x: 0, y: 0, width: 10, height: 10, angle: 0, fileId: 'poster',
      customData: { muraPdf: { hash, name: 'Original.pdf', pages: 2 } } }
    const input = { elements: [card], files: { poster: { id: 'poster', created: 1, mimeType: 'image/png', dataURL: 'data:image/png;base64,YQ==' } }, appState: {} }
    const board = join(root, 'boards', session.boardId + '.json')
    await session.save(input)
    const saved = JSON.parse(await readFile(board, 'utf8'))
    expect(saved.version).toBe(5)
    expect(() => validateBoard({ ...saved, version: 4 }, session.boardId)).toThrow(/PDF/)
    await session.save({ ...input, elements: [{ ...card, x: 10 }] })
    const before = await readFile(board)
    await writeFile(join(root, 'assets', hash + '.pdf'), '%PDF-1.7\ndamaged!')
    await expect(readPdf(root, hash)).rejects.toThrow(/damaged/)
    await expect(storePdf(root, bytes)).rejects.toThrow(/damaged/)
    await expect(recoverProject(root, local)).rejects.toThrow(/damaged/)
    expect(await readFile(board)).toEqual(before)
    const copy = join(temp, 'Copy')
    await expect(createProject(copy, local, input, dest => copyPdfs(root, dest, [hash]))).rejects.toThrow(/damaged/)
    expect(await readdir(copy)).toEqual([])
    await rm(join(root, 'assets', hash + '.pdf'))
    await expect(openProject(root, local)).rejects.toThrow()
    await expect(session.save(input)).rejects.toThrow()
    expect(await readFile(board)).toEqual(before)
    await expect(checkPdf(root, '../project.json')).rejects.toThrow(/identity/)
    await expect(storePdf(root, Buffer.from('wrong format'))).rejects.toThrow(/PDF header/)
    const linked = join(temp, 'Linked')
    await mkdir(linked); await symlink(join(root, 'assets'), join(linked, 'assets'), 'junction')
    await expect(storePdf(linked, bytes)).rejects.toThrow(/directory/)
  } finally { await rm(temp, { recursive: true, force: true }) }
})

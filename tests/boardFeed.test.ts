import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { pollFeed } from '../src/main/boardFeed'

test('opt-in feed targets one board, skips unchanged batches and strips unrecognized fields', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'feed-')), file = join(dir, 'mail.json')
  const write = (items: unknown[]) => writeFile(file, JSON.stringify({ project: 'p', board: 'b', id: 'demo', items }))
  const read = () => pollFeed(file, 'p', 'b', '')
  const label = { x: 0, y: 12, text: 'Draft', link: 'file:///example', customData: { command: 'x' } }
  try {
    expect(await pollFeed('', 'p', 'b', '')).toBeNull()
    expect(await read()).toEqual({ stamp: '' })
    await write([label])
    expect((await pollFeed(file, 'q', 'b', ''))?.batch).toBeUndefined()
    expect((await pollFeed(file, 'p', 'c', ''))?.batch).toBeUndefined()
    const result = (await read())!
    expect(result.batch?.items).toEqual([{ x: 0, y: 12, text: 'Draft', color: '#1e1e1e', size: 20 }])
    expect(await pollFeed(file, 'p', 'b', result.stamp)).toEqual({ stamp: result.stamp })
    for (const bad of [{ png: 'bad' }, { path: 'x.png' }, { text: 'x', x: 1e9 }, { text: 'x', color: 'url(x)' }]) {
      await write([label, { x: 20, y: 0, ...bad }])
      await expect(read()).rejects.toThrow()
    }
  } finally { await unlink(file); await rmdir(dir) }
})

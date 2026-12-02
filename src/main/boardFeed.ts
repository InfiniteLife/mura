import { lstat, open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { FeedItem, FeedResult } from '../shared/boardFeed'
import { record } from './projectFormat'

function number(n: unknown, min: number, max: number) {
  if (typeof n !== 'number' || !(n >= min && n <= max)) throw Error('Invalid size or position')
  return n
}

// Only the launching process chooses the mailbox. Neither its contents nor IPC
// arguments can name an image file, URL, editor command or replacement scene.
export async function pollFeed(path: string, project: string, board: string, last: string): Promise<FeedResult> {
  if (!path) return null
  if (!isAbsolute(path)) throw Error('Use an absolute board feed path')
  const info = await lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e })
  if (!info) return { stamp: '' }
  const stamp = [info.ino, info.mtimeMs, info.size].join(':')
  if (stamp === last) return { stamp }
  if (!info.isFile() || info.size > 48 * 1024 ** 2) throw Error('Expected a regular file up to 48 MiB')
  const file = await open(path, 'r')
  let raw: unknown
  try {
    const bytes = Buffer.alloc(info.size)
    if ((await file.read(bytes)).bytesRead !== bytes.length) throw Error('Incomplete board feed')
    raw = JSON.parse(bytes.toString())
  } finally { await file.close() }
  if (!record(raw) || typeof raw.project !== 'string' || typeof raw.board !== 'string') throw Error('Expected project and board IDs')
  if (raw.project !== project || raw.board !== board) return { stamp }
  if (typeof raw.id !== 'string' || !/^[\w-]{1,96}$/.test(raw.id) ||
      !Array.isArray(raw.items) || !raw.items.length || raw.items.length > 100) throw Error('Invalid board batch')
  let pixels = 0
  const items = raw.items.map((item: unknown): FeedItem => {
    if (!record(item)) throw Error('Expected a board feed item')
    const x = number(item.x, -1e6, 1e6), y = number(item.y, -1e6, 1e6)
    if (typeof item.text === 'string' && item.text.trim() && item.text.length <= 2000 && !('png' in item)) {
      const color = item.color ?? '#1e1e1e'
      if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw Error('Expected hex color')
      return { x, y, text: item.text, size: number(item.size ?? 20, 8, 160), color }
    }
    if (typeof item.png !== 'string' || 'text' in item) throw Error('Expected text or base64 PNG')
    const bytes = Buffer.from(item.png, 'base64')
    if (bytes.length < 33 || bytes.subarray(0,16).toString('hex') !== '89504e470d0a1a0a0000000d49484452' ||
        bytes.toString('base64') !== item.png) throw Error('Invalid PNG')
    pixels += number(bytes.readUInt32BE(16),1,8192) * number(bytes.readUInt32BE(20),1,8192)
    if (pixels > 64 * 1024 ** 2) throw Error('Too many image pixels')
    return { x, y, png: item.png,
      width: number(item.width, 1, 10000), name: typeof item.name === 'string' ? item.name.slice(0,128) : 'Image' }
  })
  return { stamp, batch: { id: raw.id, items, fit: raw.fit === true } }
}

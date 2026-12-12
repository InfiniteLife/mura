import { convertToExcalidrawElements, getCommonBounds, newElementWith } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import type { BoardEdit } from '../../shared/boardMcp'

type Section = Extract<BoardEdit, { kind: 'section' }>
type Size = { width: number; height: number }

function wrap(text: string, width: number, size: number) {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = size + 'px Helvetica, Arial, sans-serif'
  const lines = []
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ''
    for (const word of paragraph.split(/(\s+)/)) {
      if (ctx.measureText(line + word).width > width) {
        if (line.trim()) lines.push(line.trimEnd())
        line = ''
      }
      if (ctx.measureText(word).width > width) {
        for (const char of word) {
          if (ctx.measureText(line + char).width > width) { lines.push(line); line = '' }
          line += char
        }
      } else if (line || word.trim()) line += word
    }
    lines.push(line.trimEnd())
  }
  return lines.join('\n')
}

export function connect(elements: readonly ExcalidrawElement[], from: string, to: string, batch: string) {
  function endpoint(id: string) {
    const e = elements.find(e => e.id === id && !e.isDeleted)
    if (!e || e.locked || !['image', 'rectangle', 'text'].includes(e.type) || e.type === 'text' && e.containerId ||
        e.customData?.muraGenerator || e.customData?.muraTripoNode)
      throw Error('Use unlocked images, standalone text or rectangles, not generator nodes.')
    return e
  }
  const a = endpoint(from), b = endpoint(to)
  if (a === b) throw Error('Choose two different items.')
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2
  const dx = b.x + b.width / 2 - ax, dy = b.y + b.height / 2 - ay
  // Intersect the center line with each local rectangle, allowing for rotation.
  function edge(e: ExcalidrawElement) {
    const c = Math.cos(e.angle), s = Math.sin(e.angle)
    return Math.min((e.width / 2 + 8) / Math.abs(dx * c + dy * s), (e.height / 2 + 8) / Math.abs(dy * c - dx * s))
  }
  const start = edge(a), length = 1 - start - edge(b)
  if (length * Math.hypot(dx, dy) < 12 || !Number.isFinite(length)) throw Error('Leave more space between items for an arrow.')
  const [arrow] = convertToExcalidrawElements([{ type: 'arrow', x: ax + dx * start, y: ay + dy * start,
    points: [[0, 0], [dx * length, dy * length]], width: Math.abs(dx * length), height: Math.abs(dy * length),
    roughness: 0, strokeColor: '#0b7285', strokeWidth: 3, endArrowhead: 'arrow', customData: { muraFeedBatch: batch } }])
  if (arrow.type !== 'arrow') throw Error('Could not create an arrow.')
  const bound = newElementWith(arrow, {
    startBinding: { elementId: from, focus: 0, gap: 8 }, endBinding: { elementId: to, focus: 0, gap: 8 },
  })
  return [...elements.map(e => e === a || e === b
    ? newElementWith(e, { boundElements: [...(e.boundElements ?? []), { type: 'arrow', id: bound.id }] }) : e), bound]
}

export function sectionElements(current: readonly ExcalidrawElement[], { section, files, batch }: Section, sizes: Size[]) {
  const anchor = section.after && current.find(e => e.id === section.after)
  if (section.after && !anchor) throw Error('The anchor no longer exists. Refresh read_board.')
  const flow = section.layout === 'flow'
  if (flow && (files.length < 2 || files.length > 4)) throw Error('A flow needs 2 to 4 images.')
  const columns = files.length <= 4 ? Math.max(1, files.length) : Math.ceil(files.length / 2)
  const gap = flow ? 80 : 28, width = columns === 4 ? 1600 : 1200
  const cell = (width - gap * (columns - 1)) / columns
  const x = anchor ? anchor.x : current.length ? getCommonBounds(current)[0] : 0
  // Append below everything in this column, not just below the title itself.
  let bottom = -Infinity
  for (const e of current) {
    const [left, , right, base] = getCommonBounds([e])
    if (left < x + width + 16 && right > x - 16) bottom = Math.max(bottom, base)
  }
  let y = bottom === -Infinity ? 0 : bottom + 88
  const customData = { muraFeedBatch: batch }
  let result: ExcalidrawElement[] = []
  function text(value: string, left: number, top: number, maxWidth: number, size: number, color: string) {
    const [label] = convertToExcalidrawElements([{ type: 'text', text: wrap(value, maxWidth, size),
      x: left, y: top, fontFamily: 2, fontSize: size, strokeColor: color, customData }])
    result.push(label)
    return label.height
  }
  const heading = anchor && anchor.type === 'text' && anchor.fontSize >= 26 && anchor.fontSize <= 64 ? anchor : undefined
  y += text(section.title, x, y, width, heading?.fontSize ?? 34, heading?.strokeColor ?? '#0b7285') + 16
  if (section.description) y += text(section.description, x, y, width, 22, '#343a40') + 24
  for (let row = 0; row < files.length; row += columns) {
    const cells = sizes.slice(row, row + columns).map(size => {
      const scale = Math.min(cell / size.width, (columns === 1 ? 800 : 520) / size.height)
      return { width: scale * size.width, height: scale * size.height }
    })
    const height = Math.max(...cells.map(c => c.height))
    let captionHeight = 0, previous = ''
    for (const [i, size] of cells.entries()) {
      const source = sizes[row + i], item = section.images![row + i], left = x + i * (cell + gap)
      const [image] = convertToExcalidrawElements([{ type: 'image', fileId: files[row + i].id as BinaryFileData['id'],
        status: 'saved', scale: [1, 1], ...size, x: left + (cell - size.width) / 2, y: y + (height - size.height) / 2,
        customData: { ...customData, name: item.file, sourceWidth: source.width, sourceHeight: source.height } }])
      result.push(image)
      if (item.caption) captionHeight = Math.max(captionHeight, text(item.caption, left, y + height + 14, cell, 18, '#495057'))
      if (flow && previous) result = connect(result, previous, image.id, batch)
      previous = image.id
    }
    y += height + captionHeight + 54
  }
  return result
}

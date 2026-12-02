import { expect, it } from 'vitest'
import { connectionPath, connectionTarget, generationConnections, portPosition } from '../src/board/generationConnections'

it('anchors ports to the rotated item, not the old arrow coordinates', () => {
  const item = { x: 10, y: 20, width: 100, height: 40, angle: Math.PI / 2 }
  expect(portPosition(item, 'end').x).toBeCloseTo(80)
  expect(portPosition(item, 'end').y).toBeCloseTo(40)
  expect(portPosition(item, 'start').x).toBeCloseTo(40)
})
it('draws only complete generation connections and leaves ordinary arrows alone', () => {
  const source = { id: 'image', type: 'image', x: 0, y: 0, width: 100, height: 80 }
  const target = { id: 'node', type: 'rectangle', x: 200, y: 200, width: 360, height: 64, customData: { muraGenerator: {} } }
  const link = { id: 'link', type: 'arrow', customData: { muraLink: 'generation' }, startBinding: { elementId: source.id }, endBinding: { elementId: target.id } }
  const connections = generationConnections([source, target, link, { ...link, id: 'ordinary', customData: {} }, { ...link, id: 'loose', endBinding: null }])
  expect(connections).toHaveLength(1)
  expect(connections[0]).toMatchObject({ id: 'link', start: { x: 50, y: 80 }, end: { x: 380, y: 200 } })
  expect(generationConnections([source, { ...target, isDeleted: true }, link])).toEqual([])
  expect(connectionPath(connections[0].start, connections[0].end)).toMatch(/^M 50 80 C /)
})
it('accepts only a compatible live item at the dropped endpoint', () => {
  const image = { id: 'image', type: 'image', x: 0, y: 0, width: 200, height: 40, angle: Math.PI / 2 }
  const node = { id: 'node', type: 'rectangle', x: 300, y: 0, width: 360, height: 64, customData: { muraGenerator: {} } }
  expect(connectionTarget([image, node], 'start', { x: 100, y: 100 })?.id).toBe('image')
  expect(connectionTarget([image, node], 'end', { x: 100, y: 100 })).toBeUndefined()
  expect(connectionTarget([image, node], 'end', { x: 400, y: 30 })?.id).toBe('node')
  expect(connectionTarget([image, node], 'start', { x: 400, y: 30 })).toBeUndefined()
  expect(connectionTarget([{ ...node, isDeleted: true }], 'end', { x: 400, y: 30 })).toBeUndefined()
})

it('gives each incoming wire its own ordered, rotation-aware attachment point', () => {
  const source = { id: 'image', type: 'image', x: 0, y: 0, width: 100, height: 80 }
  const target = { id: 'node', type: 'rectangle', x: 200, y: 200, width: 360, height: 64, angle: Math.PI / 2 }
  const links = ['first', 'second', 'third'].map(id => ({ id, type: 'arrow', customData: { muraLink: 'generation' }, startBinding: { elementId: source.id }, endBinding: { elementId: target.id } }))
  const connections = generationConnections([source, target, ...links])
  expect(connections.map(c => c.end.y)).toEqual([200, 232, 264])
  for (const connection of connections) expect(connection.end.x).toBeCloseTo(412)
  expect(generationConnections([source, target, links[1]])[0].end).toEqual(portPosition(target, 'end'))
  for (const height of [100, 160]) {
    const resized = { ...target, width: 100, height, angle: 0 }
    const ports = generationConnections([source, resized, ...links]).map(c => c.end)
    expect(new Set(ports.map(p => p.x)).size).toBe(3)
    for (const point of ports) {
      expect(Math.hypot(point.x - 250, point.y - 250)).toBeCloseTo(50)
    }
  }
})

it('reconnects a wire dropped on the heading to the whole callout, not its decorative elements', () => {
  const body = { id: 'note', type: 'rectangle', x: 0, y: 80, width: 250, height: 40, groupIds: ['group'], customData: { muraNote: 'margin-callout' } }
  const title = { ...body, id: 'title', y: 0, customData: { muraNotePart: 'heading' } }
  expect(connectionTarget([body, title], 'start', { x: 50, y: 15 })).toBe(body)
  expect(connectionTarget([body, title], 'end', { x: 50, y: 15 })).toBeUndefined()
})

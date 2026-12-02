import { expect, it } from 'vitest'
import { calloutMarks } from '../src/board/calloutLayout'

it('keeps both joins and bracket tips in place when realigning a rotated, enlarged callout', () => {
  const angle = Math.PI / 3, c = Math.cos(angle), s = Math.sin(angle), scale = 2
  const transform = (x: number, y: number) => [320 + scale * (c*x - s*y), 170 + scale * (s*x + c*y)]
  const box = (x: number, y: number, w: number, h: number) => {
    const [cx,cy] = transform(x+w/2, y+h/2)
    return { x: cx-w*scale/2, y: cy-h*scale/2, width: w*scale, height: h*scale, angle }
  }
  const { bracket, leader, anchor } = calloutMarks(box(55,6,270,42), box(55,50,270,92), scale)
  function check(point: number[], x: number, y: number) {
    const [expectedX,expectedY] = transform(x,y)
    expect(point[0]).toBeCloseTo(expectedX); expect(point[1]).toBeCloseTo(expectedY)
  }
  function worldPoints(line: typeof bracket) {
    const xs = line.points.map(p => p[0]), ys = line.points.map(p => p[1])
    const ox = (Math.min(...xs)+Math.max(...xs))/2, oy = (Math.min(...ys)+Math.max(...ys))/2
    return line.points.map(([x,y]) => [line.x+ox+c*(x-ox)-s*(y-oy), line.y+oy+s*(x-ox)+c*(y-oy)])
  }
  const [a,b,d,e] = worldPoints(bracket), [left,right] = worldPoints(leader)
  check(a,49,0); check(b,40,0); check(d,40,146); check(e,49,146)
  check(left,10,73); check(right,40,73)
  check([anchor.x+anchor.width/2,anchor.y+anchor.height/2],5,73)
})

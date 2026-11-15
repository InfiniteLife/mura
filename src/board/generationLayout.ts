interface Box { x: number; y: number; width: number; height: number }
export function placeGenerationOutput(occupied: readonly Box[], box: Box) {
  let y = box.y
  // One ordered pass; moved-away results do not push new images off into the distance.
  const nearby = occupied.filter(e => e.x < box.x + box.width + 24 && e.x + e.width + 24 > box.x).sort((a, b) => a.y - b.y)
  for (const element of nearby) if (element.y < y + box.height + 24 && element.y + element.height + 24 > y) y = element.y + element.height + 24
  return { x: box.x, y }
}

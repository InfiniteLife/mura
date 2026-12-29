const assert = require('node:assert/strict')
const { join } = require('node:path')
const { writeFile } = require('node:fs/promises')

// Measure the printed glyphs, not the invisible spans whose placement is under test.
async function printedRows(canvas) {
  const bands = await canvas.evaluate(c => {
    const { width: w, height: h } = c, pixels = c.getContext('2d').getImageData(0, 0, w, h).data
    const rows = []
    for (let y = Math.floor(h * .8); y < h; y++) {
      let left = w, right = -1
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        if (pixels[i + 2] - pixels[i] > 65 && pixels[i + 2] - pixels[i + 1] > 45) { left = Math.min(left, x); right = x }
      }
      if (right < 0) continue
      let row = rows.at(-1)
      if (!row || y > row.bottom + 1) { row = { top: y, bottom: y, left, right }; rows.push(row) }
      row.bottom = y; row.left = Math.min(left, row.left); row.right = Math.max(right, row.right)
    }
    return rows.map(r => ({ x: r.left / w, end: (r.right + 1) / w, y: (r.top + r.bottom + 1) / (2 * h) }))
  })
  assert.equal(bands.length, 3, 'three distinct lines in the printed page')
  const box = await canvas.boundingBox()
  return bands.map(r => ({ x: box.x + r.x * box.width, end: box.x + r.end * box.width, y: box.y + r.y * box.height }))
}

module.exports = async function checkAlignment(app, page, view, output) {
  const paper = view.locator('.page[data-page-number="3"]')
  const canvas = paper.locator('.canvasWrapper > canvas').first()
  const find = view.getByRole('searchbox', { name: 'Find in document' })
  for (const scale of ['auto', 'fit-width']) {
    if (scale === 'fit-width') await view.getByRole('button', { name: 'Fit width' }).click()
    await view.getByRole('button', { name: 'Find', exact: true }).click()
    await find.fill('FIELD')
    const hits = paper.locator('.textLayer .highlight')
    await hits.nth(2).waitFor()
    await hits.nth(1).evaluate(el => el.scrollIntoView({ block: 'center' }))
    const rows = await printedRows(canvas)
    for (let i = 0; i < rows.length; i++) {
      const mark = await hits.nth(i).boundingBox(), row = rows[i]
      assert.ok(Math.abs(mark.y + mark.height / 2 - row.y) < mark.height * .25 && Math.abs(mark.x - row.x) < mark.height * .25,
        `${scale}: match ${i} does not cover the printed word: ${JSON.stringify({ mark, row })}`)
    }
    const active = hits.and(paper.locator('.selected'))
    assert.notEqual(await active.evaluate(el => getComputedStyle(el).outlineStyle), 'none', 'active match has a non-color cue')
    const crop = { x: Math.floor(rows[0].x - 8), y: Math.floor(rows[0].y - 22),
      width: Math.ceil(Math.max(...rows.map(r => r.end - r.x)) + 32), height: Math.ceil(rows[2].y - rows[0].y + 44) }
    const capture = async (name, selection = false) => {
      const png = await app.evaluate(async ({ BrowserWindow }, { crop, selection }) => {
        const win = BrowserWindow.getAllWindows()[0]
        for (let i = 0; i < 25; i++) {
          win.webContents.invalidate()
          const image = await win.capturePage(crop, { stayHidden: true, stayAwake: true }), bytes = image.toBitmap()
          let gold = 0, outline = 0, blue = 0
          for (let p = 0; p < bytes.length; p += 4) {
            const [b, g, r] = bytes.subarray(p, p + 3)
            if (r > 235 && g > 210 && b < 170) gold++
            if (r > 130 && r < 200 && g < 120 && b < 60) outline++
            if (r > 145 && r < 200 && g > r + 15 && b > 245) blue++
          }
          if (selection ? blue > 300 : gold > 150 && outline > 60) return image.toPNG().toString('base64')
          await new Promise(r => setTimeout(r, 80))
        }
        throw new Error('Expected visible ' + (selection ? 'blue text selection' : 'gold matches and active outline') + ' over the printed rows')
      }, { crop, selection })
      await writeFile(join(output, name + '-' + scale + '.png'), Buffer.from(png, 'base64'))
    }
    await capture('dense-search')
    await find.press('Escape')
    const [ , row ] = await printedRows(canvas)
    await page.mouse.move(row.x, row.y); await page.mouse.down()
    await page.mouse.move(row.end - 2, row.y, { steps: 8 }); await page.mouse.up()
    assert.equal(await paper.evaluate(() => String(getSelection())), 'FIELD MIDDLE', scale + ': select the line under the pointer')
    await capture('dense-selection', true)
    await paper.evaluate(() => getSelection().removeAllRanges())
    // Start a fresh query at the next scale, rather than reusing old highlights.
    await view.getByRole('button', { name: 'Find', exact: true }).click(); await find.fill(''); await find.press('Escape')
  }
}

// Pixel checks for the direct-image experiment. Generated fixtures only.
const assert = require('node:assert/strict')
const { join } = require('node:path')

exports.verifyRenderer = async function (app, page, output, patched) {
  const evidence = { checks: [] }
  const fixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 80
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 80, 80)
    ctx.fillStyle = '#0000ff'; ctx.fillRect(80, 0, 80, 80)
    const colors = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080', '#446f8c', '#7c5263']
    colors.forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(i * 20, 0, 20, 20) })
    ctx.clearRect(20, 40, 20, 20); ctx.fillStyle = 'rgba(0,255,0,0.5)'; ctx.fillRect(20, 40, 20, 20)
    const reference = document.createElement('canvas'); reference.width = 160; reference.height = 80
    reference.getContext('2d').drawImage(canvas, 0, 0)
    const offset = window.trial.api.getAppState()
    reference.style.cssText = `position:fixed;left:${offset.offsetLeft + 1000}px;top:${offset.offsetTop + 30}px;z-index:10000;pointer-events:none`
    document.body.append(reference)
    return { file: { id: 'renderer-palette', dataURL: canvas.toDataURL(), mimeType: 'image/png', created: 1 },
      colors: colors.map(color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))) }
  })
  const base = { type: 'image', id: 'palette-image', x: 400, y: 300, width: 160, height: 80,
    fileId: 'renderer-palette', status: 'saved', scale: [1, 1] }
  async function scene(elements = [base], state = {}) {
    await page.evaluate(({ elements, state, file }) => {
      const { api, restoreElements } = window.trial
      api.updateScene({ elements: restoreElements(elements, null), appState: {
        zoom: { value: 1 }, scrollX: 0, scrollY: 0, selectedElementIds: {},
        activeEmbeddable: null, croppingElementId: null, theme: 'dark', ...state } })
      api.addFiles([file])
    }, { elements, state, file: fixture.file })
    await page.waitForTimeout(150)
  }
  async function pixels(points, name, screenshot = false) {
    if (!screenshot) {
      if (name) await page.screenshot({ path: join(output, `${name}.png`) })
      return page.evaluate(points => {
        const ctx = document.querySelector('canvas.static').getContext('2d')
        return points.map(([x, y]) => [...ctx.getImageData(Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio), 1, 1).data].slice(0, 3))
      }, points)
    }
    const offset = await page.evaluate(() => {
      const s = window.trial.api.getAppState(); return { x: s.offsetLeft, y: s.offsetTop }
    })
    const bytes = await page.screenshot(name ? { path: join(output, `${name}.png`) } : {})
    return app.evaluate(({ nativeImage }, { png, points, offset }) => {
      const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64')), size = image.getSize(), bitmap = image.toBitmap()
      return points.map(([x, y]) => {
        const i = (Math.round(y + offset.y) * size.width + Math.round(x + offset.x)) * 4
        return [bitmap[i + 2], bitmap[i + 1], bitmap[i]] // Windows native bitmap is BGRA.
      })
    }, { png: bytes.toString('base64'), points, offset })
  }
  const near = (actual, expected, label) => actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= 2, `${label}: ${actual} != ${expected}`))
  await scene()
  const points = fixture.colors.map((_, i) => [410 + i * 20, 310])
  const colors = await pixels(points, 'palette-dark', true)
  // Compare final screenshots against an independent DOM canvas in the same
  // capture, avoiding Windows display-profile conversion as a confounder.
  const reference = await pixels(fixture.colors.map((_, i) => [1010 + i * 20, 40]), null, true)
  evidence.sourceColors = fixture.colors; evidence.darkScreenshotColors = colors; evidence.referenceScreenshotColors = reference
  evidence.maxColorError = Math.max(...colors.flatMap((rgb, i) => rgb.map((v, c) => Math.abs(v - reference[i][c]))))
  if (!patched) {
    assert.ok(evidence.maxColorError > 2)
    return evidence
  }
  colors.forEach((rgb, i) => near(rgb, reference[i], 'dark screenshot palette'))
  const rawColors = await pixels(points)
  rawColors.forEach((rgb, i) => near(rgb, fixture.colors[i], 'raw dark palette'))
  evidence.rawDarkColors = rawColors
  await scene([base], { theme: 'light' })
  const lightColors = await pixels(points, 'palette-light', true)
  lightColors.forEach((rgb, i) => near(rgb, reference[i], 'light screenshot palette'))
  ;(await pixels(points)).forEach((rgb, i) => near(rgb, fixture.colors[i], 'raw light palette'))
  evidence.checks.push('Raw RGB matches source; dark/light screenshots match independent reference canvas')

  await scene()
  const [bg, alpha] = await pixels([[700, 500], [430, 350]])
  near(alpha, bg.map((v, i) => Math.round((v + (i === 1 ? 255 : 0)) / 2)), 'PNG alpha')
  await scene([{ ...base, opacity: 50 }])
  const [opacity] = await pixels([[440, 330]])
  near(opacity, bg.map((v, i) => Math.round((v + (i === 0 ? 255 : 0)) / 2)), 'element opacity')
  evidence.checks.push('PNG alpha and element opacity composite over the dark board correctly')

  await scene([{ ...base, scale: [-1, 1] }])
  near((await pixels([[440, 330]]))[0], [0, 0, 255], 'horizontal flip')
  await scene([{ ...base, angle: Math.PI / 2 }])
  const rotated = await pixels([[480, 300], [480, 380]], 'rotated-image')
  near(rotated[0], [255, 0, 0], 'rotation red'); near(rotated[1], [0, 0, 255], 'rotation blue')
  const cropped = { ...base, width: 80, crop: { x: 80, y: 0, width: 80, height: 80, naturalWidth: 160, naturalHeight: 80 } }
  await scene([cropped])
  near((await pixels([[420, 330]]))[0], [0, 0, 255], 'source crop')
  await scene([cropped], { croppingElementId: base.id })
  const [ghost] = await pixels([[360, 330]], 'crop-edit')
  near(ghost, bg.map((v, i) => Math.round(v * 0.9 + (i === 0 ? 255 : 0) * 0.1)), 'uncropped ghost')
  evidence.checks.push('Flip, 90-degree rotation, source crop, and crop-edit ghost retain expected geometry')

  await scene([{ ...base, roundness: { type: 3 } }])
  near((await pixels([[400, 300]]))[0], bg, 'rounded corner')
  const frame = { type: 'frame', id: 'clip-frame', x: 400, y: 300, width: 80, height: 80 }
  await scene([frame, { ...base, frameId: frame.id }])
  const framePixels = await pixels([[440, 330], [520, 330]], 'frame-clipping')
  near(framePixels[0], [255, 0, 0], 'frame inside'); near(framePixels[1], bg, 'frame outside')
  const rectangle = { type: 'rectangle', id: 'overlap', x: 400, y: 300, width: 80, height: 80,
    backgroundColor: '#00ff00', strokeColor: 'transparent', fillStyle: 'solid', roughness: 0 }
  await scene([rectangle]); const rectColor = (await pixels([[440, 330]]))[0]
  await scene([base, rectangle]); near((await pixels([[440, 330]]))[0], rectColor, 'rectangle on top')
  await scene([rectangle, base]); near((await pixels([[440, 330]]))[0], [255, 0, 0], 'image on top')
  evidence.checks.push('Rounded corners, frame clipping, and image/shape z-order remain correct')

  await scene()
  const exported = await page.evaluate(async () => {
    const { api, exportToBlob } = window.trial
    const blob = await exportToBlob({ elements: api.getSceneElements(), files: api.getFiles(),
      appState: { ...api.getAppState(), exportWithDarkMode: true, exportBackground: true }, exportPadding: 0 })
    const bitmap = await createImageBitmap(blob), canvas = document.createElement('canvas')
    canvas.width = bitmap.width; canvas.height = bitmap.height
    const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close()
    return Array.from({ length: 8 }, (_, i) => [...ctx.getImageData(10 + i * 20, 10, 1, 1).data].slice(0, 3))
  })
  exported.forEach((rgb, i) => near(rgb, fixture.colors[i], 'PNG export palette'))
  evidence.checks.push('Existing PNG export retains original raster colors')
  return evidence
}

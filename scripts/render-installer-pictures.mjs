// Artist tool: node scripts/render-installer-pictures.mjs (requires Edge). The installer uses the checked-in pictures.
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

// The place for the picture in pixels at each display scale. Windows derives it from the installer's font, Segoe UI 9.
const sizes = { 100: [191, 362], 125: [218, 483], 150: [273, 603], 175: [327, 724], 200: [354, 772] }
const folder = new URL('../resources/brand/windows-installer/', import.meta.url)
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--allow-file-access-from-files'] })
try {
  for (const [scale, [width, height]] of Object.entries(sizes)) {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.goto(new URL('picture.html#' + scale / 100, folder).href)
    await page.evaluate(() => document.fonts.load('38px Hand'))
    const shot = (await page.screenshot()).toString('base64')
    const pixels = Buffer.from(await page.evaluate(async shot => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + shot)).blob())
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')
      canvas.drawImage(image, 0, 0)
      return Array.from(canvas.getImageData(0, 0, image.width, image.height).data)
    }, shot))
    // The installer only reads bitmaps: rows from bottom to top, blue first, padded to four bytes.
    const row = Math.ceil(width * 3 / 4) * 4, bitmap = Buffer.alloc(54 + row * height)
    bitmap.write('BM'); bitmap.writeUInt32LE(bitmap.length, 2); bitmap.writeUInt32LE(54, 10); bitmap.writeUInt32LE(40, 14)
    bitmap.writeInt32LE(width, 18); bitmap.writeInt32LE(height, 22); bitmap.writeUInt16LE(1, 26); bitmap.writeUInt16LE(24, 28)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
      bitmap[54 + row * (height - 1 - y) + x * 3 + c] = pixels[(y * width + x) * 4 + 2 - c]
    }
    await writeFile(new URL(scale + '.bmp', folder), bitmap)
    await page.close()
  }
} finally { await browser.close() }

// Artist tool: node scripts/render-mura-icon.mjs (requires Edge). Launchers use the checked-in ICO.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const brand = new URL('../resources/brand/', import.meta.url)
const svg = await readFile(new URL('nib.svg', brand), 'utf8')
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage()
  const pngs = await page.evaluate(async ({ svg, sizes }) => {
    const result = []
    for (const size of sizes) {
      const mark = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
      const inset = size === 16 ? 1 : size / 8
      for (const key of ['x', 'y']) mark.setAttribute(key, String(inset))
      for (const key of ['width', 'height']) mark.setAttribute(key, String(size - 2 * inset))
      if (size === 16) {
        mark.setAttribute('stroke', '#191a1d')
        mark.setAttribute('stroke-width', '12')
        mark.setAttribute('stroke-linejoin', 'round')
      }
      const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" rx="${size * .22}" fill="#191a1d"/>${mark.outerHTML}</svg>`
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(tile)
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      canvas.getContext('2d').drawImage(img, 0, 0)
      result.push(canvas.toDataURL('image/png').split(',')[1])
    }
    return result
  }, { svg, sizes })
  // ICO directory followed by one transparent PNG per native Windows size.
  const frames = pngs.map(png => Buffer.from(png, 'base64'))
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  for (const [i, size] of sizes.entries()) {
    const entry = 6 + i * 16
    header[entry] = header[entry + 1] = size % 256
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(frames[i].length, entry + 8); header.writeUInt32LE(offset, entry + 12)
    offset += frames[i].length
  }
  await writeFile(new URL('mura.ico', brand), Buffer.concat([header, ...frames]))
} finally { await browser.close() }

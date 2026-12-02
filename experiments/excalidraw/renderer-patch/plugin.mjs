import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parse } from 'acorn'

const target = '/@excalidraw/excalidraw/dist/dev/chunk-4FTI6OG3.js'
const expectedHash = '3cfe278cb537fde73b42bbd4697b392946517d3dc02d3f3cf8487d8476f63ba2'

// Deliberately fails on SDK changes. This is a pinned experiment, not a patch framework.
export function patchRenderer(code) {
  if (createHash('sha256').update(code).digest('hex') !== expectedHash) {
    throw new Error('Mura renderer trial requires the exact Excalidraw 0.18.1 renderer chunk; review/rebase the patch before changing SDK versions.')
  }
  const ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module' })
  const declaration = name => ast.body.flatMap(n => n.declarations || []).find(n => n.id.name === name).init
  const render = declaration('renderElement')
  const bootstrap = declaration('bootstrapCanvas')
  const scene = declaration('_renderStaticScene')
  const themeIf = bootstrap.body.body.find(n => n.type === 'IfStatement')
  const options = scene.body.body.flatMap(n => n.declarations || []).find(n => n.id.name === 'context').init.arguments[0]
  const renderSwitch = render.body.body.find(n => n.type === 'SwitchStatement')
  const helper = readFileSync(new URL('./direct-image.js', import.meta.url), 'utf8')
  const edits = [
    { start: renderSwitch.start, end: renderSwitch.start, text: `
  if (isImageElement(element) && !renderConfig.isExporting) {
    if (element.id === appState.croppingElementId && element.crop !== null) {
      context.save();
      context.globalAlpha = 0.1;
      muraDrawImageDirect(getUncroppedImageElement(element, elementsMap), elementsMap, rc, context, renderConfig, appState);
      context.restore();
    }
    muraDrawImageDirect(element, elementsMap, rc, context, renderConfig, appState);
    context.globalAlpha = 1;
    return;
  }
  ` },
    { start: bootstrap.params[0].end - 1, end: bootstrap.params[0].end - 1, text: ', muraFilterAtDrawTime = false' },
    { start: themeIf.start, end: themeIf.end, text: `if (isExporting || muraFilterAtDrawTime) {
    context.filter = theme === THEME.DARK ? THEME_FILTER : "none";
  }` },
    { start: options.end - 1, end: options.end - 1, text: ', muraFilterAtDrawTime: true' },
    { start: 0, end: 0, text: `${helper}\nglobalThis.__MURA_RENDERER_PATCH__ = "direct-image-v1";\n` },
  ]
  for (const edit of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end)
  return code
}

export function rendererPatch() {
  return {
    name: 'mura-excalidraw-renderer-experiment', enforce: 'pre',
    load(id) {
      const path = id.split('?')[0]
      if (!path.replaceAll('\\', '/').endsWith(target)) return null
      // Verify the installed bytes before Vite rewrites environment imports/maps.
      return { code: patchRenderer(readFileSync(path, 'utf8')), map: null }
    },
  }
}

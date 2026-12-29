import { AnnotationEditorType, AnnotationMode, GlobalWorkerOptions, getDocument } from './pdf.min.mjs'
import { EventBus, PDFFindController, PDFLinkService, PDFViewer } from './pdf_viewer.mjs'

const $ = id => document.getElementById(id)
const url = path => new URL(path, location.href).href
GlobalWorkerOptions.workerPort = new Worker(url('pdf.worker.min.mjs'), { type: 'module' })

async function preview(doc, name) {
  const page = await doc.getPage(1), natural = page.getViewport({ scale: 1 })
  const view = page.getViewport({ scale: 640 / Math.max(natural.width, natural.height) })
  const paper = document.createElement('canvas')
  paper.width = Math.max(1, Math.ceil(view.width)); paper.height = Math.max(1, Math.ceil(view.height))
  // This frame is hidden. PDF.js display renders wait for animation frames that
  // Chromium can suspend; its print intent rasterizes offscreen without them.
  await page.render({ canvas: paper, viewport: view, intent: 'print' }).promise
  const poster = document.createElement('canvas')
  poster.width = Math.max(260, paper.width); poster.height = paper.height + 52
  const ctx = poster.getContext('2d')
  ctx.fillStyle = '#242528'; ctx.fillRect(0, 0, poster.width, poster.height)
  ctx.drawImage(paper, (poster.width - paper.width) / 2, 0)
  ctx.fillStyle = '#e4c99f'; ctx.font = 'bold 13px sans-serif'
  ctx.fillText('PDF   /   ' + doc.numPages + (doc.numPages === 1 ? ' PAGE' : ' PAGES'), 12, paper.height + 18)
  ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'
  ctx.fillText(name, 12, paper.height + 40, poster.width - 24)
  return { png: poster.toDataURL(), width: poster.width, height: poster.height, pages: doc.numPages }
}

function display(doc, name, port) {
  const events = new EventBus(), links = new PDFLinkService({ eventBus: events })
  links.externalLinkEnabled = false
  const find = new PDFFindController({ eventBus: events, linkService: links })
  const viewer = new PDFViewer({ container: $('container'), eventBus: events, linkService: links, findController: find,
    annotationMode: AnnotationMode.ENABLE, annotationEditorMode: AnnotationEditorType.DISABLE, enablePermissions: true,
    enableAutoLinking: false, imageResourcesPath: url('images/') })
  links.setViewer(viewer); links.setDocument(doc)
  $('name').textContent = name; $('page').max = String(doc.numPages); $('count').textContent = '/ ' + doc.numPages
  function pageState(n) {
    $('page').value = n; $('prev').disabled = n <= 1; $('next').disabled = n >= doc.numPages
  }
  events.on('pagesinit', () => { viewer.currentScaleValue = 'auto'; pageState(1); $('status').hidden = true })
  events.on('pagechanging', ({ pageNumber }) => pageState(pageNumber))
  events.on('pagerendered', ({ error }) => { if (error) { $('status').hidden = false; $('status').textContent = 'Could not render page: ' + error.message } })
  const count = ({ current, total }) => total ? current + ' of ' + total : ''
  events.on('updatefindmatchescount', ({ matchesCount }) => { $('matches').textContent = count(matchesCount) })
  events.on('updatefindcontrolstate', ({ state, matchesCount }) => {
    $('matches').textContent = state === 1 ? 'No matches' : state === 3 ? 'Searching...' : count(matchesCount)
  })
  viewer.setDocument(doc)
  $('page').onchange = () => { viewer.currentPageNumber = Math.min(doc.numPages, Math.max(1, Number($('page').value) || 1)); pageState(viewer.currentPageNumber) }
  $('prev').onclick = () => viewer.previousPage(); $('next').onclick = () => viewer.nextPage()
  $('out').onclick = () => viewer.decreaseScale(); $('in').onclick = () => viewer.increaseScale()
  $('fit').onclick = () => { viewer.currentScaleValue = 'page-width' }
  const open = () => { $('search').hidden = false; $('query').focus(); $('query').select() }
  const close = () => { $('search').hidden = true; events.dispatch('findbarclose', { source: window }); $('container').focus() }
  const search = (type = '', findPrevious = false) => events.dispatch('find', {
    source: window, type, query: $('query').value, highlightAll: true, caseSensitive: false,
    entireWord: false, matchDiacritics: false, findPrevious,
  })
  if (/Mac/.test(navigator.platform)) $('find').title = 'Find in document (Cmd+F)'
  $('find').onclick = open; $('dismiss').onclick = close; $('query').oninput = () => search()
  $('forward').onclick = () => search('again'); $('back').onclick = () => search('again', true)
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); open() }
    else if (!$('search').hidden && e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.target === $('query') && e.key === 'Enter') { e.preventDefault(); search('again', e.shiftKey) }
  })
  port.onmessage = e => { if (e.data === 'find') open() }
}

window.addEventListener('message', async function init(event) {
  if (event.source !== parent || !event.ports[0] || !['preview', 'open'].includes(event.data?.action)) return
  window.removeEventListener('message', init)
  const port = event.ports[0], { bytes, name, action } = event.data
  try {
    const doc = await getDocument({ data: bytes, cMapUrl: url('cmaps/'), cMapPacked: true, standardFontDataUrl: url('standard_fonts/'),
      wasmUrl: url('wasm/'), iccUrl: url('iccs/'), useWorkerFetch: true, useSystemFonts: true, enableXfa: false }).promise
    if (action === 'preview') { port.postMessage(await preview(doc, name)); await doc.destroy() }
    else { display(doc, name, port); port.postMessage({ ready: true }) }
  } catch (error) {
    const message = error.name === 'PasswordException' ? 'Password-protected PDFs are not supported.' : 'Could not open PDF: ' + error.message
    $('status').hidden = false; $('status').textContent = message; port.postMessage({ error: message })
  }
})

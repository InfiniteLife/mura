import { session, WebContentsView, type BrowserWindow } from 'electron'
import { object, validateGenerationSettings, type SavedWorkflow } from '../../shared/generation'
import { inspectWorkflow } from './comfyui'

// Use the same serializer as ComfyUI's Export (API). No executable code or URL
// is supplied by the renderer, and the workflow editor gets no desktop bridge.
const captureActiveWorkflow = `(async () => {
  const app = window.app
  if (typeof app?.graphToPrompt !== 'function') return { error: 'The workflow editor is not ready. Open a workflow and try again.' }
  try {
    const store = app.extensionManager?.workflow, active = store?.activeWorkflow
    const { output } = await app.graphToPrompt()
    if (active !== store?.activeWorkflow) return { error: 'The active workflow changed. Click Use on board again.' }
    if (!output || !Object.keys(output).length) return { error: 'This workflow contains no executable nodes.' }
    const json = JSON.stringify(output)
    if (json.length > 4 * 1024 * 1024) return { error: 'Workflow exceeds the 4 MiB limit.' }
    return { name: String(active?.filename || 'ComfyUI workflow').slice(0, 100), json }
  } catch (error) { return { error: 'Could not read the current workflow: ' + String(error).slice(0, 300) } }
})()`

/** Local workflows run in their own top-level page, without Mura's desktop bridge. */
export class ComfyEditor {
  private view?: WebContentsView
  private origin = ''
  private loading?: Promise<void>
  private top: number | null = null
  get isOpen() { return !!this.view }

  constructor(private window: BrowserWindow) {
    window.on('resize', () => this.layout())
    window.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
      if (main && !inPlace) this.close()
    })
    window.once('closed', () => this.close())
  }

  async open(address: string) {
    const origin = validateGenerationSettings({ codexPath: '', comfyUrl: address }).comfyUrl
    if (this.view && origin !== this.origin) throw new Error('Close the current ComfyUI tab before opening a different server.')
    if (!this.view) {
      const isolated = session.fromPartition('persist:mura-comfy-editor')
      isolated.setPermissionRequestHandler((_contents, _permission, reply) => reply(false))
      isolated.setPermissionCheckHandler(() => false)
      const view = new WebContentsView({ webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
      this.view = view; this.origin = origin
      view.setBackgroundColor('#202124')
      view.setVisible(false)
      this.window.contentView.addChildView(view)
      const page = view.webContents
      page.setWindowOpenHandler(() => ({ action: 'deny' }))
      const restrict = (event: { url: string; isMainFrame: boolean; preventDefault(): void }) => {
        if (event.isMainFrame && URL.parse(event.url)?.origin !== origin) event.preventDefault()
      }
      page.on('will-frame-navigate', restrict)
      page.on('will-redirect', restrict)
      page.on('will-attach-webview', event => event.preventDefault())
      page.on('render-process-gone', () => {
        if (this.view !== view || this.window.isDestroyed()) return
        this.close()
        this.window.webContents.send('mura:comfy-editor-state', 'The ComfyUI tab stopped responding. Open it again to reconnect.')
      })
      this.loading = page.loadURL(origin).catch(error => {
        if (this.view === view) this.close()
        throw new Error('Could not open the ComfyUI editor: ' + error.message)
      })
    }
    const opened = this.view
    await this.loading
    if (this.view === opened && !this.window.isDestroyed()) this.window.webContents.send('mura:comfy-editor-state', null)
  }

  showBelow(top: number | null) {
    if (top !== null && (!Number.isFinite(top) || top < 0)) throw new Error('Invalid tab position.')
    const focus = this.top === null && top !== null
    this.top = top
    this.layout()
    if (focus && this.window.isFocused()) this.view?.webContents.focus()
  }

  async captureWorkflow(address: string): Promise<SavedWorkflow> {
    const view = this.view
    if (!view || !view.getVisible() || this.origin !== address || URL.parse(view.webContents.getURL())?.origin !== address) {
      throw new Error('Open the configured ComfyUI editor tab before using its workflow.')
    }
    const snapshot: unknown = await view.webContents.executeJavaScript(captureActiveWorkflow)
    if (object(snapshot) && typeof snapshot.error === 'string') throw new Error(snapshot.error.slice(0, 500))
    if (!object(snapshot) || typeof snapshot.json !== 'string' || snapshot.json.length > 4 * 1024 * 1024 ||
      typeof snapshot.name !== 'string' || snapshot.name.length > 100) throw new Error('ComfyUI returned an invalid workflow snapshot.')
    const { graph, name } = await inspectWorkflow(address, JSON.parse(snapshot.json), snapshot.name.trim() || 'ComfyUI workflow')
    if (this.view !== view) throw new Error('The workflow editor was closed. No node was added.')
    // Unmapped inputs keep their exact editor values until the user chooses board inputs.
    return { graph, name, imageInputs: [] }
  }

  private layout() {
    if (!this.view || this.window.isDestroyed()) return
    if (this.top === null) { this.view.setVisible(false); return }
    const [width, height] = this.window.getContentSize()
    const y = Math.min(height, Math.ceil(Math.max(42, this.top) * this.window.webContents.getZoomFactor()))
    this.view.setBounds({ x: 0, y, width, height: height - y })
    this.view.setVisible(y < height)
  }

  close() {
    const view = this.view
    this.view = undefined; this.loading = undefined; this.origin = ''; this.top = null
    if (!view) return
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) view.webContents.close()
  }
}

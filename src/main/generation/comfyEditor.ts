import { session, WebContentsView, type BrowserWindow } from 'electron'
import { validateGenerationSettings } from '../../shared/generation'

/** Local workflows run in their own top-level page, without Mura's desktop bridge. */
export class ComfyEditor {
  private view?: WebContentsView
  private origin = ''
  private loading?: Promise<void>
  private top: number | null = null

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

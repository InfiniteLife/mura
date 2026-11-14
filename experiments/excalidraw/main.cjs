const { app, BrowserWindow, session } = require('electron')
const { join } = require('node:path')
const origin = 'http://127.0.0.1:3002'
const allowed = url => {
  try { const u = new URL(url); return u.origin === origin && u.pathname === '/' }
  catch { return false }
}
app.setName('Mura Excalidraw Trial')
app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), app.commandLine.hasSwitch('renderer-patch') ? 'Mura-Excalidraw-Renderer-Trial' : 'Mura-Excalidraw-Trial'))
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440, height: 950, backgroundColor: '#19191d', autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
  })
  const permission = (contents, kind, details) => contents === win.webContents &&
    details.isMainFrame && allowed(details.requestingUrl) &&
    ['clipboard-read', 'clipboard-sanitized-write'].includes(kind)
  session.defaultSession.setPermissionCheckHandler((wc, kind, _origin, details) => permission(wc, kind, details))
  session.defaultSession.setPermissionRequestHandler((wc, kind, callback, details) => callback(permission(wc, kind, details)))
  win.setMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => { if (!allowed(url)) event.preventDefault() })
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  await win.loadURL(`${origin}/${app.commandLine.hasSwitch('stock') ? '?stock' : ''}`)
}).catch(error => { console.error(error); app.exit(1) })
app.on('window-all-closed', () => app.quit())

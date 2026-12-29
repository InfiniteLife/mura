import { app, BrowserWindow, dialog, ipcMain, protocol, screen, session } from 'electron'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isAllowedNavigation } from './windowPolicy'
import { registerProjectIpc } from './projectIpc'
import { originalScheme } from './projectOriginals'
import { registerImageClipboardIpc } from './imageClipboard'
import { readerScheme, readerOrigin } from '../shared/pdfReader'
import { serveReader } from './pdfReaderProtocol'
import { setMacMenu } from './macMenu'
import { muraAppId, windowsLaunch } from '../../scripts/windows-launch.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const legacy = process.env.MURA_LEGACY_BOARD === '1'
const appId = app.isPackaged ? 'InfiniteLife.Mura.Preview' : muraAppId
const hiddenCheck = app.commandLine.hasSwitch('verify-board') && !app.commandLine.hasSwitch('verify-visible')
if (!legacy) protocol.registerSchemesAsPrivileged([{ scheme: originalScheme,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: readerScheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])
// The menu bar shows the bundle's name, so its commands should say the same.
app.setName(process.platform === 'darwin' && app.isPackaged ? 'Mura Preview' : 'Mura')
if (process.platform === 'win32') app.setAppUserModelId(appId)
app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') ||
  join(app.getPath('appData'), app.isPackaged ? 'Mura Preview' : legacy ? 'Mura-Development' : 'Mura-Excalidraw-Development'))

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let window: BrowserWindow | null = null
  app.on('second-instance', () => {
    if (hiddenCheck) return
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })

  app.whenReady().then(async () => {
    let appUrl = (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) ||
      pathToFileURL(join(here, '../renderer/index.html')).href
    if (!legacy && app.commandLine.hasSwitch('verify-board')) {
      const url = new URL(appUrl); url.searchParams.set('verify', '1'); appUrl = url.href
    }
    const allowClipboard = (contents: Electron.WebContents | null, permission: string,
      details: { isMainFrame: boolean; requestingUrl?: string }) => !legacy &&
      contents === window?.webContents && details.isMainFrame &&
      !!details.requestingUrl && isAllowedNavigation(details.requestingUrl, appUrl) &&
      ['clipboard-read', 'clipboard-sanitized-write'].includes(permission)
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => callback(allowClipboard(contents, permission, details)))
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => allowClipboard(contents, permission, details))

    // macOS shrinks a window that is too large for the screen, but after full screen it comes back too large.
    const { width, height } = screen.getPrimaryDisplay().workAreaSize
    window = new BrowserWindow({
      title: 'Mura', width: Math.min(1440, width), height: Math.min(950, height), minWidth: 720, minHeight: 480,
      ...(!legacy && ['win32', 'darwin'].includes(process.platform) && {
        // A Mac keeps its own button colors and uses the height to center them in Mura's bar.
        titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#1c1d20', symbolColor: '#dedbd4', height: 42 },
      }),
      ...(process.platform === 'win32' && { icon: join(app.getAppPath(), 'resources/brand/mura.ico') }),
      backgroundColor: '#19191d', show: false, autoHideMenuBar: true,
      webPreferences: {
        preload: join(here, '../preload/index.cjs'),
        contextIsolation: true, sandbox: true, nodeIntegration: false,
        webSecurity: true, spellcheck: false,
        backgroundThrottling: !hiddenCheck,
      },
    })
    if (process.platform === 'win32' && !legacy) {
      window.setAppDetails(app.isPackaged ? {
        appId, appIconPath: process.execPath, appIconIndex: 0,
        relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Mura Preview',
      } : windowsLaunch(app.getAppPath(), process.env.SystemRoot!, app.commandLine.getSwitchValue('user-data-dir')).appDetails)
    }
    if (process.platform === 'darwin') setMacMenu(window)
    else window.setMenu(null)
    window.once('ready-to-show', () => { if (!hiddenCheck) window?.show() })
    window.on('closed', () => { window = null })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event, url) => {
      if (!isAllowedNavigation(url, appUrl)) event.preventDefault()
    })
    window.webContents.on('will-attach-webview', event => event.preventDefault())
    window.webContents.on('will-frame-navigate', event => {
      if (!event.isMainFrame && event.frame?.url.startsWith(readerOrigin + '/') && !event.url.startsWith(readerOrigin + '/')) event.preventDefault()
    })

    const assertTrusted = (event: Electron.IpcMainInvokeEvent) => {
      if (!window || event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame ||
          !isAllowedNavigation(event.senderFrame.url, appUrl)) {
        throw new Error('Untrusted desktop request')
      }
    }
    ipcMain.handle('mura:get-version', event => { assertTrusted(event); return app.getVersion() })
    if (!legacy) {
      const serveOriginal = await registerProjectIpc(window, app.getPath('userData'), assertTrusted)
      window.webContents.session.protocol.handle(originalScheme, request => serveOriginal(request, appUrl))
      window.webContents.session.protocol.handle(readerScheme, request => serveReader(join(here, '../pdf-reader'), request))
      registerImageClipboardIpc(join(app.getPath('temp'), 'mura-clipboard'), assertTrusted)
    }
    await window.loadURL(appUrl)
  }).catch(error => {
    console.error('Mura startup failed', error)
    if (!hiddenCheck) dialog.showErrorBox('Mura could not start', String(error))
    app.quit()
  })
  app.on('window-all-closed', () => app.quit())
}

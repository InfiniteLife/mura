import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'

const typing = '/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) || !!document.activeElement?.isContentEditable'

// The page sees a shortcut before the menu does, so from the keyboard only a text field is left to serve.
// A command chosen in the menu comes here directly: hand the board the key it already understands.
function edit(label: string, accelerator: string, command: 'undo' | 'redo' | 'selectAll', keyCode: string, shift = false): MenuItemConstructorOptions {
  return { label, accelerator, click: async (_item, window, event) => {
    if (!(window instanceof BrowserWindow)) return
    const page = window.webContents
    if (event.metaKey || await page.executeJavaScript(typing)) page[command]()
    else page.sendInputEvent({ type: 'keyDown', keyCode, modifiers: shift ? ['meta', 'shift'] : ['meta'] })
  } }
}

// Without an Edit menu macOS never delivers copy, paste or undo. Mura's own commands stay in the window.
export function setMacMenu(window: BrowserWindow) {
  // The search on a board or in a PDF would take the shortcut for full screen before the menu sees it.
  window.webContents.on('before-input-event', (event, { type, control, meta, alt, shift, key, isAutoRepeat }) => {
    if (type !== 'keyDown' || !control || !meta || alt || shift || key.toLowerCase() !== 'f') return
    event.preventDefault()
    if (!isAutoRepeat) window.setFullScreen(!window.isFullScreen())
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'fileMenu' },
    { label: 'Edit', submenu: [
      edit('Undo', 'Cmd+Z', 'undo', 'Z'), edit('Redo', 'Shift+Cmd+Z', 'redo', 'Z', true), { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, edit('Select All', 'Cmd+A', 'selectAll', 'A'),
    ] },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]))
}

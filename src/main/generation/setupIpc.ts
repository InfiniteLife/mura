import { dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { ComfyLocations } from './installations'
import { ComfyInstaller } from './comfyInstaller'
import { setupSources } from './setupManifest'

export function registerComfySetupIpc(window: BrowserWindow, locations: ComfyLocations, assertTrusted: (event: IpcMainInvokeEvent) => void) {
  const installer = new ComfyInstaller(locations, state => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('mura:comfy-setup', state)
  })
  const handle = (name: string, action: (...args: any[]) => unknown) => ipcMain.handle(`mura:${name}`, (event, ...args) => { assertTrusted(event); return action(...args) })
  handle('get-comfy-setup', () => installer.state)
  handle('choose-comfy-setup', async () => {
    const choice = await dialog.showOpenDialog(window, { title: 'Choose where to install ComfyUI', properties: ['openDirectory', 'createDirectory'] })
    if (choice.canceled || !choice.filePaths[0]) return null
    return installer.prepare(choice.filePaths[0])
  })
  handle('install-comfy-setup', (id: string) => installer.install(id))
  handle('cancel-comfy-setup', () => installer.cancel())
  handle('open-comfy-setup-source', (index: number) => {
    if (!Number.isInteger(index) || !setupSources[index]) throw new Error('Choose one of the listed setup sources.')
    return shell.openExternal(setupSources[index].url)
  })
  return installer
}

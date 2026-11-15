import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/desktop'

const desktop: DesktopApi = {
  getVersion: () => ipcRenderer.invoke('mura:get-version'),
  getCacheSettings: () => ipcRenderer.invoke('mura:get-cache-settings'),
  setCacheSettings: settings => ipcRenderer.invoke('mura:set-cache-settings', settings),
  restoreProject: () => ipcRenderer.invoke('mura:restore-project'),
  createProject: snapshot => ipcRenderer.invoke('mura:create-project', snapshot),
  openProject: () => ipcRenderer.invoke('mura:open-project'),
  switchBoard: (token, id, knownAssets) => ipcRenderer.invoke('mura:switch-board', token, id, knownAssets),
  editProject: (token, change) => ipcRenderer.invoke('mura:edit-project', token, change),
  saveProject: (token, snapshot) => ipcRenderer.invoke('mura:save-project', token, snapshot),
  confirmDiscard: reason => ipcRenderer.invoke('mura:confirm-discard', reason),
  onCloseRequested: callback => {
    const listener = () => callback()
    ipcRenderer.on('mura:close-requested', listener)
    const ready = (value: boolean) => { void ipcRenderer.invoke('mura:close-handler-ready', value).catch(error => console.error('Could not register editor close state:', error)) }
    ready(true)
    return () => { ipcRenderer.removeListener('mura:close-requested', listener); ready(false) }
  },
  finishClose: close => ipcRenderer.invoke('mura:finish-close', close),
}
contextBridge.exposeInMainWorld('desktop', desktop)

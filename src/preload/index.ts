import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/desktop'

const desktop: DesktopApi = {
  getVersion: () => ipcRenderer.invoke('mura:get-version'),
  copyImageFiles: selection => ipcRenderer.invoke('mura:copy-image-files', selection),
  getCacheSettings: () => ipcRenderer.invoke('mura:get-cache-settings'),
  setCacheSettings: settings => ipcRenderer.invoke('mura:set-cache-settings', settings),
  getGenerationSettings: () => ipcRenderer.invoke('mura:get-generation-settings'),
  setGenerationSettings: settings => ipcRenderer.invoke('mura:set-generation-settings', settings),
  startLocalComfy: () => ipcRenderer.invoke('mura:start-local-comfy'),
  listComfyInstallations: () => ipcRenderer.invoke('mura:list-comfy-installations'),
  chooseComfyInstallation: () => ipcRenderer.invoke('mura:choose-comfy-installation'),
  getComfyStatus: () => ipcRenderer.invoke('mura:get-comfy-status'),
  openComfyUI: () => ipcRenderer.invoke('mura:open-comfy-ui'),
  showComfyEditor: top => ipcRenderer.invoke('mura:show-comfy-editor', top),
  closeComfyEditor: () => ipcRenderer.invoke('mura:close-comfy-editor'),
  captureComfyWorkflow: () => ipcRenderer.invoke('mura:capture-comfy-workflow'),
  onComfyEditorState: callback => {
    const listener = (_event: Electron.IpcRendererEvent, error: string | null) => callback(error)
    ipcRenderer.on('mura:comfy-editor-state', listener)
    return () => ipcRenderer.removeListener('mura:comfy-editor-state', listener)
  },
  unloadComfyModels: () => ipcRenderer.invoke('mura:unload-comfy-models'),
  getComfySetup: () => ipcRenderer.invoke('mura:get-comfy-setup'),
  chooseComfySetup: () => ipcRenderer.invoke('mura:choose-comfy-setup'),
  installComfySetup: id => ipcRenderer.invoke('mura:install-comfy-setup', id),
  cancelComfySetup: () => ipcRenderer.invoke('mura:cancel-comfy-setup'),
  openComfySetupSource: index => ipcRenderer.invoke('mura:open-comfy-setup-source', index),
  onComfySetupChanged: callback => {
    const listener = (_event: Electron.IpcRendererEvent, state: Parameters<typeof callback>[0]) => callback(state)
    ipcRenderer.on('mura:comfy-setup', listener)
    return () => ipcRenderer.removeListener('mura:comfy-setup', listener)
  },
  onComfyStatusChanged: callback => {
    const listener = (_event: Electron.IpcRendererEvent, status: Parameters<typeof callback>[0]) => callback(status)
    ipcRenderer.on('mura:comfy-status', listener)
    return () => ipcRenderer.removeListener('mura:comfy-status', listener)
  },
  startGeneration: (token, request) => ipcRenderer.invoke('mura:start-generation', token, request),
  chooseCodexExecutable: () => ipcRenderer.invoke('mura:choose-codex-executable'),
  listGenerations: token => ipcRenderer.invoke('mura:list-generations', token),
  cancelGeneration: (token, jobId) => ipcRenderer.invoke('mura:cancel-generation', token, jobId),
  readGenerationOutput: (token, jobId, outputId) => ipcRenderer.invoke('mura:read-generation-output', token, jobId, outputId),
  acknowledgeGeneration: (token, jobId) => ipcRenderer.invoke('mura:acknowledge-generation', token, jobId),
  chooseGenerationWorkflow: () => ipcRenderer.invoke('mura:choose-generation-workflow'),
  listGenerationWorkflows: () => ipcRenderer.invoke('mura:list-generation-workflows'),
  loadGenerationWorkflow: id => ipcRenderer.invoke('mura:load-generation-workflow', id),
  saveGenerationWorkflow: (name, workflow, id) => ipcRenderer.invoke('mura:save-generation-workflow', name, workflow, id),
  inspectGenerationWorkflow: (graph, name) => ipcRenderer.invoke('mura:inspect-generation-workflow', graph, name),
  onGenerationChanged: callback => {
    const listener = () => callback()
    ipcRenderer.on('mura:generation-changed', listener)
    return () => ipcRenderer.removeListener('mura:generation-changed', listener)
  },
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

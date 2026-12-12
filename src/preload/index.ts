import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { DesktopApi } from '../shared/desktop'

// A native drop grants one file. Renderer JS cannot manufacture a filesystem path.
let meshDrop: { path: string; time: number } | undefined
window.addEventListener('drop', event => {
  meshDrop = undefined
  const files = event.dataTransfer?.files
  if (event.isTrusted && files?.length === 1 && /\.(blend|glb)$/i.test(files[0].name)) {
    const path = webUtils.getPathForFile(files[0])
    if (path) meshDrop = { path, time: Date.now() }
  }
}, true)
const desktop: DesktopApi = {
  mcp: {
    settings: (token, mode) => ipcRenderer.invoke('mura:mcp-settings', token, mode),
    valid: id => ipcRenderer.invoke('mura:mcp-valid', id),
    reply: (id, reply) => ipcRenderer.invoke('mura:mcp-reply', id, reply),
    onRequest: callback => {
      const listener = (_event: Electron.IpcRendererEvent, request: Parameters<typeof callback>[0]) => callback(request)
      ipcRenderer.on('mura:mcp-request', listener)
      return () => ipcRenderer.removeListener('mura:mcp-request', listener)
    },
  },
  pdf: {
    store: (token, bytes) => ipcRenderer.invoke('mura:store-pdf', token, bytes),
    read: (token, hash) => ipcRenderer.invoke('mura:read-pdf', token, hash),
    check: (token, hash) => ipcRenderer.invoke('mura:check-pdf', token, hash),
  },
  tripo: {
    studioLookup:(tool,args,save)=>ipcRenderer.invoke('mura:tripo-studio-lookup',tool,args,save),
    studioUploadFile:kind=>ipcRenderer.invoke('mura:tripo-studio-upload-file',kind),
    studioStatus: () => ipcRenderer.invoke('mura:tripo-studio-status'),
    studioConnect: () => ipcRenderer.invoke('mura:tripo-studio-connect'),
    studioDisconnect: () => ipcRenderer.invoke('mura:tripo-studio-disconnect'),
    credentials: () => ipcRenderer.invoke('mura:tripo-credentials'),
    saveKey: key => ipcRenderer.invoke('mura:tripo-save-key',key),
    clearKey: () => ipcRenderer.invoke('mura:tripo-clear-key'),
    list: token => ipcRenderer.invoke('mura:tripo-list',token),
    start: (token,id) => ipcRenderer.invoke('mura:tripo-start',token,id),
    resume: (token,id) => ipcRenderer.invoke('mura:tripo-resume',token,id),
    stop: (token,id) => ipcRenderer.invoke('mura:tripo-stop',token,id),
    image: (token,id,output) => ipcRenderer.invoke('mura:tripo-image',token,id,output),
    mesh: (token,id,output) => ipcRenderer.invoke('mura:tripo-mesh',token,id,output),
    export: (token,id,output) => ipcRenderer.invoke('mura:tripo-export',token,id,output),
    onChanged: callback => {
      const listener = () => callback()
      ipcRenderer.on('mura:tripo-changed',listener)
      return () => { ipcRenderer.removeListener('mura:tripo-changed',listener) }
    },
  },
  mesh: {
    pick: token => ipcRenderer.invoke('mura:mesh-pick', token),
    pickEditedGlb: token => ipcRenderer.invoke('mura:mesh-pick-edited-glb', token),
    openTripoStudio: (token, sourceId, url) => ipcRenderer.invoke('mura:mesh-open-tripo-studio', token, sourceId, url),
    takeDrop: token => { const drop = meshDrop; meshDrop = undefined; return drop && Date.now() - drop.time < 10_000
      ? ipcRenderer.invoke('mura:mesh-drop', token, drop.path) : Promise.resolve(null) },
    prepareImport: (token, id) => ipcRenderer.invoke('mura:mesh-prepare-import', token, id),
    finishImport: (token, id, policy, revision) => ipcRenderer.invoke('mura:mesh-finish-import', token, id, policy, revision),
    inspect: (token, id, requestId, interactive) => ipcRenderer.invoke('mura:mesh-inspect', token, id, requestId, interactive),
    cancelInspect: (token, requestId) => ipcRenderer.invoke('mura:mesh-cancel-inspect', token, requestId),
    acknowledge: (token, id, rev) => ipcRenderer.invoke('mura:mesh-ack', token, id, rev),
    index: token => ipcRenderer.invoke('mura:mesh-index', token),
    check: (token, cards) => ipcRenderer.invoke('mura:mesh-check', token, cards),
    policy: (token, id, p) => ipcRenderer.invoke('mura:mesh-policy', token, id, p),
    locate: (token, id) => ipcRenderer.invoke('mura:mesh-locate', token, id),
    mode: (token, mode) => ipcRenderer.invoke('mura:mesh-mode', token, mode),
  },
  getVersion: () => ipcRenderer.invoke('mura:get-version'),
  copyImageFiles: selection => ipcRenderer.invoke('mura:copy-image-files', selection),
  copyFileLocation: (token, kind, id, format) => ipcRenderer.invoke('mura:copy-file-location', token, kind, id, format),
  getCacheSettings: () => ipcRenderer.invoke('mura:get-cache-settings'),
  setCacheSettings: settings => ipcRenderer.invoke('mura:set-cache-settings', settings),
  getToolSettings: () => ipcRenderer.invoke('mura:get-tool-settings'),
  setToolSettings: settings => ipcRenderer.invoke('mura:set-tool-settings', settings),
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
  createProject: (snapshot, token) => ipcRenderer.invoke('mura:create-project', snapshot, token),
  openProject: () => ipcRenderer.invoke('mura:open-project'),
  pollBoardFeed: (token, stamp) => ipcRenderer.invoke('mura:board-feed', token, stamp),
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

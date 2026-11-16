import { beforeEach, expect, test, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { registerProjectIpc } from '../src/main/projectIpc'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>(), message: vi.fn() }))
vi.mock('../src/main/generation/ipc', () => ({ registerGenerationIpc: () => ({ shutdown: async () => {} }) }))
vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, handler: (...args: any[]) => any) => ipc.handlers.set(name, handler) },
  dialog: { showMessageBox: ipc.message },
}))
beforeEach(() => { ipc.handlers.clear(); ipc.message.mockReset(); ipc.message.mockResolvedValue({ response: 0 }) })
function fixture() {
  const window = Object.assign(new EventEmitter(), { webContents: Object.assign(new EventEmitter(), { send: vi.fn() }), close: vi.fn() })
  const request = () => { const event = { preventDefault: vi.fn() }; window.emit('close', event); return event }
  window.close.mockImplementation(request)
  registerProjectIpc(window as unknown as BrowserWindow, 'unused-profile', () => {})
  const invoke = (name: string, ...args: unknown[]) => ipc.handlers.get(`mura:${name}`)?.({}, ...args)
  return { window, request, invoke }
}

test('unavailable renderer can keep open or explicitly close without an acknowledgement deadlock', async () => {
  const { window, request } = fixture()
  expect(request().preventDefault).toHaveBeenCalled()
  await vi.waitFor(() => expect(ipc.message).toHaveBeenCalledTimes(1))
  expect(window.close).not.toHaveBeenCalled()
  ipc.message.mockResolvedValue({ response: 1 }); request()
  await vi.waitFor(() => expect(window.close).toHaveBeenCalledTimes(1))
  expect(window.close.mock.results[0].value.preventDefault).not.toHaveBeenCalled()
})

test('a renderer crash releases a pending close into native confirmation', async () => {
  const { window, request, invoke } = fixture()
  await invoke('close-handler-ready', true)
  request(); expect(window.webContents.send).toHaveBeenCalledTimes(1)
  expect(ipc.message).not.toHaveBeenCalled()
  window.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  await vi.waitFor(() => expect(ipc.message).toHaveBeenCalledTimes(1))
  ipc.message.mockResolvedValue({ response: 1 }); request()
  await vi.waitFor(() => expect(window.close).toHaveBeenCalledTimes(1))
})

test('unsubscribing the editor close handler uses native confirmation on subsequent close', async () => {
  const { request, invoke } = fixture()
  await invoke('close-handler-ready', true); await invoke('close-handler-ready', false)
  request(); await vi.waitFor(() => expect(ipc.message).toHaveBeenCalledTimes(1))
})

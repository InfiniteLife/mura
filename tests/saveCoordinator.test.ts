import { afterEach, expect, test, vi } from 'vitest'
import { SaveCoordinator } from '../src/board/saveCoordinator'
afterEach(() => vi.useRealTimers())

test('autosave coalesces edits and a delayed save does not mark newer edits saved', async () => {
  vi.useFakeTimers()
  let value = 0, release!: () => void
  const written: number[] = []
  const queue = new SaveCoordinator(() => value, async data => {
    written.push(data)
    if (data === 2) await new Promise<void>(resolve => { release = resolve })
  }, () => {})
  value = 1; queue.changed(); value = 2; queue.changed()
  await vi.advanceTimersByTimeAsync(800)
  expect(written).toEqual([2])
  value = 3; queue.changed(); release()
  await Promise.resolve(); await Promise.resolve()
  expect(queue.dirty).toBe(true)
  await queue.flush()
  expect(written).toEqual([2, 3]); expect(queue.dirty).toBe(false)
  queue.dispose()
})

test('failed saves remain dirty and can be retried explicitly', async () => {
  let fail = true, saved = 0
  const queue = new SaveCoordinator(() => 'board', async () => {
    if (fail) throw new Error('disk full')
    saved++
  }, () => {})
  queue.changed()
  await expect(queue.flush()).rejects.toThrow('disk full')
  expect(queue.dirty).toBe(true)
  fail = false; await queue.flush()
  expect(saved).toBe(1); expect(queue.dirty).toBe(false)
  queue.dispose()
})

test('reports a snapshot that cannot collect its referenced originals', async () => {
  const status = vi.fn(), write = vi.fn()
  const queue = new SaveCoordinator(() => { throw new Error('Missing archived image') }, write, status)
  queue.changed()
  await expect(queue.flush()).rejects.toThrow('Missing archived image')
  expect(write).not.toHaveBeenCalled()
  expect(status).toHaveBeenLastCalledWith('Save failed', expect.stringContaining('Missing archived image'))
  expect(queue.dirty).toBe(true)
  queue.dispose()
})

test('an edit during a slow write is eventually autosaved without another gesture', async () => {
  vi.useFakeTimers()
  let value = 1, release!: () => void
  const written: number[] = []
  const queue = new SaveCoordinator(() => value, async data => {
    written.push(data)
    if (data === 1) await new Promise<void>(resolve => { release = resolve })
  }, () => {})
  queue.changed(); await vi.advanceTimersByTimeAsync(800)
  value = 2; queue.changed(); await vi.advanceTimersByTimeAsync(1000)
  release(); await vi.advanceTimersByTimeAsync(1000)
  expect(written).toEqual([1, 2]); expect(queue.dirty).toBe(false)
  queue.dispose()
})

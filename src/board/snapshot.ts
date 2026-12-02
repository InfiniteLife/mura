import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'

export interface Snapshot {
  annotations?: import('../shared/project').AnnotationLayer[]
  elements: ReturnType<ExcalidrawImperativeAPI['getSceneElements']>
  files: ReturnType<ExcalidrawImperativeAPI['getFiles']>
  appState: Partial<Pick<AppState, 'scrollX' | 'scrollY' | 'zoom' | 'theme' | 'viewBackgroundColor'>>
}

// Same explicit disposable snapshot as the trial, isolated by the desktop profile.
// This is not the future project format, autosave, or a migration path.
export async function snapshotStore(value?: Snapshot): Promise<Snapshot | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mura-excalidraw-trial', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('snapshot')
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Snapshot database is blocked by another window. Close the other window and reopen Mura.'))
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshot', value === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('snapshot')
      const request = value === undefined ? store.get('board') : store.put(value, 'board')
      tx.oncomplete = () => {
        if (value !== undefined || request.result === undefined) { resolve(undefined); return }
        const saved = request.result as Snapshot
        if (!saved || !Array.isArray(saved.elements) || !saved.files || !saved.appState) {
          reject(new Error('Unreadable snapshot. Existing data has not been replaced.')); return
        }
        resolve(saved)
      }
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('Snapshot transaction failed'))
    })
  } finally { db.close() }
}

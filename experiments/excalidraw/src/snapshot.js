// Disposable trial data only. This is not Mura's project format or autosave system.
export async function snapshotStore(value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('mura-excalidraw-trial', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('snapshot')
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshot', value === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('snapshot')
      const request = value === undefined ? store.get('board') : store.put(value, 'board')
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('Snapshot transaction failed'))
    })
  } finally { db.close() }
}

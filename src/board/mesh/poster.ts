import type { MeshCard } from '../../shared/mesh'

export async function makeMeshPoster(bytes: Uint8Array, marker: Pick<MeshCard,'camera'|'shading'>, signal: AbortSignal) {
  const { openMeshViewer } = await import('./viewer')
  signal.throwIfAborted()
  const host = document.createElement('div')
  host.className = 'mesh-poster-stage'
  document.body.append(host)
  try {
    const viewer = await openMeshViewer(host, bytes, marker, signal)
    try { return viewer.capturePoster() } finally { viewer.dispose() }
  } finally { host.remove() }
}

import { meshCard, meshId } from './mesh'
import { tripoMarker } from './tripo'

const studioOrigin = 'https://studio.tripo3d.ai'
const modelWorkspace = /^\/workspace\/generate\/(?:[a-z\d]+(?:-[a-z\d]+)*-)?[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\/?$/i

// Accept the address the artist copied, not an API task ID or public model overview.
export function tripoEditorUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 512) return null
  const address = value.trim()
  try {
    const url = new URL(address)
    if (url.origin !== studioOrigin || address !== studioOrigin + url.pathname || !modelWorkspace.test(url.pathname)) return null
    return url.href
  } catch { return null }
}

export interface TripoMeshOrigin {
  originalSourceId: string
  taskId: string
  runId: string
  outputId: string
  generatorId?: string
  taskType?: string
  model?: string
}
export interface TripoMeshResult { origin: TripoMeshOrigin; edited: boolean; editorUrl: string | null; invalidLink: boolean }
const tag = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 256
export function tripoMeshResult(item: { type?: string; customData?: unknown }): TripoMeshResult | undefined {
  const mesh = meshCard(item)
  if (item.type !== 'image' || !mesh || !meshId(mesh.sourceId)) return
  const data = item.customData as { muraTripoMeshVersion?: Partial<TripoMeshOrigin>; muraTripoStudioUrl?: unknown }
  const version = data.muraTripoMeshVersion, output = tripoMarker(item)
  const provenance: Partial<TripoMeshOrigin> | undefined = version ?? output
  if (!provenance || !tag(provenance.taskId) || !tag(provenance.runId) || !tag(provenance.outputId)) return
  if (version ? !meshId(version.originalSourceId) : output?.kind && output.kind !== 'mesh') return
  const { taskId, runId, outputId, generatorId, taskType, model } = provenance
  const editorUrl = tripoEditorUrl(data.muraTripoStudioUrl)
  return { edited: !!version, editorUrl, invalidLink: data.muraTripoStudioUrl != null && !editorUrl,
    origin: { originalSourceId: version?.originalSourceId ?? mesh.sourceId, taskId, runId, outputId,
      ...tag(generatorId) && { generatorId }, ...tag(taskType) && { taskType }, ...tag(model) && { model } } }
}

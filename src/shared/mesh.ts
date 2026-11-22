export type MeshMode = 'link' | 'copy'
export type MeshPolicy = MeshMode | 'follow'
export type MeshCamera = { eye: [number, number, number]; target: [number, number, number] }
export type MeshCard = { sourceId: string; posterRevision: string; camera?: MeshCamera; shading: 'clay' | 'material' }
export type MeshSource = { id: string; name: string; kind: 'blend' | 'glb'; policy: MeshPolicy; location: MeshMode; hash: string }
export type MeshIndex = { version: 1; mode: MeshMode; sources: Record<string, MeshSource> }
export type MeshPrepared = { source: MeshSource; revision: string; glb: Uint8Array; portable: boolean }
export type MeshCandidate = { id: string; name: string }
export type MeshStatus = 'current' | 'changed' | 'missing'
export interface MeshApi {
  pick(token: string): Promise<MeshCandidate | null>
  pickEditedGlb(token: string): Promise<MeshCandidate | null>
  openTripoStudio(token: string, sourceId: string, attachedUrl: string): Promise<void>
  takeDrop(token: string): Promise<MeshCandidate | null>
  prepareImport(token: string, candidateId: string): Promise<Pick<MeshPrepared, 'revision'|'glb'>>
  finishImport(token: string, candidateId: string, policy: MeshPolicy, revision: string): Promise<MeshSource>
  inspect(token: string, id: string, requestId: string, interactive?: boolean): Promise<MeshPrepared>
  cancelInspect(token: string, requestId: string): Promise<void>
  acknowledge(token: string, id: string, revision: string): Promise<void>
  index(token: string): Promise<MeshIndex>
  check(token: string, cards: { id: string; revision: string }[]): Promise<MeshStatus[]>
  policy(token: string, id: string, policy: MeshPolicy): Promise<void>
  locate(token: string, id: string): Promise<void>
  mode(token: string, mode: MeshMode): Promise<void>
}
export const meshId = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v)
export const meshHash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
export const meshPolicy = (p: unknown): p is MeshPolicy => p === 'link' || p === 'copy' || p === 'follow'
export function meshCard(element: { customData?: unknown; type?: string }): MeshCard | undefined {
  const data = element.customData as { muraMesh?: MeshCard } | undefined
  return data?.muraMesh
}
export function validateMeshCard(element: { customData?: unknown; type?: string }) {
  const data = element.customData
  if (!data || typeof data !== 'object' || !('muraMesh' in data)) return
  const m = meshCard(element)
  if (!m || element.type !== 'image' || !meshId(m.sourceId) || !meshHash(m.posterRevision) || !['material','clay'].includes(m.shading)) throw new Error('Invalid mesh card')
  if (m.camera !== undefined) {
    const valid = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
    if (!m.camera || !valid(m.camera.eye) || !valid(m.camera.target) || m.camera.eye.every((v, i) => v === m.camera!.target[i])) throw new Error('Invalid mesh camera')
  }
}

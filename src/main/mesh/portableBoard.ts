import { join } from 'node:path'
import { type MeshCard, type MeshIndex, type MeshSource } from '../../shared/mesh'
import { MeshSources, copyOriginal, fileDigest } from './sources'
import { atomicWrite } from '../projectStore'
import { stableJSON } from '../projectFormat'

export async function copyBoardMeshes(store: MeshSources, cards: Pick<MeshCard, 'sourceId'|'posterRevision'>[], destination: string, check: (s:MeshSource,path:string)=>Promise<void>) {
  const out:MeshIndex={version:1,mode:'copy',sources:{}}
  const index = await store.index()
  for (const card of cards) {
    if (index.sources[card.sourceId]?.hash !== card.posterRevision) throw new Error('Refresh the stale mesh cards before copying this board.')
  }
  for(const id of new Set(cards.map(card=>card.sourceId))){
    const src=await store.entry(id), path=await store.path(id)
    if(index.sources[id].hash !== src.hash || await fileDigest(path)!==src.hash)throw new Error('Refresh this changed mesh before copying the board: '+src.name)
    await check(src,path);await copyOriginal(destination,path,src)
    out.sources[id]={...src,location:'copy',policy:'follow'}
  }
  await atomicWrite(join(destination,'mesh-sources.json'),stableJSON(out))
}

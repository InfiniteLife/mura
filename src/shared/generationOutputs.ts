import type { SceneElement } from './project'
import { object } from './generation'
import { allBoardImages } from './imageStack'

export function importedGenerationOutputs(elements: readonly SceneElement[], runId: string) {
  const present = new Set<string>()
  for (const image of allBoardImages(elements)) {
    const result = object(image.customData) && image.customData.muraGenerationResult
    if (result?.runId === runId && typeof result.outputId === 'string') present.add(result.outputId)
  }
  return present
}

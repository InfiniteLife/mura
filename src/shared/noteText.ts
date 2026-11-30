import { object } from './generation'
import type { SceneElement } from './project'

// Use the innermost native group, not copied element IDs: Excalidraw remaps it
// when the callout is pasted or duplicated, even inside another group.
export function boundNoteText(live: readonly SceneElement[], note: SceneElement) {
  if (!object(note.customData) || note.customData.muraNote !== 'margin-callout')
    return live.filter(e => e.type === 'text' && e.containerId === note.id).map(e => e.text).join('\n')
  const group = Array.isArray(note.groupIds) && note.groupIds[0]
  const heading = group
    ? live.find(e => e.type === 'rectangle' && Array.isArray(e.groupIds) && e.groupIds[0] === group &&
        object(e.customData) && e.customData.muraNotePart === 'heading') : undefined
  const label = (container: SceneElement) => live.find(e => e.type === 'text' && e.containerId === container.id)
  return [heading && label(heading), label(note)].map(e => e?.originalText ?? e?.text)
    .filter((text): text is string => typeof text === 'string' && !!text.trim()).join('\n')
}

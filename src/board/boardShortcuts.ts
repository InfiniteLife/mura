import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'

export function boardShortcutBlocked(api: ExcalidrawImperativeAPI, target: EventTarget | null) {
  const state = api.getAppState()
  if (state.editingTextElement || state.openDialog || state.openPopup) return true
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input,textarea,select,[role=textbox]'))) return true
  // The SDK labels its always-visible color/font controls as modal dialogs too.
  return Array.from(document.querySelectorAll<HTMLElement>('dialog[open], [role=dialog][aria-modal=true]'))
    .some(e => !e.closest('.excalidraw') && e.checkVisibility())
}

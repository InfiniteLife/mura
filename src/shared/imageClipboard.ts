import type { ImageFile, SceneElement } from './project'

export const imageSelectionClipboardType = 'web application/vnd.mura.images+json'
export interface ImageSelection {
  elements: readonly SceneElement[]
  files: Record<string, ImageFile>
}

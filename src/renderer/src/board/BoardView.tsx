import { getAssetUrlsByImport } from '@tldraw/assets/imports.vite'
import { useState } from 'react'
import { ImageAssetUtil, Tldraw, useEditor, useValue, type Editor, type TLComponents } from 'tldraw'
import { BoardImageShapeUtil } from './BoardImageShapeUtil'

const assetUrls = getAssetUrlsByImport()
const shapeUtils = [BoardImageShapeUtil]
const assetUtils = [ImageAssetUtil.configure({ maxDimension: Infinity })]

const unfinishedImages = (editor: Editor) => editor.getAssets().filter(asset => asset.type === 'image' && !asset.props.src).map(asset => asset.id)

function ImportStatus() {
  const editor = useEditor()
  // An image that was already unfinished when the board opened was interrupted earlier; nothing is importing it now.
  const [interrupted] = useState(() => new Set(unfinishedImages(editor)))
  const pending = useValue('pending image imports', () => unfinishedImages(editor).filter(id => !interrupted.has(id)).length, [editor, interrupted])
  if (!pending) return null
  return <div className="import-status" role="status">
    Finishing image import ({pending}). Keep Mura open until this message disappears.
  </div>
}

const components: TLComponents = {
  InFrontOfTheCanvas: ImportStatus,
  ErrorFallback: ({ error }) => <div className="board-error" role="alert">
    <h2>The board could not be opened safely</h2>
    <p>Mura has not replaced your board. Close the app and check available disk space and folder permissions before trying again.</p>
    <pre>{error instanceof Error ? error.message : String(error)}</pre>
  </div>,
}

export function BoardView() {
  return <Tldraw
    persistenceKey="mura/main-v1"
    sessionId="main"
    assetUrls={assetUrls}
    components={components}
    shapeUtils={shapeUtils}
    assetUtils={assetUtils}
    options={{ maxPages: 1 }}
    onMount={editor => {
      editor.user.updateUserPreferences({ colorScheme: 'dark' })
    }}
  />
}

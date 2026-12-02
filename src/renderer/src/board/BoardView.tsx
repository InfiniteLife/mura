import { getAssetUrlsByImport } from '@tldraw/assets/imports.vite'
import { ImageAssetUtil, Tldraw, type TLComponents } from 'tldraw'
import { BoardImageShapeUtil } from './BoardImageShapeUtil'

const assetUrls = getAssetUrlsByImport()
const shapeUtils = [BoardImageShapeUtil]
const assetUtils = [ImageAssetUtil.configure({ maxDimension: Infinity })]
const components: TLComponents = {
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

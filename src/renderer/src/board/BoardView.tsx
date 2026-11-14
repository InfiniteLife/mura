import { getAssetUrlsByImport } from '@tldraw/assets/imports.vite'
import { Tldraw, type TLComponents } from 'tldraw'

const assetUrls = getAssetUrlsByImport()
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
    options={{ maxPages: 1 }}
    onMount={editor => {
      editor.user.updateUserPreferences({ colorScheme: 'dark' })
    }}
  />
}

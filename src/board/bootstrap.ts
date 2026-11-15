export {}
declare global { interface Window { EXCALIDRAW_ASSET_PATH: string } }
// Font URLs must be local and configured before the editor module is evaluated.
window.EXCALIDRAW_ASSET_PATH = new URL('./excalidraw/', location.href).href
import('./main')

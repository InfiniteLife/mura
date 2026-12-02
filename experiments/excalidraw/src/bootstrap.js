// The SDK registers font faces during module evaluation, before React mounts.
window.EXCALIDRAW_ASSET_PATH = '/node_modules/@excalidraw/excalidraw/dist/prod/'
if (import.meta.env.MODE === 'patched') await import('./rendererPatch.css')
import('./main.jsx')

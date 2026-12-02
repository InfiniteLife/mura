# Excalidraw Feasibility Trial

Date: 2026-11-14. Excalidraw 0.18.1, Electron 45.3.2, Windows, DPR 1.
Status: disposable experiment completed, not an engine selection or production
migration. Existing tldraw source/data and the separate browser demo are unchanged.

Follow-up: the user approved a targeted renderer investigation. Its isolated
[patch and comparison results](2026-11-14-excalidraw-renderer-patch.md) address the
detail/color issues below without altering this default baseline mode.

## Bottom Line

Public APIs handle more than expected: original-preserving image import,
comfortable display sizing, adaptive snapping, and an interactive Three.js embed
all work without modifying Excalidraw source. But this is **not** proof that the
stock renderer meets Mura's image-quality goals. The trial reproduces high-resolution
detail loss, and source inspection identifies imperfect dark-mode color handling.

If Excalidraw remains the candidate, the next decision is whether to maintain a
targeted renderer patch or offer a separate original-quality inspection view.
The latter does not satisfy a strict requirement for full detail directly on the
board. Do not fork merely to implement the importer/grid/embed: those probes
already work through public APIs. Do not build a custom editor yet merely because
these renderer limitations exist.

## Reproduced Results

Run from `D:\dev\mura`: `npm --prefix experiments/excalidraw run check`.
It launches real Electron windows with generated fixtures and temporary profiles;
it is not a headless FPS benchmark. Keyboard/mouse operations are automated with
Playwright. Drop events are synthetic browser DragEvents carrying File objects,
not Explorer shell drags. API calls arrange isolated grid/quality test scenes;
actual pointer drags measure snapping and resizing.

| Check | Result |
| --- | --- |
| Stock two-file drop | Only the first image appears; 3840x2160 becomes 1440x810, with different stored bytes |
| Custom batch import | 3840x2160, 2400x3600, 640x480 PNGs retain SHA-256 and dimensions; maximum displayed edge is 480 screen pixels |
| Batch history | One Ctrl+Z removes the entire batch; Ctrl+Shift+Z restores it |
| Pointer resize | Aspect ratio and asset hashes retained |
| Internal clipboard | Real Ctrl+C/Ctrl+V duplicates an image; Ctrl+C carries scene data, not an image/png representation in this check |
| Copy original PNG | Custom button writes a 3840x2160 PNG to Windows clipboard; verified using Electron's native clipboard reader |
| Paste native PNG | Real Ctrl+V retains 3840x2160 dimensions through our importer |
| Navigation | Space-drag changes camera position; Ctrl-wheel changes zoom |
| Stock grid | Image drag snaps to the same 20 world-unit grid at 25%, 100%, and 400% |
| Custom adaptive grid | The same zooms use 80, 20, and 5 world-unit steps; actual pointer-drag positions match each grid |
| Custom embed | `renderEmbeddable` renders a Three.js WebGL cube; double-click activates it and its Rotate button works |
| Explicit snapshot | Full app close/restart retains scene, image file records, and camera; the SDK normalizes null empty bindings to [] |
| High-resolution detail | Original 6000x4000 PNG survives byte-for-byte, but fine stripes lose fidelity in the renderer at source-pixel viewing scale |

No source files under `node_modules` were patched. The trial uses a small host,
custom importer, scratch IndexedDB snapshot, public SDK calls, and CSS integration.
The Three.js canvas needs `filter: none` to avoid inheriting the SDK's generic
dark-mode canvas filter. An embeddable needs complete restored element defaults,
not just an incomplete skeleton passed to `convertToExcalidrawElements`.

## Zoom-Dependent Grid

Built-in grid spacing does **not** adapt to zoom. The renderer stops drawing minor
lines below 10 screen pixels, while snapping remains on the configured world grid.
Object-alignment snapping has its own zoom-adjusted tolerance; that is a different
feature from changing the grid interval.

The trial's `Adaptive (custom)` choice uses public `onScrollChange` and `updateScene`
to set `gridSize = 20 * 2^round(log2(1 / zoom))`. This keeps spacing near 20 screen
pixels, with discrete powers-of-two changes. Actual drags from (200,200) toward
(233,247) finish at (240,240), (240,240), and (235,245) for 25%, 100%, and 400%.
No image is moved merely by zooming. Grid preference is not part of the scratch save.

Sources: [grid drawing](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/staticScene.ts#L38),
[snapping](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/snapping.ts),
[dragging](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/element/dragElements.ts#L102).

## Rendering Limitations

Excalidraw caps each cached element canvas at **16,777,216 pixels** and 32,767
pixels per axis. Even retaining an original larger than this does not guarantee
that the board will render all its detail. Raising the cap blindly would increase
memory and redraw cost; viewport-aware image drawing or tiling would need separate
design and testing. There is no exposed cache-limit option in the tested SDK.

The quality probe compares identical 1-pixel stripes within a 640x480 image and a
6000x4000 image. Both use integer half-size world geometry at 200% zoom, DPR 1, so
one source pixel maps to one device pixel. It samples 160 pixels from the static
canvas after rendering settles. The small image alternates cleanly between two
red-channel values with mean adjacent contrast 238; the large image has 78 red
levels and mean adjacent contrast about 94.06, with aliasing visible in screenshots.
These are fixture-specific evidence of detail loss, not a general quality score,
not a performance measurement, and not a claim that normal-size images look bad.

Dark mode uses a global canvas filter and an approximate inverse for raster images.
Upstream comments explicitly note that colors are not quite original. We observed
the generic filter also altering the embedded WebGL canvas, corrected with scoped
CSS in this trial. Fixing the board's raster color pipeline is a separate concern;
removing the final canvas filter alone would leave its internal compensation wrong.

Sources: [cache cap](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/renderElement.ts#L138),
[dark-mode image filter](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/renderElement.ts#L64).

## Boundaries And Maintenance

- No source fork, production save format, autosave, migration, cloud sync, tabs,
  GLB loader, animation system, or generation integration was implemented.
- Snapshot uses data URLs in IndexedDB solely for this probe, not a proposed media
  library. The cube's runtime rotation is deliberately not saved.
- PNG byte preservation was measured. JPEG/WebP routes exist but are not exercised
  by these fixtures. SVG and arbitrary file import are not implemented.
- OS clipboard output/input passed. Actual PureRef interoperability and a combined
  Ctrl+C payload containing both scene data and original images remain untested.
- The cube proves an interactive embed, not arbitrary native shapes, full 3D
  preview, off-screen renderer lifecycle, or embedding WebGL into PNG/SVG exports.
- No FPS, frame-pacing, many-image, or many-board performance claims. Keeping
  original data and decoding it is not a resource-management strategy.
- `npm run build` checks bundling; chunks over 500 kB produce warnings. The trial
  is dev-server-only, not an installer or validated offline production bundle.
- Local SDK fonts are configured before module loading. The SDK also registers
  CDN fallback URLs unconditionally. The local-only CSP blocks them and reports
  console warnings; these are recorded, not hidden by permitting external fonts.
- `npm audit` reports 12 affected packages (9 high, 1 moderate, 2 low) in the
  baseline SDK/Mermaid dependency tree. This is not proof of a reachable exploit
  in this fixture trial, nor a security clearance. No force-downgrade was applied.
  Resolve/audit dependencies before production or accepting untrusted documents.

Local generated evidence: `output/playwright/excalidraw/result.json`, import/grid/
embed/reopen screenshots, and `detail-640.png` / `detail-6000.png`. Output and test
profiles are not committed. The verification script regenerates them.

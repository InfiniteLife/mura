# Targeted Excalidraw Renderer Experiment

2026-11-14. User-approved follow-up to the original-image feasibility trial.
Scope: investigate a narrow fix for the reproduced detail loss and dark-mode
color shifts. No production engine selection, board migration, or broad fork.

## Result

The targeted change works for the tested cases. It restores native-pixel detail
in the 6000x4000 PNG and eliminates the measured palette shifts, without raising
the image-cache limit. Both baseline and patched interaction checks complete.

| Evidence | Unpatched | Patched |
| --- | --- | --- |
| 640x480 stripe mean adjacent contrast | 238 | 238 |
| 6000x4000 stripe mean adjacent contrast | 94.06 | 238 |
| Large-image stripe distinct red levels | 78 | 2 (17 and 255, matching source) |
| Maximum screenshot RGB error against independent reference canvas, eight opaque swatches | 175 | 0 |
| Raw canvas opaque swatches | SDK compensating filter applied | Source RGB retained |

These are deterministic fixture measurements, not general visual-quality scores.
Tests ran in Electron 45.3.2 on Windows, Excalidraw 0.18.1, DPR 1. Stripe fixtures
use integer half-size world geometry at 200% zoom: one source pixel per device
pixel. The same original-file hash/dimension checks continue to pass.

The screenshot comparison uses a separate DOM canvas in the same capture as its
control. Directly comparing a screenshot to literal RGB initially detected the
Windows/Chromium display conversion, not just editor behavior. Raw canvas checks
also verify source RGB, so neither CSS post-filtering nor display conversion is
mistaken for a renderer fix.

## What Changed

1. On-screen image elements use the SDK's existing image drawing helper directly
   on the viewport canvas. The helper already understands source crops, rounded
   corners, and pending/error placeholders. The patch applies the existing position,
   rotation, flip, opacity, and crop-edit ghost behavior around it.
2. The static scene uses draw-time theme filtering, as the SDK already does for
   exports. Raster image draws bypass this filter; other content retains theme
   treatment. Only the static canvas loses its final CSS dark filter. Interactive
   controls and the Three.js canvas keep their existing separate handling.
3. The default cached rendering path for non-image shapes remains intact. The
   export path is not replaced. Scene order and frame clipping still come from
   the SDK's static-scene traversal, rather than a separate image overlay.

No extra per-image offscreen canvas, higher canvas limit, new document model,
resource scheduler, or tile-cache system was introduced. The existing decoded
image cache still holds original images; this does not remove their memory cost.
Repeated direct image drawing can have different pan/zoom costs from cached blits.
Those costs were not benchmarked, and this report does not claim a speedup.

Relevant upstream locations:
[renderElement](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/renderElement.ts),
[staticScene](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/staticScene.ts),
[canvas bootstrap](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/helpers.ts).

## Patch Delivery

This experiment does not clone or publish an Excalidraw fork. A Vite plugin loads
the exact installed readable 0.18.1 renderer chunk, verifies SHA-256, parses its
JavaScript syntax tree with Acorn, and applies the focused changes in memory.
It is applied during dependency prebundling as well as bundling. The normal npm
installation remains untouched, so the original trial remains a valid baseline.

The patched build explicitly selects the readable SDK entrypoint, rather than
accidentally compiling the unpatched minified entrypoint. A changed SDK hash is a
hard error requiring review; it never silently falls back to stock rendering.
The runtime marker is checked by automation. Upstream MIT notice is retained in
`experiments/excalidraw/renderer-patch/LICENSE.excalidraw`.

If adopted for production, port this delta into the corresponding TypeScript
sources and maintain a pinned patched SDK build. Do not treat the experimental
bundle-transform mechanism as a completed long-term fork strategy.

## Verification

- `npm --prefix experiments/excalidraw run check`: original behavior still
  reproduced, including high-resolution detail loss and the palette mismatch.
- `npm --prefix experiments/excalidraw run check:patched`: 14 top-level checkpoints,
  including the original import/history/clipboard/navigation/grid/embed/restart
  checks and focused renderer assertions.
- Both dark and light palettes match an independent screenshot reference; raw
  canvas RGB also matches the generated original.
- PNG alpha and element opacity composite over the board correctly.
- Horizontal flip, 90-degree rotation, crop rectangle, and crop-edit ghost pass.
- Rounded corners, frame clipping, and image/rectangle z-order pass.
- Existing dark-mode PNG export preserves raster palette colors.
- `build:patched` bundles the patched code successfully; normal `build` remains
  supported. Bundling is not packaged-app/offline runtime validation.
- The patched chunk parses, and deliberately changed SDK bytes are rejected.

Generated local evidence lives in `output/playwright/excalidraw/` and
`output/playwright/excalidraw-patched/`, including `result.json`, `detail-6000.png`,
`palette-dark.png`, `palette-light.png`, and geometry/clipping screenshots.
Images are generated test fixtures, not user media. The checks overwrite the OS
clipboard as documented in the original trial.

## Remaining Limits

This is a successful feasibility result, not production acceptance. No many-image
frame pacing, fractional-DPI, arbitrary-angle, SVG, wide-gamut/ICC image, or resource
residency campaign was performed. Source crop states are arranged with public APIs;
this is not an exhaustive test of every crop-handle gesture. Build artifacts still
use the experiment's dev-oriented asset setup. The earlier dependency audit and
blocked CDN font-fallback warnings remain unresolved and documented.

Recommendation: keep Excalidraw under consideration with this small renderer delta
and try the patched trial with representative artwork. A custom board or broad
fork is not justified by these two rendering issues alone. Production integration,
dependency cleanup, and a sustainable SDK build would be separate approved work.

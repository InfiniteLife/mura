# Maintaining Excalidraw

Mura builds the upstream SDK from the exact commit in `upstream.json`. We do not
copy the editor into our source tree or rewrite generated JavaScript. The upstream
repository stays authoritative; our ordered source patches live in `patches/`.

## Accepted Build

```powershell
npm ci
npm run setup:excalidraw
npm run build
npm test
npm run check:board
```

Preparation downloads the pin, checks its package version, applies every patch,
and invokes upstream's unchanged `scripts/buildPackage.js`. Source, build logs,
local fonts/notices and completion markers live under ignored `.cache/excalidraw/`.
The cache identity includes the pin, patch contents, npm lockfile and preparation
script. Modified/incomplete source and missing/stale builds fail explicitly.
No unpatched fallback is used. Preserve a failed checkout for investigation;
do not reset or delete it blindly.

The published npm SDK remains installed for matching public API declarations and
runtime dependencies; its compiled editor is not used by the main app. Our Vite
resolver uses that package's dependency tree, including nested dependencies,
rather than the legacy tldraw tree. Existing public API calls remain compatible.
The binding-helper re-export uses the matching upstream declaration through
`src/board/excalidrawBindings.d.ts`; a new or changed signature would require
generating and consuming new declarations.

Build tools are pinned in Mura's lockfile. The original release's esbuild/Sass
plugin versions conflict with our Vite version, so this build uses compatible
esbuild 0.28.2 and esbuild-sass-plugin 3.7.0. Sass deprecation warnings remain in
`build.log`. We do not install or run the entire upstream Yarn workspace/test suite.

Scoped dependency overrides remove inherited npm advisories: SDK nanoid 3.3.20;
diagram-converter nanoid 5.1.16, lodash-es 4.18.1, and KaTeX 0.18.2. The board check
exercises ordinary editor IDs plus bundled diagram conversion and math rendering.
Review these overrides again during an upstream upgrade; do not assume they are
permanently needed or universally compatible.

## Patch Responsibilities

- `0001-image-fidelity.patch`: draw original raster data into the viewport instead
  of the capped element cache; apply dark filtering per drawing operation so
  reference-image colors remain intact. Retain upstream crop, transform and export
  helpers. Only the demonstrated raster problem justifies this source patch.
- `0002-local-fonts.patch`: when an explicit local asset path is set, do not add
  a remote font fallback. Fonts and their notices are bundled for offline use.
- `0003-host-image-paste.patch`: call the existing host `onPaste` hook before
  native image handling. This lets context-menu Paste use the same lossless
  importer as keyboard paste; the native downscaling importer stays disabled.
  The callback signature is unchanged. Its earlier timing is part of our patch
  contract and must be rechecked when updating upstream.
- `0004-dotted-grid.patch`: paint subtle dots at grid intersections instead of
  lines. Dot spacing remains tied to the public grid size; very dense fixed grids
  hide intermediate dots below 14 screen pixels without changing snapping.
  Adaptive snapping itself remains a host feature using public APIs.
- `0005-scene-reset-isolation.patch`: invalidate delayed clipboard reads/parsing,
  Mermaid paste conversion, action results and fileless library drops when the
  host replaces a board with `resetScene`. Cancel the previous camera animation.
  This prevents old work from modifying/saving into a newly selected board while
  retaining decoded images. The public API is unchanged; native image/scene
  loading remains disabled/intercepted by Mura. Recheck these handoffs and the
  built workbench's delayed-paste/camera tests when updating upstream.
- `0006-generation-selection.patch`: include Mura generation arrows only at
  clipboard/duplication entry points when both endpoints are selected. This allows native Copy,
  Duplicate and Alt+drag to remap the full internal graph, while wires stay
  locked and out of ordinary selection. Preserve the result-strip prefix when
  native duplication assigns fresh group IDs. Public APIs and board schemas are
  unchanged. Locking and stacking use the unchanged ordinary selection helper.
  Recheck native duplication, partial selections, undo, locking, stacking and ordinary
  wire dragging with the generation editing/wire harnesses on upstream updates.

- `0007-host-resize-bindings.patch`: re-export upstream's existing
  `updateBoundElements` helper. Public
  `updateScene` alone leaves ordinary arrow endpoints behind after host resizing.
  Mura updates detached bound arrows/labels and captures them with image geometry
  in one undo entry. Pass its explicit element map through native elbow routing
  instead of requiring a registered live scene; otherwise detached elbows develop
  diagonal segments. Existing callers retain their defaults. The added internal
  map option is not used through Mura's published API declarations.
  Run `node scripts/verify-image-size.cjs` on updates.
- `0008-image-clipboard-priority.patch`: prefer host-restored scene elements over
  the PNG flavor in a combined clipboard item. This lets single-image Ctrl+C
  offer a real image to other apps and private board properties to Mura. Keyboard
  and context-menu paste use the same host hook; run
  `node scripts/verify-image-clipboard.cjs` on updates.
- `0009-viewport-originals.patch`: load Mura's project-backed originals in
  visible-first order, with a 96-screen-pixel margin (up to three extra images)
  and four concurrent decodes. Pan eviction and reset cancel obsolete work;
  completed originals from a previous view can survive a board switch only
  within the host's remaining byte budget. A plain reset releases them all.
  Images still draw from original pixels using patch 0001. Anonymous CORS
  keeps the canvas readable. Native Copy/Cut, SVG, JSON and embedded PNG
  exports resolve referenced originals before serializing. Direct synchronous
  JSON serialization rejects unresolved URLs rather than leaking them.
  Run `node --test vendor/excalidraw/verify-viewport.cjs` against the built app.
- `0010-recent-viewport-originals.patch`: retain originals from recently viewed
  areas during pan and zoom under the same byte budget, starting on the first
  mount. Evict unused prefetches before least recently seen images. Spare reads
  can complete offscreen; a new visible read or a board reset takes priority.
  The host supplies the optional `projectImageBudget` prop in bytes; its local
  declaration matches the patched SDK interface. Recheck the viewport fixture
  and `node scripts/verify-original-navigation.cjs` including the first return paint.
- `0011-canvas-context-menu.patch`: fit the drawing menu in editor-local
  coordinates. Subtracting the toolbar and sidebar offsets twice let the menu
  overflow, so focusing it scrolled the canvas. `npm run check:board` checks
  menu bounds and canvas position after left/right clicks near both edges.
- `0012-board-zoom.patch`: allow 1% zoom on restore and native navigation.
  Step by one percentage point below 10% and avoid rounding a large-board
  fit down to zero. Keep the host wheel and local-view limits in sync.
- `0013-overview-rasters.patch`: fetch scoped original blobs with cancellation
  and decode to ImageBitmaps before drawing. Retain small views and close-ups
  within the existing image budget, with natural dimensions for crop tools.
  Reuse text canvases below 25% rather than regenerating every label per tick.
  Check `verify-viewport.cjs`, `scripts/verify-demand-originals.cjs`,
  `scripts/verify-original-navigation.cjs`, `scripts/verify-camera-updates.cjs`
  and `npm run check:project` on updates.

Image fitting, import ownership, wheel zoom and adaptive grid live in `src/board/`
and use public SDK APIs. Prefer this separation for new work. Patch files are
explicitly LF in `.gitattributes`, including on Windows CRLF-default checkouts.

## Integrate An Upstream Update

1. Choose a release and inspect its changes. Run:
   `npm run excalidraw:check-upstream -- <release-tag-or-commit>`.
2. Read the printed candidate directory and resolved commit. This separate ignored
   checkout contains the upstream candidate plus our patches applied with Git's
   three-way merge. The accepted pin, build and user profiles are unchanged.
3. If a patch conflicts, the command stops and preserves conflict markers/index
   state. Resolve the actual source changes in that candidate. Rebase the remaining
   patches in order. Never bypass a patch just to get a green build.
4. Review whether upstream now solves a patched problem. Remove a patch only with
   equivalent behavior verified. Otherwise regenerate the narrow patch files
   against the new base, retaining full blob IDs (`git diff --binary --full-index`).
   Keep each patch based on the upstream base plus earlier patches in the queue.
5. Update `upstream.json` with the exact commit, release label and package version.
   Update the matching npm SDK version and lockfile, reviewing runtime dependencies,
   build tools and overrides. Release upgrades are simplest; arbitrary commits
   require checking declaration compatibility rather than assuming a release fits.
6. Prepare/build again, run unit tests and `check:board`, and smoke the development
   launch. Inspect image detail/colors, cropping, clipboard, navigation, offline
   fonts and save/reopen. Review relevant upstream behavior changes too: a clean
   patch merge is only applicability, not a compatibility or performance guarantee.
7. Commit pin, patches, dependency changes and verification notes together. Keep
   source caches, profiles, screenshots and user media out of Git.

Use the same process for Mura patch changes: edit a candidate source checkout,
regenerate/review patches, then prepare a new accepted build. Do not hand-edit
the accepted cached source or its output and rely on it being reproducible.

## Data And Distribution Boundaries

No update command opens a board or migrates data. Production storage/migrations
require their own reviewed design. The development snapshot remains explicit,
origin-specific and isolated from both the old app and trial profiles.

The generated public assets retain Excalidraw's LICENSE and font notices.
These do not replace a complete dependency/license review before distribution.
Mura's own code is covered by the [project license](../../LICENSE).

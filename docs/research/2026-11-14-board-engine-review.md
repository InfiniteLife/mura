# Board Engine Review

Date: 2026-11-14. Status: source review, followed by a user-approved disposable
[integration trial](2026-11-14-excalidraw-trial.md), not an engine selection.
Further tldraw-specific work is on hold while this choice is reconsidered.
The existing Electron shell and original browser demo are preserved.

## Scope And Evidence

Evaluate against Mura's image-first workflow: original detail, smooth navigation,
comfortable drop size, copy in/out, save/reopen, dark appearance, and room for 3D,
video, generation, and tool tabs later. No stress-test campaign or measured FPS
comparison was performed.

The npm registry currently reports `@excalidraw/excalidraw` **0.18.1** as latest.
Check: `npm view @excalidraw/excalidraw version peerDependencies dist.tarball --json`.
Version-pinned source was reviewed because current master has newer import APIs
and behavior that cannot be assumed present in the published package.

## Findings

### Licensing

Excalidraw is MIT licensed. Personal use, modification, open-source distribution,
and commercial sale are permitted subject to retaining the copyright/license
notice. The license does not require an on-canvas badge or paid production key.
This addresses the user's objection to tldraw's production-license warning.
Dependencies still need normal notice handling.

Source: [Excalidraw license](https://github.com/excalidraw/excalidraw/blob/master/LICENSE).

### Ready-Made Editing

Excalidraw provides selection, transforms, drawing/text, undo/redo, zoom/pan,
image support, dark mode, and export. These are substantial parts of the mature
interaction experience Mura needs. Electron remains a valid host; it is not a
reason to choose one editor over the other.

Native image clipboard behavior with PureRef/other desktop software, durable
project storage, multiple-board lifecycle, and app tabs remain our integration
work. The npm component is not the complete excalidraw.com storage/sync product.

Sources: [editor features and hosted-app distinction](https://github.com/excalidraw/excalidraw),
[props and persistence callbacks](https://plus.excalidraw.com/docs/sdk/excalidraw/api/props).

### High-Resolution Import Is The Main Mismatch

In 0.18.1, normal import calls `resizeImageFile` with a hardcoded longest-edge cap
of **1440 pixels**. It then checks a **4 MiB** file-size limit. This changes the
stored raster, not just its displayed rectangle. The default drop helper also
reads only `files.item(0)`, so a multi-image drop needs our own handling.

These are not disqualifiers, but a stock embed fails Mura's requirements. A
controlled importer can retain original files and insert their data/elements
through public `addFiles`/`updateScene` APIs. We must cover drop, file chooser,
paste, duplicate, and reopen rather than fixing one entry path. This route is
demonstrated for generated PNG drop/paste in the subsequent trial. Avoid a core
fork unless we deliberately accept maintaining it. The trial also found that
byte preservation alone does not solve the renderer's detail/color limitations.

Newer master uses configurable `imageOptions`; it is not part of the stable
0.18.1 props inspected here. Raising a dimension limit alone is also not proof
of byte preservation: verify the actual stored original separately.

Sources: [stable constants](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/constants.ts#L292),
[stable import pipeline](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/components/App.tsx#L9196),
[resizing and single-file drop helper](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/data/blob.ts#L280),
[public API](https://plus.excalidraw.com/docs/sdk/excalidraw/api/props/excalidraw-api).

### Performance

Excalidraw draws its main scene with Canvas 2D, with DOM UI and embedded content.
tldraw uses DOM/SVG-based shapes and visibility culling. Neither architecture is
an automatic performance win. Excalidraw's stable renderer also limits drawing
to visible elements. Image decoding, texture/bitmap residency, resampling,
redraw cost, and how many boards remain mounted matter for this application.

For scale, a decoded 6000x4000 RGBA buffer is about 96 MB before other copies or
caches, regardless of a JPEG's small compressed size. This is an illustrative
calculation, not a measurement of either editor's actual memory consumption.

Keep originals intact. Derived display previews can improve interaction without
discarding original detail, provided higher detail is selected when inspecting
an image. Saved boards need not all be loaded. Do not promise that simply
replacing DOM rendering with Canvas will eliminate stutter.

Sources: [Excalidraw renderer](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/renderer/staticScene.ts),
[tldraw rendering optimizations](https://tldraw.dev/sdk-features/performance).

### Future 3D And Tools

Excalidraw 0.18.1 exposes `renderEmbeddable`, returning a React element in place of
the built-in iframe. A Three.js model viewer or video component is therefore a
credible integration route, not a forbidden capability. We would still need to
handle activation versus board dragging, clipping/layering, snapshots for export,
asset ownership, and suspending off-screen animation. This is not as general as
an arbitrary new native shape type.

Separate 3D/prototyping/ComfyUI-style tabs are app-level features and do not need
to use the board renderer at all. Future possibilities need not force a custom
board today. A generate-image action ultimately inserts an image with either
choice; provider integration and cloud sync are separate work.

Sources: [stable embed API](https://github.com/excalidraw/excalidraw/blob/v0.18.1/packages/excalidraw/types.ts#L556),
[renderEmbeddable docs](https://plus.excalidraw.com/docs/sdk/excalidraw/api/props/render-props#renderembeddable).

## Custom Board Option

Custom should mean Mura's own document model and interactions on a proven renderer,
not writing a graphics engine or recreating every Excalidraw feature.

| Foundation | Benefit | Work We Still Own |
| --- | --- | --- |
| Konva + React | Canvas scene graph, events, dragging, transform handles; practical route to a small editor | Selection rules, text-edit UI, grouped undo, clipboard, snapping, persistence, import lifecycle, resource management |
| PixiJS + React shell | GPU-oriented image rendering, sprite batching, texture control; attractive for a media-heavy canvas | More editor interaction machinery, plus the same storage/clipboard/history work |

Both are MIT licensed. Neither guarantees a faster finished application. Konva
is the lower-complexity starting point for editing interactions; PixiJS is a
candidate when image rendering/resource control is the central reason to build
custom. Pick one, not a stack of both without evidence.

The hardest work is making basics dependable: undo one multi-image drop as one
action, preserve aspect and cursor anchoring, handle clipboard formats, keep
imports atomic from the user's perspective, and recover from failed saves.
A small custom reference board is feasible; a mature general whiteboard is a
much larger commitment. This is engineering judgment, not a measured schedule.

Sources: [Konva license](https://github.com/konvajs/konva/blob/master/LICENSE),
[transforms](https://konvajs.org/docs/select_and_transform/Basic_demo.html),
[undo/redo responsibilities](https://konvajs.org/docs/react/Undo-Redo.html),
[Konva performance](https://konvajs.org/docs/performance/All_Performance_Tips.html),
[PixiJS license](https://github.com/pixijs/pixijs/blob/dev/LICENSE),
[PixiJS performance](https://pixijs.com/8.x/guides/concepts/performance-tips).

## Recommendation

Excalidraw is the lower-risk next candidate for the immediate mature-board goal,
conditional on a no-core-fork original-image import path. Do not adopt the stock
import path unchanged and do not choose it on an unmeasured speed claim.

Before committing to it, a small integration check should answer only: can we
import several full-resolution images without changing their bytes, keep pleasant
initial sizing, copy/reopen reliably, and host one simple interactive embed via
the supported API? This is not a benchmark campaign or implementation of future
features. The user subsequently approved that check; see the linked trial results.

Choose a custom Konva-based reference board instead if Mura-specific media objects
and interactions are the primary product and we accept owning editor maturity.
PixiJS deserves consideration if direct GPU texture management is a concrete
need, not merely because GPU sounds faster.

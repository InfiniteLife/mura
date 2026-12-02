# Mura Incremental Roadmap

Updated 2026-11-15: the user chose to continue with Electron and Excalidraw after
the image-quality and bounded scaling trials. The original tldraw implementation
plan is historical, not the plan to execute next. Later stages remain proposals;
do not build them before their design decisions are reviewed.

## M0: Repository And Planning

- Create a separate repository; preserve the existing image-pipeline demo.
- Record the feature inventory, Electron decision, first-slice design, and plan.
- Keep repository privacy and application licensing separate from tldraw's SDK terms.

## M1: Desktop Board Foundation

Deliver a development app with a dark Excalidraw board, ordinary text/image
editing, comfortable initial image sizing, and local persistence across normal
restarts. No cloud backend or generation demo.

Source integration slice implemented (2026-11-15):

- Replace the experiment's bundle rewriting with a narrow source patch and a
  pinned, reproducible SDK build. Preserve the tested image-detail and color fixes.
- Bring the original-preserving importer, pointer-centered wheel zoom, finer
  Ctrl-wheel zoom, and adaptive-grid option into Mura's board integration.
- Preserve existing tldraw code/data and the disposable trials. Do not interpret
  the engine decision as approval to delete or migrate user boards.
- Resolve local asset loading and review the known dependency findings before
  treating the new build as ready for ordinary use.
- Keep the reported choppiness open; no further broad performance campaign is
  required for this integration slice.

The main entry now uses the source-built editor. Upstream updates have a separate
three-way patch check and documented acceptance workflow; conflicts stop visibly.
Image, clipboard, navigation, local-font and explicit snapshot restart checks
pass in the built app. See [verification](research/2026-11-15-excalidraw-source-integration.md).
The subsequent [project-saving slice](project-saving.md) implements the approved
folder/JSON format, copied originals, autosave/Ctrl+S, normal-close flush and
previous-version recovery. This is a development foundation, not a release.

The disposable IndexedDB snapshot is retained read-only; conversion to a project
is explicit. Future format migrations still require discussion.

Done when a user can launch the desktop app, drop an image, add a note, resize and
zoom, close normally, and reopen the same board without depending on the browser demo.
Original image bytes/dimensions and sensible displayed sizing are checked separately.

## M2: Dependable Files And Clipboard

Make the board suitable for real reference work: explicit project open/save,
portable media ownership, clear save/error feedback, and image copy/paste with
external applications. Preserve editor-to-editor clipboard data as well as image output.

Approved and implemented initial storage: versioned board JSON and copied original
assets in a project folder. Normal close flushes saves; failure requires explicit
discard. External-application clipboard acceptance beyond the OS clipboard check
and broader recovery guarantees remain open.

Done when a saved project reopens with its media after its original source images
have moved, and image copying works with another ordinary desktop application.
No silent data loss on an unreadable project or failed write.

## M3: Multiple Boards And Tabs

Initial workbench implemented: folder hierarchy, board creation/rename/move,
safe board switching, editable note cards, dotted grid and bottom-toggle details.
See [workbench](workbench.md) for verification and boundaries. Dependencies and
other tool tabs remain future work, not empty placeholder screens.

Create, name, reopen, and switch between boards through application tabs.
Organize boards in folders using the chosen left sidebar. Add the agreed notes,
dotted-grid presentation and bottom-toggle details panel without replacing the
save format or losing the upstream-update path.
Unload inactive editors rather than keep every board's media alive. Restore each
board's camera position. Add snapping/alignment conveniences that are actually useful.

Done when switching boards preserves their contents and view, without hidden edits
or every saved board being mounted at once.

## Later: Choose One Capability At A Time

- 3D mesh/animation previews and video.
- Playable prototyping/tool tabs.
- Full ComfyUI graph editing, remote generation, and multi-step execution.
- Cloud synchronization after local storage semantics are dependable.
- PureRef integration or overlays only if copying to PureRef proves insufficient.

Keep these in the inventory. Do not install their dependencies or create empty
frameworks for them in M1.

## Generation Slice: Implemented

Convenience follow-up: installation selection, named workflow presets/custom
library, explicit Start ComfyUI, and opt-in automatic startup are implemented.
Existing models stay in place. Guided installation for new Windows/NVIDIA users
now offers the reviewed official portable package and Z-Image starter models,
with checked downloads and model reuse. Full embedded workflow editing is deferred.

Concept C adds compact new pill nodes and grouped original-image result strips.
A quiet bottom-bar circle tracks the active/latest job; Alt+J visits it and
Alt+Left returns to the exact prior view across boards. Unload models requests
cached memory release from an idle ComfyUI server without shutting it down.
These changes do not migrate boards, add automatic execution, or increase the
existing single-job/eight-output limits.

Connected-setup reuse now preserves native copy/duplicate bindings; Details
exposes ordered input slots. Edit with AI creates a connected node from an image
using remembered local settings, and result-to-producer navigation reuses the
same cross-board return action. These convenience checks use simulated providers,
not additional model loading or performance claims.

The user subsequently authorized a bounded generation slice and delegated review
while away. Compact board nodes now connect ordinary notes/text/images to a
separate Codex session or local ComfyUI API workflow. Editable settings stay in
Details; results return as original images to the initiating board through its
existing autosave path. A separate optional ComfyUI installation and two example
workflows were prepared without altering 3DGenStudio.

Actual Codex reference-image editing and ComfyUI image-to-image runs passed from
Mura, including switching tabs during execution, exact saved image hashes, and
restart without duplicates. This does not establish a frame-rate guarantee or
complete ComfyUI widget/editor compatibility. See [usage and boundaries](generation.md).

## Tripo Board Integration

Tripo is a separate opt-in connection, not an automatic pipeline or a replacement
for Codex/ComfyUI. Image creation/editing now shares their Image generation node
and provider dropdown; specialized operations remain independent Tripo steps.
The board exposes 20 independently runnable v3 operations.
Originals and retry variants stay separate. Mura tracks API jobs locally;
Studio plan entitlements and regional edits remain in Studio. See
[usage, recovery and verification boundaries](tripo.md).

The Studio MCP integration covers the 39 authenticated tools reviewed on
2026-11-28, including 20 independently submitted board operations. It does
not replace developer API steps or expose a general-purpose MCP client.

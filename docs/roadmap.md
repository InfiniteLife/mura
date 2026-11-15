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
This completes the integration slice, not M1: the next decision is dependable
save/close/reopen behavior and media ownership, not another engine rewrite.

Saving is a separate design decision: do not promote the experiment's explicit
IndexedDB snapshot to production autosave or carry over tldraw persistence
assumptions. Agree on storage ownership, recovery, and migration before changing
those behaviors. M1 is not complete until the save/reopen requirement below works.

Done when a user can launch the desktop app, drop an image, add a note, resize and
zoom, close normally, and reopen the same board without depending on the browser demo.
Original image bytes/dimensions and sensible displayed sizing are checked separately.

## M2: Dependable Files And Clipboard

Make the board suitable for real reference work: explicit project open/save,
portable media ownership, clear save/error feedback, and image copy/paste with
external applications. Preserve editor-to-editor clipboard data as well as image output.

Recommended storage direction for review: a project folder containing versioned
board metadata and copied original assets. This survives moving/deleting the source
image and is easier to inspect than a custom archive. It is not yet an approved format.
Decide copy-versus-link behavior and close/save failure handling before writing this subsystem.

Done when a saved project reopens with its media after its original source images
have moved, and image copying works with another ordinary desktop application.
No silent data loss on an unreadable project or failed write.

## M3: Multiple Boards And Tabs

Create, name, reopen, and switch between boards through application tabs.
Unload inactive editors rather than keep every board's media alive. Restore each
board's camera position. Add snapping/alignment conveniences that are actually useful.

Done when switching boards preserves their contents and view, without hidden edits
or every saved board being mounted at once.

## Later: Choose One Capability At A Time

- 3D mesh/animation previews and video.
- Playable prototyping/tool tabs.
- Image-generation actions and node workflows.
- Cloud synchronization after local storage semantics are dependable.
- PureRef integration or overlays only if copying to PureRef proves insufficient.

Keep these in the inventory. Do not install their dependencies or create empty
frameworks for them in M1.

# Mura Workbench

How boards, tabs, notes, snapping, item details, image stacks and layers work, and
how Mura keeps large boards quick. For files on disk, see
[project saving](project-saving.md).

## Interaction

- Dark graphite surfaces with warm sand accents and restrained editor controls.
- Left sidebar: logical folders, including nested folders, and named boards.
  Add using the folder/plus buttons. Right-click or three-dot menus rename or move
  either kind of entry; folders also offer New board and New folder. F2 renames;
  Shift+F10 opens the focused entry's menu, arrow keys navigate, Escape dismisses.
  Drag boards/folders into folders or onto BOARDS / the empty sidebar to move them
  to the project root. A warm outline marks the destination. Cycles and same-parent
  drops are rejected. These are manifest relationships, not operating-system directories.
- Tabs have a close button and right-click menu: Rename, Close, Close others,
  and Close all. Shift+F10 also opens the menu. Closing saves pending edits first;
  save/load failures leave the existing tabs and live content intact. Closing is
  not deletion: reopen boards from the left sidebar. Closing the last tab leaves
  a No board open view, with no editor mounted. Open tabs are remembered locally
  per project folder, including when all tabs are closed.
- Switching saves first, then replaces the scene in one editor, reusing recent
  original images and restoring the board's local camera. Failed loads leave the current
  editor intact. Project autosave is always enabled; a changed unsaved draft asks
  for a project folder when its tab closes, and canceling keeps it open.
- **Add note** places a borderless Margin Callout at the center of the view.
  Double-click the lavender heading or the body to edit it. The bracket, leader
  and hollow endpoint are grouped with the text, so dragging or duplicating the
  callout keeps it together. The endpoint is a visual pointer, not an attachment
  to an image. Connecting the callout as a prompt uses its heading and body.
  Clearing a text field leaves it blank; double-click below the heading to write
  in an empty body again. If an older callout's bracket has stretched or its
  pointer has detached, select it and choose **Details > Realign callout**. This
  undoable action only repositions its marks. It does not replace any text or
  change other notes. Existing rectangular notes stay as they were.
- Bottom Details toggle opens/closes the right panel. Images show filename,
  source dimensions, displayed board size, format, position, rotation, opacity
  and original-PNG copy. Other elements show their applicable properties.
- Click an image's name/pencil in Details to rename that board item. Enter,
  Save name, or clicking outside the form applies; Escape/Cancel discards.
  Selecting another image, closing Details, or switching boards commits the name
  to the original item first. Blank names keep the form open, and names
  are limited to 255 characters. Renames use ordinary board undo/redo and autosave.
  Originals, asset filenames, and other placements of the same image are unchanged;
  this edits the existing item metadata, not the project storage format.
- F2 with exactly one image selected opens Details and focuses the rename field.
  The name before the final extension is selected; extensionless names are selected
  in full. F2 does not reset a draft being typed or rename a multi-selection.
- Adaptive dots are the default. Fixed dots and Off remain available. Adaptive
  snapping changes the underlying step with zoom; dot painting is a separate
  narrow source patch. Grid mode and Details visibility are local preferences.
- Bottom **Grid snap** toggles the grid and its snapping, restoring the last
  fixed/adaptive setting when enabled again. **Object snap** independently enables
  native edge/center alignment and guide lines while dragging images or other
  items. Both preferences survive board switches and restart locally, not in
  project JSON. These reuse the SDK snapping implementation, not another per-frame
  geometry scan. Ctrl+' toggles grid snapping; Alt+S toggles object snapping.
  Guides currently use the SDK's solid lines, not dotted lines.
- Ctrl+left-click adds/removes individual images from the selection, including
  images in grouped outputs. Ordinary dragging moves the selected images together;
  Alt size picking/duplication and native Ctrl-drag box selection remain unchanged.
- Click an image, then Shift-click another in the same row to select the images
  between them, including taller images that extend above or below the thumbnails.
  For a rectangular range, unlocked images with at least 60% of their on-board
  bounding box inside the rectangle spanned by the endpoints are included.
  Another Shift-click adjusts the range from the same starting image. Ctrl-click
  refines the selection one image at a time. Neither gesture changes original
  assets or group membership.
- Fit board frames current content. Original image pixels are never resized by
  this display operation. Existing wheel/fine-wheel and clipboard behavior remain.

## Image Stacks

- Choose **New stack** in the board toolbar to place an empty stack in the center
  of your view. The first image you drop in its tray becomes the cover.
- To start with images already on the board, select one or more and choose
  **Make stack**. To choose the cover of a multi-image stack, right-click that
  image within the selection and choose **Make stack with this cover**.
- Drag an image near a stack to reveal its add tray. Only the **pointer** inside
  the tray on release adds the image. Dropping on the cover is an ordinary
  board move. Hovering, selecting or panning doesn't show a tray.
- Double-click a stack cover to expand or collapse its versions. To toggle
  several together, select the stacks and click **Expand** or **Collapse**.
  Versions unfold below their covers; unrelated board items stay put. Each
  version has a **Use as cover** action and space for an optional note. **Collapse** hides the history;
  **Unstack** instead returns its images to the board. A single-image stack
  becomes a loose image; **Remove empty stack** removes an unused stack.
- For a temporary comparison, select a cover, leave the pointer over it, and
  hold **Alt** while scrolling. The preview uses the board zoom and closes when
  Alt is released. Browsing does not promote a version. Plain wheel still zooms.
- **Edit with AI** on a stack sends its cover as the reference and returns new
  versions to that stack. Independent generations still produce loose results.
- Stacking changes are saved with the board and support Undo. Expanding and
  previewing are local to the current view. Copying or duplicating a cover
  copies the visible image, not the entire archive.

## Layers

- Choose **Layers** in the bottom bar, or its tab beside **Details** in the side
  panel. Click a layer to draw over the board with the pen. The eraser removes
  strokes from that layer only; images, notes and shapes underneath stay as they are.
- **+** adds a layer. Each row can hide or lock its layer, and its menu renames,
  clears or removes it. Clearing and removing ask first.
- **Undo layer edit** and **Redo** cover layer changes made since the board was
  opened. While drawing on a layer, Ctrl+Z does the same.
- Choose **Board content**, or any board tool such as text or arrow, to work on the
  board itself again.
- Layers are for drawing over references. They do not set the stacking order of
  images and shapes.

## Size Matching

- Alt+click an image to pick its size on the board. Then select other images and
  press Alt+R to fit each one inside that size, around its own center. Proportions,
  crop, rotation and original files stay the same, and locked images are skipped.
  One Undo restores them all. Alt-drag still duplicates.
- The picked size works across boards until Mura closes.
- **Auto-fit imports** in the bottom bar also fits new images from files, drops and
  other apps. It is off by default, and without a picked size imports keep their
  usual size. Images copied from a board keep their own size.

## Copying

- Ctrl+C on one image copies a full-resolution PNG. JPEG and WebP images are
  converted for the clipboard only.
- With several images selected, Ctrl+C or **Copy images as files** in the
  right-click menu copies the original files separately. The other app has to accept
  pasted files.
- Pasting back into Mura keeps the names, sizes and layout.
- Alt+C copies the file path of the selected image, PDF or model, and Alt+Shift+C
  its file URI. Both are also buttons in **Details**. The board has to be saved in a
  project first.

## Boundaries

There is no cloud sync, dependency graph or command to delete a board.
Copy board as project copies the current board only;
the portable project folder can be copied to duplicate the whole project.
Tabs list open boards, not resident editor instances. Board undo history does
not span switches. Native SDK drawing tools remain available rather than being
replaced by an incomplete custom editing layer.

### Tab Cache

Recent switches reuse Excalidraw through public reset/update/add-files APIs.
Reset clears undo and selection; revision checks prevent
old or intermediate scene callbacks from reaching the newly selected board's save.
The small `0005-scene-reset-isolation.patch` also cancels stale asynchronous SDK
action results, clipboard work and fileless drops, and stops the old camera animation.
For small boards the editor retains images for up to three visited boards, within a 256 MiB estimate
for encoded strings plus decoded CPU/GPU copies. On the next switch, exceeding
either limit remounts the editor with only the destination board. A single active
board can exceed the estimate; these are retention budgets, not process RAM caps.
Unknown source dimensions, changed contents under a reused image ID, explicit
project open, and closing the active tab also take the fresh-editor path.

Image-heavy boards do not send a board full of base64 strings to the editor.
This path starts at 16 referenced file IDs, 16 MiB of original file data
on disk, or a 64 MiB decoded estimate from recorded source dimensions. The
estimate counts each file ID once, including archived stack images.
The scene contains small, project-scoped handles to the original PNG, JPEG or
WebP files. The editor loads the visible canvas images first, then at most three
nearby originals. The first board and subsequent tabs share the same policy:
images you just saw stay decoded after a pan or zoom, within the unused portion
of the configured image budget. If space is needed, a prefetched image that was
never shown is evicted before the least recently viewed image. An outstanding
read can finish in a spare slot, but it never takes priority over the new view.
Changing the budget in Settings applies to these images immediately.

Zoom goes down to 1%, including after a restart. On image-heavy boards the editor
decodes verified originals asynchronously and keeps a small overview bitmap
(at most 256 pixels per axis) for larger images. At a distance it draws that
bitmap instead of resampling the entire original every frame. Crops and views
above 256 device pixels on either axis request the original. A retained original
is used immediately; otherwise the overview stays visible while detail loads,
then refreshes without a hover. A first visit can still show placeholders.
Both levels share the existing image budget. Unneeded full-size copies can be
released before discarding a whole visited region. The currently needed level
stays visible even over budget, so this is not a hard process-memory cap.

On a first visit, verifying a large board's originals on disk can still take
noticeable time. On returns, unchanged file identities and timestamps allow
reuse without rereading or encoding every file. Missing or changed originals
are not hidden by the cache. Failed saves do not rotate over a valid recovery
copy when a required disk-backed original is damaged.

Clipboard copies, generation inputs, and portable project copies still receive
the actual original bytes. Handles are local to an open project and are never
written to a board file or exported in place of an image.

The native process separately keeps a 192 MiB / 512-entry LRU for inline encoded
originals. Each switch rereads board JSON and checks original file identity, size,
and modification/change timestamps. Changed originals are read and hash-checked;
missing or damaged originals fail normally. Exact known image versions are omitted
from the IPC response and supplied from the renderer cache. There are no hidden
editors, disk-format changes, background file watchers, or deferred pending saves.

These numbers are defaults, configurable through **Settings > Cache** in the header. The
dialog exposes all four limits, validates whole numbers, and offers Apply, Cancel,
and Restore defaults. Preferences live in the app profile's `cache-settings.json`,
not in projects or Git. Applying limits leaves the active scene and undo history
alone: the current board's recent-original budget and file-cache reductions
apply immediately. Retaining whole small boards is reevaluated on the next switch.
A board limit of 1 disables retention across different boards; zero memory or
file-count budgets disable the corresponding image retention. Raising limits does
not preallocate memory. Unreadable preferences visibly warn and use defaults until
the user explicitly applies valid settings; a failed save keeps the previous limits.

Failed organization edits display their error inside the form and retain the entered
name/location for retry. Existing saved content is unchanged.

Folder/board changes use typed identity-only IPC and the serialized native store.
Manifest changes validate names, IDs, parent relationships and cycles, and reject
external manifest edits. A newly created board is written before adding its
manifest entry; a failed manifest write can leave an unreferenced new board file,
but does not remove or replace an existing board. No automatic cleanup hides this.

## Verification

The built `check:workbench` flow uses temporary projects/profiles and generated
images. It checks real note editing and autosave, folder/board creation, tab
switching, camera restoration, editor reuse, cross-board undo/selection isolation,
unchanged original bytes, inactive-asset save isolation, reused file-ID invalidation,
delayed clipboard completion and camera-animation isolation,
selected image dimensions, Details toggle,
restart, pending-content flush before switching, failed-load preservation, nested
folder moves, compact-window controls, and pixel-level dots versus lines. Existing image fidelity and saving
checks remain required. Screenshots are local under `output/playwright/workbench`.
This is interaction/visual evidence, not a new frame-rate or large-board benchmark.

`check:tabs` checks pending-edit close, adjacent selection, save/load failure
preservation, tab renaming, Close others/all, empty/partial tab restart, reopening
saved content, and saving/canceling unsaved drafts. It does not change user projects.

`node scripts/verify-board-controls.cjs` checks F2 rename focus/basename selection,
click-away saves across image/tab switches and restart, invalid names, cancel and
undo/redo, Ctrl-click selection, grouped images,
native gestures, grid/free movement, object alignment and guide state, combined
snapping, preferences across board switching/restart, and minimum-width controls.
It uses generated images and a disposable profile/project without providers or
clipboard writes. `MURA_CHECK_APP_ROOT` can point at an isolated build wrapper to
avoid rebuilding or launching the user's running app.

`verify-multiple-image-clipboard.cjs` selects four generated images through real
Ctrl-clicks (`--shift` uses just the two endpoints), renames one, and verifies all file names,
original bytes and Mura paste metadata. `verify-image-clipboard.cjs` checks the
single-image PNG path. Both intercept clipboard writes by default; `--native`
requires explicit user agreement to temporarily replace the Windows clipboard,
and restores its captured contents if the test still owns the clipboard.

Verified on 2026-11-15: 36 unit tests, 9 workbench, 10 board and 9 project checks
passed; type checking/default build and a development-renderer smoke passed.
The subsequent organization slice adds real right-click/keyboard menus, F2 renaming,
board/folder drag/drop to folders/root, cycle prevention, and failed-form retention
to the workbench check. Local Windows shortcuts rebuild changed source on launch;
an already open window is focused rather than restarted. See the README for setup.

The caching slice passed 46 unit tests, 15 workbench, 4 tab, 10 board and 9 project
checks, plus type checking and the default build. Its delayed menu-paste regression
failed before the reset-isolation patch and passed afterward. The five-patch SDK
was rebuilt from the pinned upstream source rather than editing generated output.

The bounded tab-switch check uses eight unique original PNGs, four per board,
at 1024x1536, 1254x1254, or 1122x1402. Run with
`node scripts/measure-tab-switch.cjs <png-folder> <label>` after a default build.
It copies fixtures into temporary folders and writes local results to
`output/tab-switch/<label>.json`; it does not modify the source images.
On this workstation (2026-11-15), five return switches fell from 108-116 ms
(112 ms median) to 31-42 ms (36 ms median), with zero new image-load assignments
on those cached returns. First visits were 446 ms before and 484 ms after.
The boundary is tab click through matching scene, loaded HTML image elements,
and two animation frames, not measured GPU presentation, FPS, or a large-board guarantee.

On 2026-11-23, `node scripts/verify-demand-originals.cjs` checked three
generated boards with 16 distinct 1024x1024 PNGs each, two images visible per
board, and the unchanged 256 MiB image setting. On this machine, across four
return switches:

| Hidden built-app check | Before | After |
| --- | ---: | ---: |
| Median click to both destination images drawn with exact pixels | 126 ms | 50 ms |
| Median click to confirmed canvas selection | 294 ms | 63 ms |
| Image loads across startup and six switches | 112 | 6 |
| Renderer private memory after the last switch, before forced GC | 274 MiB | 156 MiB |

The first zoomed draw of both test images retained their original one-pixel
stripes without hovering. Panning or moving a distant image into view requested
only its original; finishing a delayed load after switching did not change the
new board. The comparison used the same hidden frame clock on both builds and
measured canvas drawing and input, not monitor presentation. Local reports are
under `output/demand-originals/`. `node scripts/verify-original-operations.cjs`
checks mixed-size tabs sharing an image, portable clipboard bytes, an intercepted
generation request and copying never-visible images to another project.

A separate hidden navigation check (`node scripts/verify-original-navigation.cjs`)
uses real wheel and middle-button drag input on a generated 4096x1024 original.
It checks that a trip beyond the preload margin and back draws exact one-pixel
stripes on the first return paint without requesting the original again.
`node scripts/verify-camera-updates.cjs` checks that updating the footer zoom
percentage does not send a second scene update for the same wheel step. Neither
check measures physical display FPS.

For a bounded navigation comparison, a hidden 1688x960 canvas at device scale 1
used an isolated copy of a 235-image board and the default 256 MiB image budget.
Each loop zoomed 40% to 10% in 14 pointer-centered wheel steps, panned 6,500 by
12,000 scene units in 24 steps, zoomed back in, then reversed the trip. The
replay used dispatched wheel events and SDK camera pans, waiting for each
camera change on animation frames and checking the same six endpoints. It
did not wait for images to settle between steps.

| Build and pass | 104 steps | 95th percentile step | Steps over 50 ms | Original requests |
| --- | ---: | ---: | ---: | ---: |
| 23f5162 first | 13.06 s | 470 ms | 66 | 184 |
| 23f5162 repeat | 12.14 s | 341 ms | 62 | 174 |
| Overview rasters first | 1.74 s | 31 ms | 0 | 94 |
| Overview rasters repeat | 1.43 s | 24 ms | 0 | 39 |

These are single local observations, not frame-rate targets. Some images were
still loading on the second pass. In a separate settled 1% view all 235 images
drew from bitmaps. The SDK viewport fixture also forces a cache miss under a
1 MiB limit, holds the close-up request, checks the overview remains visible,
then checks original one-pixel detail after releasing it.

`check:settings` uses an isolated profile to exercise validation, Apply/Cancel,
defaults, save-failure retention, restart, compact layout, and changed board-limit
behavior without clearing live content. `check:desktop` reads the actual native
window's taskbar AppID, name, icon and relaunch command, checks matching shortcut
metadata, and tests fresh/focused launcher startup. It does not operate the user's
taskbar or rewrite previously pinned Electron shortcuts.

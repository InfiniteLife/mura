# Mura Workbench

Implements the agreed combination of project organization, notes, dotted grid and
selected-item information. The existing Electron/Excalidraw architecture and
version-1 project format remain intact. No user-data migration is performed.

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
- Switching saves first, then loads one editor with
  that board's original assets and local camera. Failed loads leave the current
  editor intact. Project autosave is always enabled; a changed unsaved draft asks
  for a project folder when its tab closes, and canceling keeps it open.
- Add note inserts a standard Excalidraw rectangle with bound editable text.
  Double-click to write; normal selection, movement, resizing, undo and saves
  apply. This is not a separate rich-text or task-management subsystem.
- Bottom Details toggle opens/closes the right panel. Images show filename,
  source dimensions, displayed board size, format, position, rotation, opacity
  and original-PNG copy. Other elements show their applicable properties.
- Click an image's name/pencil in Details to rename that board item. Enter or
  Save name applies; Escape/Cancel discards. Blank names are rejected, and names
  are limited to 255 characters. Renames use ordinary board undo/redo and autosave.
  Originals, asset filenames, and other placements of the same image are unchanged;
  this edits the existing item metadata, not the project storage format.
- Adaptive dots are the default. Fixed dots and Off remain available. Adaptive
  snapping changes the underlying step with zoom; dot painting is a separate
  narrow source patch. Grid mode and Details visibility are local preferences.
- Fit board frames current content. Original image pixels are never resized by
  this display operation. Existing wheel/fine-wheel and clipboard behavior remain.

## Boundaries

No cloud, dependency graph, image generation, 3D viewers, destructive deletion,
or placeholder future tabs. Copy board as project copies the current board only;
the portable project folder can be copied to duplicate the whole project.
Tabs list open boards, not resident editor instances. Board undo history does
not span switches. Native SDK drawing tools remain available rather than being
replaced by an incomplete custom editing layer.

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
switching, camera restoration, selected image dimensions, Details toggle,
restart, pending-content flush before switching, failed-load preservation, nested
folder moves, compact-window controls, and pixel-level dots versus lines. Existing image fidelity and saving
checks remain required. Screenshots are local under `output/playwright/workbench`.
This is interaction/visual evidence, not a new frame-rate or large-board benchmark.

`check:tabs` checks pending-edit close, adjacent selection, save/load failure
preservation, tab renaming, Close others/all, empty/partial tab restart, reopening
saved content, and saving/canceling unsaved drafts. It does not change user projects.

Verified on 2026-11-15: 36 unit tests, 9 workbench, 10 board and 9 project checks
passed; type checking/default build and a development-renderer smoke passed.
The subsequent organization slice adds real right-click/keyboard menus, F2 renaming,
board/folder drag/drop to folders/root, cycle prevention, and failed-form retention
to the workbench check. Local Windows shortcuts rebuild changed source on launch;
an already open window is focused rather than restarted. See the README for setup.

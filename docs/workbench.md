# Mura Workbench

Implements the agreed combination of project organization, notes, dotted grid and
selected-item information. The existing Electron/Excalidraw architecture and
version-1 project format remain intact. No user-data migration is performed.

## Interaction

- Dark graphite surfaces with warm sand accents and restrained editor controls.
- Left sidebar: logical folders, including nested folders, and named boards.
  Add using the folder/plus buttons. Row actions rename or move either kind of
  entry. These are manifest relationships, not operating-system directories.
- Every saved board has a tab. Switching saves first, then loads one editor with
  that board's original assets and local camera. Failed loads leave the current
  editor intact. The last active board reopens on startup.
- Add note inserts a standard Excalidraw rectangle with bound editable text.
  Double-click to write; normal selection, movement, resizing, undo and saves
  apply. This is not a separate rich-text or task-management subsystem.
- Bottom Details toggle opens/closes the right panel. Images show filename,
  source dimensions, displayed board size, format, position, rotation, opacity
  and original-PNG copy. Other elements show their applicable properties.
- Adaptive dots are the default. Fixed dots and Off remain available. Adaptive
  snapping changes the underlying step with zoom; dot painting is a separate
  narrow source patch. Grid mode and Details visibility are local preferences.
- Fit board frames current content. Original image pixels are never resized by
  this display operation. Existing wheel/fine-wheel and clipboard behavior remain.

## Boundaries

No cloud, dependency graph, image generation, 3D viewers, destructive deletion,
or placeholder future tabs. Copy board as project copies the current board only;
the portable project folder can be copied to duplicate the whole project.
Tabs list saved boards, not resident editor instances. Board undo history does
not span switches. Native SDK drawing tools remain available rather than being
replaced by an incomplete custom editing layer.

Known minor rough edge: a failed rename/move displays an error but closes its form;
reopen the form to retry. Existing saved content is unchanged.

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

Verified on 2026-11-15: 36 unit tests, 9 workbench, 10 board and 9 project checks
passed; type checking/default build and a development-renderer smoke passed.
Fresh-context review found no blocking content-loss defect; the unsaved-sidebar
wording was corrected and tested. The form-retry rough edge above is deferred.

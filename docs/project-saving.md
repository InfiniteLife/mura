# Project Saving

The user approved project folders, readable JSON, copied original assets,
local-only view settings, autosave/Ctrl+S and recovery on 2026-11-15.
The saving foundation is now used by the [multi-board workbench](workbench.md).
Dependency graphs remain a separate future slice.

## Use

1. Drop images or open an existing development snapshot.
2. Choose **Save project**, then an empty project folder. An empty subfolder
   inside your game repository is suitable; existing files are never overwritten
   to create a project. This creates a copy of the current board, not a blank board.
3. Once a project is selected, edits autosave after 800ms idle. Ctrl+S flushes
   pending edits immediately; Ctrl+Shift+S saves a separate project copy.
4. In the top-left project menu, **Open project** selects a folder containing `project.json`. Startup reopens
   the last project. Missing/unreadable files are reported, not replaced with a
   blank board. A blank unsaved board is an explicit choice after startup failure.

Before a project folder is selected, autosave is off. On a changed draft,
closing the window or opening another project offers **Save project...**,
**Discard unsaved changes**, or **Keep open**. Canceling the folder picker
or failing to create the project keeps the draft open. Closing just the draft
tab asks for a folder directly. Normal close flushes pending saves on a saved
project; a save failure requires an explicit discard choice before closing.
A pending image import blocks closing until it finishes.
If the editor crashes or cannot answer a close request, a native warning offers
Keep open or Close anyway, explicitly warning about possible unsaved changes.
Closing this way waits for writes already received by the main process.
Failed writes are not retried in a loop: resolve the error and use Save, or use
**Copy board as project...** in the project menu to rescue the current scene to a new empty folder.

## Format Version 1

```text
Project/
  project.json
  boards/<board-id>.json
  assets/<sha256>.png|jpg|webp
  .gitignore
  .mura-local/<board-id>.previous.json
```

- `project.json`: format/version, stable project ID, display name, board entries
  with stable IDs/names/folder IDs, and folder entries. The UI creates, renames and
  moves boards/folders without changing identities. Startup restores the last
  selected board; opening a project folder explicitly opens its first board.
- Board JSON: format/version/board ID, ordered Excalidraw elements, asset references
  keyed by editor file ID, and canvas background color. Element IDs survive save/load.
  Plain boards use version 1. Annotation layers require version 2 and store their
  name, visibility, lock state and vector strokes in board coordinates. Boards
  containing image stacks use version 3. An empty stack is a rectangle with
  `customData.muraStack: { collectionId, versions: [] }` and no image asset.
  A one-image stack stores the same marker on its native image. Larger stacks
  keep the other images in `versions` and reference their original assets
  alongside the cover's. Earlier version 3 readers reject zero- and one-image
  stacks rather than silently discarding them. Removing the last stack returns
  the board to its ordinary version on save; existing boards need no migration.
- Asset references: SHA-256, MIME type and original creation value. Files contain
  original bytes, not resized exports or base64 strings. Repeated content shares
  an asset file. The first slice supports PNG, JPEG and WebP.
- Original images are kept even after deletion from the current scene, so recovery
  can still load them. Automatic asset cleanup is intentionally not implemented.
- App-profile `project-views/<project-id>-<board-id>.json` contains camera and theme.
  Selection, temporary editor controls and undo history are not project content.
  Copying a project does not copy camera preferences to another machine.
  Details-panel visibility and grid mode are also local application preferences.
  The open-tab list is a local renderer preference per project folder, not project
  content. Closing a tab flushes autosave before removing it; it never deletes a
  board or its assets. Closing all tabs is remembered across app restarts.

Serialization uses stable key order and indented LF JSON. Unchanged board files
are not rewritten; camera-only changes write local preferences, not project JSON.
Excalidraw revision, seed and ordering fields remain intact for compatibility, so
diffs are readable but not guaranteed to contain only human-facing properties.
This is Mura's project format, not a standalone `.excalidraw` export.

No Git commands run automatically. Track the manifest, boards, assets and supplied
`.gitignore`; recovery and temporary files are ignored. Large binary assets may
need a separately configured Git LFS workflow. Git merges of graphical edits are
not conflict-free, and resolving JSON syntax alone does not prove a valid scene.

Switching boards flushes pending edits before loading the selected board and its
assets. One editor is reused with a bounded recent-image cache; undo and selection
are reset between boards. Board JSON is still reread, so caching does not introduce
a second authoritative copy of saved content. Recovery is scoped to the requested board.
Copy board as project... intentionally copies only the current live board, useful
even when its original save destination is broken; copy the project folder to
duplicate the entire project. There is no automatic board/folder deletion.

Mesh cards extend the board format to version 4 only when present. Their poster
uses the ordinary image table; original sources and per-asset storage policies
use a separate project index. See [mesh storage and linked sources](mesh-viewer.md#storage).

## Safety And Recovery

The main process owns project paths selected through native dialogs. Renderer
requests carry an active-session token and board data, never arbitrary filesystem
paths. Every operation checks the trusted main frame. Native save calls are
serialized, and completed older writes cannot mark newer renderer edits saved.
Only new/changed image data is resent across the bridge during ordinary saves.

Each replacement is written to a new file, flushed, then renamed into place.
The previous successful board JSON is kept before replacing changed board content;
no-op/camera saves do not rotate it. This is bounded recovery, not a transaction
across all files, cloud backup, or a guarantee against every power-loss/filesystem
failure. Failed initial creation may leave an incomplete new folder for inspection;
it is not silently cleaned up or reused as if creation succeeded.

Unreadable boards with a valid previous document offer **Restore previous version**.
Choosing it validates the recovery document/media, preserves the damaged current
file alongside recovery, then restores the previous board. Missing media or an
unsupported format fails clearly. Automatic fallback to older or empty data is
not used. Unreadable local camera settings are explicitly warned about and reset
for that view only; the actual board is still loaded from its validated document.
Malformed supported scene structures are rejected before project activation;
canceling recovery leaves the previously open board usable.

Before saving, Mura checks whether the active board or manifest changed externally.
If so it stops instead of overwriting the change. Close Mura before switching Git
branches, editing managed media or opening the same project in another instance.
There is no cross-process transaction lock, filesystem watcher or collaborative
merge support in this slice. Original assets are hash-checked on the first load or
after their file identity, size, or modification/change timestamps change. Warm
switches reuse verified bytes only after those file checks; explicit project open
clears the native image cache. Ordinary autosave does not rehash every unchanged
asset on every note edit. See [tab-cache limits](workbench.md#tab-cache).

Old IndexedDB snapshots are only read. **Open old snapshot** followed by **Save
project** explicitly copies one to the new format without deleting or
overwriting it. Snapshots in the separate experiment/tldraw profiles are not migrated.

## Verification

- Unit tests: original-byte roundtrip, Git-content/camera separation, no-op writes,
  previous-version recovery, external modification rejection, missing media,
  unsupported/unsafe metadata, malformed scene fields, MIME-extension changes,
  failed replacement, coalesced/failed/slow saves, and unavailable-renderer closing.
- Built-app project check: native-dialog-selected creation, autosave, Ctrl+S,
  close/restart flush, session-token rejection, failed-save close protection,
  rescue via Save-as, explicit recovery, moved project, old-snapshot preservation,
  semantic-corruption rejection/recovery and a real renderer-crash close path.
- Existing board check: clipboard, text, wheel/grid behavior, original-image detail,
  transforms, colors and export still tested with the real source-built editor.

Tests use generated images and temporary profiles/projects. Native dialog choices
are supplied by the harness; the test does not automate the Windows folder picker
itself. These checks are not a broad performance or sudden-power-loss campaign.

Verified on 2026-11-15: 33 unit tests, 9 project interaction checks and 10 existing
board checks passed. Type checking and the default build passed. The legacy build
and a development-server renderer smoke were also checked during this slice.

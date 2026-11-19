# Mesh cards in Mura

Proposed for review, 2026-11-19. The goal is to inspect a character on its board
without making ordinary navigation load or render that character. A board can
contain many distinct mesh cards; only the one being inspected is live. This
is not a promise that a particular GPU can orbit any two-million-triangle file
at a particular frame rate.

## On the board

- Import a self-contained glTF 2.0 binary (`.glb`) via file picker or drop in a
  saved project. On an unsaved board, explain that a project must be chosen
  first; do not discard the draft. Unsupported formats, external dependencies,
  unsupported required extensions and failed imports get actionable errors.
- Generate a bounded still image on import, then release the live model. A mesh
  card shows that image and a way to enter 3D. Alone on the board it behaves
  like a reference: select, move, resize, duplicate, undo, and annotate around
  it without loading the mesh. Opening a saved board loads posters, not GLBs.
- Double-click the card or use **Inspect 3D** to open a Three.js viewport at the
  card. Orbit, pan and zoom manipulate the model only while inspecting; the
  board owns those gestures everywhere else. Start framed on the whole model.
  Provide **Frame model**, a way to focus on a point (e.g. the face), and an
  explicit **Use view as preview** action. Escape or Done closes inspection
  without changing the poster or moving the board camera.
- Show authored materials initially. A neutral clay inspection mode can reveal
  surface detail without textures; it never edits the source. Animation
  playback, extra file formats, auto-decimation and a second renderer (PixiJS)
  are not needed for this slice.

## Files and compatibility (proposed)

- Copy the untouched GLB into `assets/<sha256>.glb` in the project. A moved
  source file does not break the card; identical imports share original bytes.
  A project may therefore grow by the size of each distinct original. External
  links would save disk space but break portability and are not proposed.
- The card is a native Excalidraw image with a normal poster asset and typed
  mesh metadata (original hash, display name and optional saved camera). No
  geometry, texture bytes, absolute paths or live viewer state in board JSON.
  Saving a chosen view updates the poster and camera together and is undoable.
- Only boards with mesh cards use board version 4; the project manifest and
  versions 1-3 remain unchanged. This prevents older Mura builds treating a
  mesh board as ordinary images and silently losing its originals on a copy.
  Version 4 still supports existing stacks and annotations. Image-only commands
  must not turn mesh cards into broken mesh references (stacking, clipboard and
  generation inputs in particular). External image copies may use the poster;
  do not paste a purported live card unless its original is available.
- Copy board as project and previous-version recovery must retain the referenced
  original and poster. Do not delete originals on card deletion. A missing or
  unreadable mesh must report which asset failed, not replace a board with an
  empty scene or silently flatten the card into an image.

## Rendering and access

The board draws the poster through the existing editor. Only import or explicit
inspection starts the lazy-loaded Three.js viewer; selection and hover do not.
Use the public editor APIs and an application-owned overlay, not an editor
renderer patch. Avoid concurrent heavy model loads. Render when the camera,
model, size or shading changes, without an idle animation loop. On exit, board
switch, or error, dispose model geometry, textures, materials, decoded images,
controls and pending work. Late loads must not modify a different board.

Keep project ownership in the main process. The typed preload must not accept
arbitrary paths for readback: authorize the active project and model identity.
Resolve only embedded model resources and explicitly bundled, supported codecs;
do not fetch network resources or follow filesystem paths from an imported file.
Save originals before publishing a board reference. Autosaves and ordinary
board switches must not retransmit, decode or hash each entire original.

## Evidence for acceptance

- Test original-byte identity, deduplication, version selection and validation,
  portable project copy, recovery, and explicit failure for invalid input.
- In a hidden Electron window and temporary project, import a generated,
  asymmetric GLB. Verify a visible model in the rendered pixels, camera and
  image changes after real input, a saved poster, and normal board navigation
  after Escape. Reopen from disk after moving the source. Verify that idle
  cards do not request GLB bytes or start a 3D viewer, including on tab switch.
- Verify cleanup on repeat open/close and during an in-flight load. Compare
  two distinct cards, so a test cannot pass by always showing the same model.
- Separately record whether the user's actual heavy character has been tried,
  what GPU/rendering backend was used, and what interaction felt like. No
  large benchmark, real-board modification, or unsupported performance claim.

# Mesh cards in Mura

Proposed for review, 2026-11-19. The goal is to inspect a character on its board
without making ordinary navigation load or render that character. A board can
contain many distinct mesh cards; only the one being inspected is live. This
is not a promise that a particular GPU can orbit any two-million-triangle file
at a particular frame rate.

## On the board

- Add a Blender working file (`.blend`) directly, or a self-contained glTF 2.0
  binary (`.glb`), via picker or drop in a saved project. Offer a per-asset
  storage override at import, before copying any original. On an unsaved board,
  explain that a project must be chosen first; do not discard the draft.
  Unsupported formats, unresolved dependencies,
  unsupported required extensions and failed imports get actionable errors.
- Generate a bounded still image on import, then release the live model. A mesh
  card shows that image and a way to enter 3D. Alone on the board it behaves
  like a reference: select, move, resize, duplicate, undo, and annotate around
  it without loading the mesh. Opening a board displays saved posters first;
  unchanged cards do not load their meshes or start Blender.
- Double-click the card or use **Inspect 3D** to open a Three.js viewport at the
  card. Orbit, pan and zoom manipulate the model only while inspecting; the
  board owns those gestures everywhere else. Start framed on the whole model.
  Provide **Frame model**, a way to focus on a point (e.g. the face), and an
  explicit **Use view as preview** action. Escape or Done closes inspection
  without changing the poster or moving the board camera.
- Show authored materials initially. A neutral clay inspection mode can reveal
  surface detail without textures; it never edits the source. Animation
  playback, formats beyond GLB/Blender, auto-decimation and a second renderer (PixiJS)
  are not needed for this slice.

## Blender WIP workflow (proposed)

- Link `Character.blend` once. Edit it normally in Blender and save (`Ctrl+S`).
  On returning to Mura or reopening the board, check linked source metadata;
  offer **Refresh now** as well. No manual export or Blender add-on should be
  required. The saved file is authoritative, not unsaved viewport changes.
- For a changed, visible card, use an installed Blender in the background to
  prepare a Three.js-readable preview of the saved scene's visible mesh objects.
  Never write to the source. Reuse one derived model per source revision, and
  regenerate posters at each card's saved angle. Skip backup files, coalesce
  repeated saves and run one conversion at a time. Keep the board interactive
  and discard stale results. Off-screen and closed boards can refresh on visit.
- Publish a refreshed view only after conversion and poster generation succeed
  and the source has stayed stable. Keep the last good poster and label it
  stale on failure; offer Retry or Locate source. Do not restart a live orbit
  in the middle of a gesture. A conversion has a real CPU, RAM and disk cost;
  a linked original avoids a project copy, not the cost of deriving a preview.
- Use only a trusted local Blender installation, a fixed Mura-owned conversion
  script and explicitly authorized sources. Disable file-embedded script auto-
  execution before opening the file. Do not install Blender, enable scripts or
  fetch missing resources automatically. Surface missing dependencies or
  unsupported Blender features; the viewer is not a Cycles render. Background
  conversion and fidelity need verification against a real installed Blender.

## Files and compatibility (proposed)

- Each new project defaults to **Link to source**; **Copy into project** is
  available project-wide or per asset. Store a bounded poster either way. The
  Details panel shows both the asset's policy and where its bytes actually
  come from: **Project copy**, **External link**, or **Missing link**.
- **Copy -> Link** changes future imports only. Existing project copies remain
  referenced at their project-relative locations; do not move, delete or
  redirect them to the source that happened to be imported. New files in Link
  mode are referenced at the file the user picked or dropped, not copied.
- **Link -> Copy** collects the project's linked, following-default assets,
  including those on closed boards. Show the number of originals and estimated
  disk space first. Copy the actual source once per distinct content hash into
  `assets/<sha256>.glb` or `.blend`; a derived GLB is not a substitute for the
  Blender original. A `.blend` with unpacked external assets is not necessarily
  portable. Refuse collection with an actionable explanation if dependency
  portability cannot be verified; never claim a partial copy is self-contained.
  Update references only after the required
  copies verify. If a link is unavailable, show which file needs relinking;
  cancellation, failure or interrupted conversion leaves the prior setting
  and usable references intact. Never delete an external original.
- In an individual mesh's Details, offer **Follow project**, **Always copy**,
  and **Always link**. Overrides apply to the asset wherever it appears, not
  to an individual card's poster or camera. **Always copy** copies a linked
  model now. Choosing **Always link** for an existing copy asks for the
  matching external source before redirecting; a project copy is not removed.
  Returning to **Follow project** while in Copy mode collects the asset; in
  Link mode it keeps the current location, just like the project transition.
  Explicit overrides survive ordinary project setting changes. On **Link ->
  Copy**, list pinned links separately: the user can keep them, or explicitly
  include them to make the entire collection portable. Including a pinned
  link changes it to **Follow project**, shown before confirmation.
- Keep a versioned project mesh-source index separate from the existing image
  table and manifest. A card refers to a stable source ID so switching storage
  does not rewrite boards or invalidate their recovery files or undo history.
  Share the same source entry for duplicate cards, but do not merge
  two separately linked files solely because today's bytes happen to match.
  Identical project copies can still share one physical source file. Native grants to
  external files are local to this computer; on a new machine, show the saved
  poster and offer **Locate source** rather than trusting paths from a project.
  A new valid save at the authorized link is an expected update, not a broken
  reference. A copied source remains a snapshot; later external edits do not
  update it. Never silently collect a different revision under a stale poster.
- The card is a native Excalidraw image with a normal poster asset and typed
  mesh metadata (source ID, display name and optional saved camera). No
  geometry, texture bytes, absolute paths or live viewer state in board JSON.
  Saving a chosen view updates the poster and camera together and is undoable.
- Only boards with mesh cards use board version 4; the project manifest and
  versions 1-3 remain unchanged. This prevents older Mura builds treating a
  mesh board as ordinary images and silently losing its originals on a copy.
  Version 4 still supports existing stacks and annotations. Image-only commands
  must not turn mesh cards into broken mesh references (stacking, clipboard and
  generation inputs in particular). External image copies may use the poster;
  do not paste a purported live card unless its original is available.
- **Copy board as project** makes a portable copy of that board's originals
  and posters, including external links; explain the disk cost and stop with
  a specific error if an original is unavailable. The source project and its
  overrides stay unchanged. Previous-version recovery must preserve source
  references and posters. Do not delete originals on card deletion. A broken
  external link is an inspection error, not a reason to discard the board or
  silently flatten the card into an image.

## Rendering and access

The board draws the poster through the existing editor. Only import, a changed
source refresh, or explicit inspection needs Three.js; selection and hover do not.
Use the public editor APIs and an application-owned overlay, not an editor
renderer patch. Avoid concurrent heavy model loads. Render when the camera,
model, size or shading changes, without an idle animation loop. On exit, board
switch, or error, dispose model geometry, textures, materials, decoded images,
controls and pending work. Late loads must not modify a different board.

Keep project ownership in the main process. The typed preload must not accept
arbitrary paths for readback: authorize the active project and model identity.
Resolve only embedded model resources and explicitly bundled, supported codecs;
do not fetch network resources or follow filesystem paths from an imported file.
Save project copies or register explicitly selected external sources before
publishing a board reference. Autosaves and ordinary
board switches must not retransmit, decode or hash each entire original.

## Evidence for acceptance

- Test original-byte identity, deduplication, version selection and validation,
  portable project copy, recovery, and explicit failure for invalid input.
- In a disposable Blender scene, save a visibly changed model to the same
  `.blend` path and verify a refreshed poster and geometry without a user export.
  Test coalesced saves, stable camera, no conversion on an unchanged revisit,
  missing Blender/dependencies and last-good preview on failed refresh. Verify
  copied originals stop following external edits and retain original bytes.
- Test Copy -> Link -> Copy with a pre-existing project copy, new links across
  two boards, and an explicitly pinned link. Verify both keep/include choices,
  per-asset changes, duplicate-card identity, stale/missing sources and failed
  conversion without committing a half-switched project.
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

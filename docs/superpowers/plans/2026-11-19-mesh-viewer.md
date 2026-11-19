# Mesh Viewer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drop a `.blend` or self-contained `.glb` onto a board, inspect one character in 3D, and refresh a linked character after a normal Blender save without a manual export.

**Architecture:** A native Excalidraw image stores the poster, source ID and saved view. Main owns file grants, original storage and Blender conversion. One lazily loaded Three.js viewport handles framing, interaction and poster capture; regular board navigation uses images only.

**Tech Stack:** Existing Electron/React/Excalidraw, Three.js with GLTFLoader and OrbitControls, installed Blender in background mode, Vitest, existing hidden Electron/Playwright harness.

**Spec:** [Approved mesh viewer design](../specs/2026-11-19-mesh-viewer-design.md)

## Global Constraints

- Link by default. Preserve `follow`, `copy`, and `link` per-source policies; never delete an original on a mode change or card deletion.
- Only mesh boards use version 4; unmodified boards and the project manifest keep their formats. No geometry or absolute source paths in board JSON.
- No user board, user mesh, system Blender configuration, legacy editor or Excalidraw source changes in verification. Test windows stay hidden. No bulk benchmark or FPS claims.
- No network dependencies at preview time, file-supplied scripts, arbitrary-path IPC, or silent fallback to empty content. Report errors and retain last-good posters.

## Review Focus

1. Identical bytes at two linked locations can evolve independently; duplicated cards of the same source must not diverge (tasks 1, 4).
2. Save As, recovery and cross-project paste must not create live-looking cards without their models (tasks 1, 4, 5).
3. Blender can replace a file mid-conversion, fail, or finish after a board switch (tasks 2, 3, 4).
4. Missing unpacked dependencies, tampered source metadata and unapproved paths must not trigger unsafe reads or a false portability claim (tasks 1, 2, 5).
5. A viewer can appear closed while controls, textures or renders survive. A test must distinguish real pixels and disposal from a mounted canvas (tasks 3, 6).

---

### Task 1: Source identity and board persistence

**Files:** `src/shared/mesh.ts`, `src/main/mesh/sources.ts`, `src/main/projectFormat.ts`, `src/main/projectStore.ts`, `tests/meshSources.test.ts`, `tests/projectStore.test.ts`.

**Interfaces:** `MeshPolicy = 'follow' | 'copy' | 'link'`; `MeshCard = { sourceId, posterRevision, camera?, shading }`; `meshCard(element): MeshCard | undefined`. `MeshSourceStore` owns `mesh-sources.json` (version 1, project default, sources keyed by UUID); consult machine-local grants scoped to canonical project root, project ID and source ID. No untrusted document can grant access to a path. Store actual source location mode separately from policy.

- [ ] Add assertions for `boardVersion(meshWithInkAndStacks) === 4`, `boardVersion(plain) === 1`, two linked paths with the same bytes having different IDs, and duplicate cards sharing one source. Reject invalid IDs, cameras and on-disk modes. Run `npm test -- tests/meshSources.test.ts tests/projectStore.test.ts`; expect the new tests to fail.
- [ ] Implement the marker, version rule, index validation and atomic source publication. On load/save validate identity and index without loading heavy bytes. Keep records needed by undo/recovery; missing link is not a broken poster. Keep grants outside the portable index. Refuse unsafe project entries or externally changed indexes before writes.
- [ ] Rerun those tests, including opening versions 1-3 without writing any mesh metadata; commit the passing change.

### Task 2: Local source access and Blender preparation

**Files:** `src/main/mesh/{ipc,prepare,blender}.ts`, `scripts/mesh-preview.py`, `src/main/projectIpc.ts`, `src/preload/index.ts`, `src/shared/desktop.ts`, `tests/meshPreparation.test.ts`.

**Interfaces:** `pickMesh(token)` and trusted native-drop registration return opaque candidates; `importMesh(token,candidateId,policy)` registers one source. `prepareMesh(token,sourceId)` returns `{ revision, glb: Uint8Array }` for an authorized, stable source. `checkMeshes(token,sourceIds)` returns lightweight change/status metadata without reading model bytes. Associate late jobs with the initiating token and source revision.

- [ ] Test stale tokens, invented candidate IDs, non-GLBs, external URIs in GLBs, unknown required extensions, missing Blender/dependencies, same-source rapid saves and a canceled/stale result. Assert `maxConcurrentConversions === 1` and `sourceDigestAfter === sourceDigestBefore`. Run `npm test -- tests/meshPreparation.test.ts`; confirm new tests fail.
- [ ] Implement native picker and trusted preload drop-to-grant path, including rejection of synthetic renderer path claims. Validate GLB headers/chunks, required extensions and buffer/image references before any loader resolves resources. Accept baseline embedded geometry/textures; give a specific error for unsupported codecs, never fall back to a CDN.
- [ ] Securely select/detect Blender, spawn hidden with an argument array, offline mode, script auto-execution disabled before load, fixed script and private output directory. Accept only authorized inputs/dependencies; fail clearly rather than automatically trusting external libraries or a project-supplied executable. Export visible mesh content from the saved active scene; do not save back to the source. Key derived output by content revision plus converter version; bound it to the current result per source, not an unbounded history.
- [ ] Verify valid output before/after checking the source identity and timestamps, invalidate superseded work, and retain previous good data on failure. Rerun the preparation suite; commit.

### Task 3: Single Three.js viewer

**Files:** `src/board/mesh/{viewer,resources}.ts`, `src/board/mesh/MeshInspector.tsx`, `src/board/mesh/mesh.css`, `package.json`, `package-lock.json`, `tests/meshViewer.test.ts`, `scripts/verify-mesh-viewer.cjs`.

**Interfaces:** `openMeshViewer(host, glb, options)` returns a disposable handle with `frame()`, `setShading()`, `capturePoster()`, `getCamera()` and `dispose()`. Persist camera position/target and projection parameters relative to a model's framing bounds. Cap poster longest edge at 512 pixels; this does not reduce source resolution.

- [ ] Write failing tests for off-center bounds, planar geometry, a late loader callback after disposal, finite camera values, no continuous idle render and restoring original materials after clay mode. Add a hidden GPU-backed smoke using a generated asymmetric two-material GLB. `npm test -- tests/meshViewer.test.ts` should fail before implementation.
- [ ] Pin Three.js and compatible types; dynamically import viewer code. Size to the overlay, orbit/pan/zoom, pick a point to focus, frame full mesh, capture a poster, handle resize/context errors. Isolate pointer and wheel events inside the viewer only. Dispose controls, observers, pending frames, model/material/texture/ImageBitmap resources and WebGL renderer on exit, including failed or superseded loads.
- [ ] Run unit tests and the hidden smoke: orbit changes rendered pixels, framing works, and all tracked model resources are released. Commit.

### Task 4: Board cards, refresh and inspection

**Files:** `src/board/mesh/{useMeshCards,meshElements}.ts`, `src/board/mesh/MeshCardDetails.tsx`, `src/board/{Board,ItemDetails,useGenerationEditing}.tsx`, `src/board/{imageClipboard,imageStackActions,generationConnections,generationGraph}.ts`, `tests/meshCards.test.ts`, `scripts/verify-mesh-viewer.cjs`.

**Interfaces:** `useMeshCards` integrates native candidates, `workspace.revision`, cancellation and the active source. Imported and refreshed cards use `api.addFiles` and `api.updateScene`, with the source reference, poster revision and saved camera updated as one scene operation.

- [ ] Add failing assertions for independent camera angles on duplicated cards, no mesh load on hover/select, invalid cross-project live paste stripping metadata or reporting an error, and stale completion after board change not touching the new scene. Run `npm test -- tests/meshCards.test.ts`.
- [ ] Connect picker/drop, project-required feedback, import-time policy override, thumbnail, Inspect 3D and double-click. Position the one overlay from public editor coordinates; handle board zoom/rotation and focus restoration. Show Frame, focus-point gesture, shading, Use view as preview, Done and Escape. Preserve the ordinary board controls outside inspection and isolate mesh cards from incompatible stack/generation/image-only operations.
- [ ] On return to the app or board visit, check metadata of visible linked sources; refresh changed ones serially when idle. Provide Refresh now and Locate source. Regenerate each card's poster using its saved view, without turning an automatic refresh into a user camera edit. Avoid replacing the active model mid-gesture. Keep old poster and explain missing, failed or stale status. Do not publish partial cards, and block/settle imports on close or switch through existing workspace guards.
- [ ] Rerun unit tests and hidden import/inspect/refresh/switch checks; commit.

### Task 5: Storage settings and portable copies

**Files:** `src/main/mesh/storagePolicy.ts`, `src/main/mesh/{sources,ipc}.ts`, `src/main/{projectStore,projectIpc}.ts`, `src/board/mesh/MeshStorageSettings.tsx`, `src/board/mesh/MeshCardDetails.tsx`, `src/board/Board.tsx`, `tests/meshStoragePolicy.test.ts`, `tests/projectIpc.test.ts`.

**Interfaces:** `previewStorageChange(token,nextMode,includePinned)` returns an estimate, pinned entries and a revision-bound confirmation ID; `applyStorageChange(token,confirmationId)` stages verified copies then publishes one index update. `setMeshPolicy(token,sourceId,policy)` applies the same rules to one asset. Save As collects the live board's references using the existing native source session, never renderer-controlled paths.

- [ ] Exercise link -> copy with two boards, duplicates and pinned links; verify keep/include, default-change with zero meshes, copy -> link retaining copies, linked or packed/copied `.blend` identity, broken or changed dependencies and interrupted work leaving the previous index byte-identical. Test source-preserving Save As/recovery and explicit disk-cost confirmation. Run `npm test -- tests/meshStoragePolicy.test.ts tests/projectIpc.test.ts`; confirm new assertions fail.
- [ ] Implement the two-stage change with original-byte checks and deduplication. Confirm estimate and asset revisions again before publishing. Unpacked/unverifiable Blender dependencies block collection with guidance. Store originals separately from derived GLBs. Surface policy vs actual location, missing links, estimate and pinned-link choices in project settings and Details. Preserve previous project on failed/canceled copy. No automatic original cleanup.
- [ ] Rerun targeted suites and built-app settings/copy checks; commit.

### Task 6: Real save-to-refresh and delivery

**Files:** `scripts/verify-mesh-viewer.cjs`, `scripts/fixtures/mesh-viewer-blender.py`, `docs/mesh-viewer.md`, `docs/{feature-inventory,project-saving}.md`, `package.json`.

- [ ] Extend the hidden verifier *before marking the feature complete*: generate a disposable `.blend`, import it by link, save a visible edit to the same path with real Blender, simulate focus return, and assert changed poster **and** changed viewer geometry. Confirm multiple saves coalesce, unchanged focus does not convert, and failure preserves poster and camera. Compare two distinct cards. Record actual backend and real vs simulated inputs.
- [ ] Restart and switch tabs with copiable and linked cards, including a missing external source; check zero heavy reads for unchanged idle cards. Exercise saved-angle undo/redo, repeat inspect/close, project portability after moving the source, and no editor/Blender process left running. Add a regression test and fix for any gap; keep existing user data out of the harness.
- [ ] Run `npm test`, `npm run build`, `npm run check:mesh` (the new bounded hidden verifier), `npm run check:project`, and affected board clipboard/stack verification. Document observed results separately from any high-poly interaction that was not exercised. Do not use a user's character without an identified file or present a small fixture as a two-million-triangle performance test.
- [ ] Update usage/limits, review the diff and test evidence, commit scoped changes and push the `codex/` branch. No release and no unrelated working-tree edits.

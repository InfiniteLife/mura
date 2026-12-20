# Mura Feature Inventory

Updated 2026-11-22. This records ideas, not a commitment to implement everything.
Only the first development slice is planned in detail. Revisit priorities as the app is used.

## Purpose And Decisions

- Track game-development progress in a visual workspace, not merely collect images.
- Develop step by step; do not design all future features now.
- Reuse a mature infinite-board editor rather than build a custom board at this stage.
- **Decided:** Product name Mura; repository `InfiniteLife/mura`.
- **Decided:** Electron desktop application.
- **Decided 2026-11-15:** Continue with Excalidraw as Mura's board foundation, retaining the Electron/React application and a narrow maintained renderer patch for image quality. The user accepted this direction after the trial and scaling check. The initial tldraw implementation is on hold; production integration is not complete.
- Windows x64 is the first preview target. macOS and Linux follow after
  native testing. See the [proposed launch plan](launch-plan.md).
- **Required:** Integrate future upstream Excalidraw changes. Keep the source pin and Mura patches separate; review conflicts and recheck behavior before accepting updates.
- **Decided 2026-11-15:** Project folders with Git-readable JSON, separate copied
  originals, stable identities, local-only view settings, autosave/Ctrl+S and recovery.
  See [project saving](project-saving.md); the workbench now manages multiple boards.
- Separate application and repository from Lithweave/Unreal.

## Core Experience

- Infinite board with text/notes and drag/drop of concept art, images, and eventually other files.
- Smooth panning and zooming, comfortable navigation, stable selection visuals.
- Wheel zooms around the pointer down to 1%; Ctrl-wheel makes finer zoom adjustments. Keep drag-to-pan.
- Preserve original image detail; zooming back in must not leave images or notes blurry until hovered.
- Large images should arrive at a sensible displayed size without reducing stored source quality.
- Reliable copying and pasting into the app and out to other applications, including Ctrl+C for images.
- Select one image or mesh card: Alt+C copies its native file path; Alt+Shift+C
  copies its file URI as text. Both are also in Item details. Images use the
  saved project original; mesh cards use the linked or project-owned mesh file.
- Reliable saving, closing, reopening, and media persistence.
- [Live board feed](board-feed.md): an opt-in local workflow can append
  editable labels and original PNGs to the matching open board, one undoable
  batch at a time. No board format change or automatic generation.
- [Board MCP](board-mcp.md): Local agents can read saved board outlines,
  search and preview regions without switching tabs, and append editable
  sections, original images, captions and attached arrows on the open board,
  one undo per call. Read and append is the default. Read and append to any
  board additionally permits grouped sections on inactive boards without
  switching tabs or changing editor undo history. Settings > Agents remembers
  each project's access on this computer, independently of Show all tools and Tripo Studio.
- Desktop and Windows Start-menu launch, following the current local checkout as
  it is updated. An open window is not restarted; close/relaunch applies changes.
  Taskbar pinning must retain Mura's identity and launch the same current-version launcher.
- Multiple saved boards and tabs within the application.
- [PDF documents](pdf-viewer.md): drop a PDF or choose **Import ▾ > PDF document**.
  The board shows a first-page card; double-click opens the original in an offline
  reader tab with selectable text and document-wide Ctrl+F.
- Keep a single editor for frequent tab switching. Image-heavy boards open with
  lightweight references to verified project originals, and load the images
  around the current view. Recently visited areas stay ready for a return pan or
  zoom while they fit the image budget. Overviews use small in-memory rasters;
  close-ups use original pixels, automatically sharpening after a cache miss.
  Small boards retain the bounded image cache. Saved board JSON and original-file
  metadata are still checked on each switch.
  All four cache limits are configurable in the app and saved locally per computer.
- Close board tabs without deleting their saved boards; reopen from the sidebar.
  Tabs support right-click actions and remember which boards are open locally.
  Project autosave is on by default, and pending edits save before a tab closes.
- Inactive boards may remain unloaded. Hundreds of high-resolution images do not all have to be resident at once.
- Dark appearance, with Kanvaz's style preferred over tldraw's default white appearance.
- Visible independent Grid snap and Object snap toggles in the bottom panel.
  Object alignment uses native guide lines while dragging. Preferences are local
  and survive tab switches/restart; dotted alignment guides remain a possible refinement.
- Ctrl+left-click adds/removes individual images from a multi-selection, including
  grouped output images. Ordinary dragging moves that selection together.
- Zoom-dependent snapping is requested for evaluation: finer steps when zoomed in, coarser when zoomed out, not merely hiding grid lines.

## Interface Direction

Preferences confirmed after the three visual concepts (2026-11-15); these are
design requirements. The initial implementation is documented in [workbench](workbench.md).

- Combine the second concept's project organization with the third concept's
  item-information panel. Exact colors, typography and dimensions remain open.
- A left sidebar must organize boards within folders, rather than only show a
  flat board list. This does not yet specify a mapping to operating-system folders.
- Rename boards/folders, drag them into folders or back to the root, and show
  right-click action menus. These operate on the existing logical folder tree.
- Notes should sit alongside reference images on the board. Rich notes/checklists
  remain a design detail, not a separate task-management subsystem.
- A right-hand details panel shows information about the selected item, such as
  source image dimensions versus its displayed size. Exact fields remain open.
- Rename image items from the details panel, preserving original files and image
  quality. F2 on one selected image opens that field and selects the name without
  its extension. Enter, Save name, or clicking away commits; Escape/Cancel discards.
  Names are saved with the board and support undo/redo.
- A visible Details toggle in the bottom bar shows or hides that panel, allowing
  more canvas space when details are not needed.
- Prefer the second concept's subtle dotted grid over the third concept's solid
  grid lines. Grid appearance and the existing zoom-dependent snapping requirement
  are separate concerns; the exact controls remain a design detail.

- **Layers:** open the bottom-right Layers button or switch tabs beside Details.
  Click Annotations to draw over the board; the pen and eraser target that layer.
  Add layers with +, rename/clear/remove through the row menu, and toggle visibility
  or locking on each row. Clear and Remove require confirmation. Undo layer edit
  restores those changes during the current board visit. Select Board content to
  return to native board drawing. Reference images, shapes and notes stay on the
  base board; this is not a general-purpose object stacking panel.
  [Approved Layers concept](designs/layers-concept-2026-11-17.png).

## Future Possibilities

- [Mesh cards](mesh-viewer.md) support linked Blender scenes and self-contained
  GLBs, still posters, and a single on-demand Three.js inspector. Mesh animation
  playback and video remain future possibilities.
- Tabs for small playable prototypes or mini-games, then move successful ideas into Unreal.
- Tabs for other development tools. Embedding arbitrary native applications is not promised.
- Full ComfyUI graph editing and remote models. The existing image-pipeline demo remains a separate reference.
- Cloud synchronization. Backup, own-device sync, and realtime collaboration are distinct and not yet chosen.
- More progress-tracking tools as needs become clear; no task-management schema has been requested yet.

## Generation: First Slice

- **Unified image node (2026-11-29):** Codex, ComfyUI and Tripo share one Provider
  dropdown, board input wires and grouped image results. Tripo retains its model
  controls, 1-4 image count, native billing confirmation and task recovery.
  Existing Tripo image steps remain intact with an explicit undoable conversion;
  turnaround, mesh and processing nodes remain separate. No bulk board migration.

- **Optional built-in tool:** Settings > Tools controls image generation across
  boards on this computer. New profiles start without generation controls;
  upgrading keeps them available. Show all Mura tools also opts into future
  built-in tools, not provider installations. Shared boards keep their result
  images and generator setups either way. This is not a third-party plugin API.

- **Convenience follow-up:** Named workflow library with prebound Z-Image/Qwen
  presets and saved custom workflows; advanced import remembers its folder.
  Existing ComfyUI installations/models can be reused, including 3D Gen Studio.
  AI connections is accessible in the header, with Start ComfyUI, a dedicated
  workflow editor tab that stays loaded when switching boards, **Use on board**
  to capture its live workflow as a generation node without exporting, progress/failure
  feedback, and opt-in startup (disabled by default). Guided
  installation adds a reviewed, pinned Windows/NVIDIA portable package and
  Z-Image starter models, reusing existing matching files. No board-format migration.

- **Implemented:** Compact generation nodes accept ordinary board text, notes,
  and images through explicit drag-to-connect handles; results are normal images
  that can feed another node. Ordinary dependency arrows do not execute work.
- Node/provider/workflow settings use the existing Details panel. The canvas
  shows only identity, connections, Generate/Cancel, and progress.
- Selected concept C: new pill nodes, curved connections, grouped multi-image
  strips, whole-strip input handles and undoable Expand to board. Original bytes
  and existing node geometry remain unchanged.
- Generation wires are attached connections, not independently movable drawing
  objects. Hover highlights their items; endpoint drags reconnect or disconnect
  on an empty drop. Incoming links use separate attachment points so each can be
  grabbed independently. Alt+left-click disconnects directly; right-click
  Disconnect and Escape/Undo are also supported.
- Connected setups copy/duplicate with internal wires, including native Alt+drag.
  Details labels Prompt/Image slots and reorders inputs without reconnecting.
  Image context actions create an edit node with remembered editing settings;
  result images can visit their producing generator and return with Alt+Left.
- Quiet bottom-bar progress/completion indicator; Alt+J visits the active/latest
  job and Alt+Left restores the previous board and exact view, including closed
  tabs in the open project. No completion pop-ups or automatic camera movement.
  Ready counts follow remaining images, not historical output counts; deleted
  results stop advertising readiness. Imported history is verified when a board
  is visited rather than loading every board's images on startup.
- Unload models requests cached ComfyUI memory release while keeping the server
  running. Queued/running server work blocks it; no other app's memory is touched.
  A stopped server is a harmless no-op. Action errors use dismissible eight-second
  notifications with full details in the bottom-bar session Log, not top banners.
  Failed runs use this same temporary feedback instead of permanent canvas or
  activity warnings; the node's Details retains the failure and allows retry.
- Separate Codex sessions are acceptable and now verified with ChatGPT login;
  local ComfyUI API-format workflows are also verified with real text/image inputs.
- Generation stays outside the renderer. ComfyUI sampling progress is real;
  other stages are indeterminate. No FPS or stutter-free guarantee is claimed.
- Results stay tied to their original project/board, survive switching tabs,
  and are acknowledged only after autosave. Existing board format is unchanged.
- Full workflow editing, automatic graph execution, remote endpoints, and
  user-configurable general MCP connectors remain deferred; MCP is lower priority.
- See [generation](generation.md) for setup, local models, limits, and recovery.

## Tripo: Board Steps

- **Studio MCP** exposes 20 independent image, modeling, processing, animation and export steps, plus scoped account tools. Choose it separately from the developer API. Studio turnaround/split/upscale return images to the board; text-to-image and prompt-based image editing use the API. H3.5 Preview is in web Studio, not the current MCP geometry enum. Mura keeps results locally and can look up an uncertain submission without paying for another one.

- Settings > Tools > Tripo enables independent image, turnaround, mesh,
  processing, animation and export steps. Each step has named board inputs,
  model-specific settings and an explicit submit action. See the
  [controls by operation](tripo-controls.md) and [board workflow](tripo.md).
- In image generation Details, the artist chooses **1, 2, 3 or 4 output
  images** before running, independently of reference-image count. Name the
  quantity on the Generate button. Where one output requires one API request,
  Mura shows the number of API tasks before submitting and keeps successful
  outputs if another fails. [Studio image controls](https://www.tripo3d.ai/product-doc/model-generation/image-preparation)
  and [API image request](https://developers.tripo3d.ai/en/docs/generation-text-to-image).
- Preserve the original mesh and each chosen retry as separate versions. The
  requested Studio workflow is **the original plus three creative retries**;
  the [allowance depends on the Studio plan](https://www.tripo3d.ai/pricing).
  Offer **Retry mesh** with the number remaining when Tripo exposes both the
  allowance and the action; otherwise let the artist use their retries in Studio.
  Do not spend a retry automatically or label a new paid API generation or a
  resumed download as an included Studio retry.
- On a generated mesh's **Item details**, **Open in Tripo Studio** opens the
  model-specific editor link attached by the artist in the default browser for operations such as
  [regenerating a selected region](https://www.tripo3d.ai/tutorials/mesh-game-character-p-2)
  or Smart Segmentation. It is distinct from local **Inspect 3D**. The documented
  [API task result](https://developers.tripo3d.ai/en/docs/task-query) does not
  establish an editor link or retry balance. Verify a supported link first;
  otherwise offer to attach the artist's Studio editor link. Never open a
  guessed URL, substitute the temporary GLB download, or make the asset public.
  A GLB exported after Studio editing can be imported as a separate version;
  there is no automatic sync. [Smart Segmentation also has a public API](https://developers.tripo3d.ai/en/docs/mesh-smartsegment).

## Dependencies: Future Capability

- Connect nodes to represent dependencies. A dedicated Dependencies tab is the
  user's proposed view, not yet a finalized interface or implementation choice.
- Show or hide dependency connections on the board itself without removing them.
- When a dependency points to another board, clicking its arrow should open that
  board. Focusing the destination item is a proposed navigation refinement.
- Define what may be a node (individual board items, whole boards, or both) before
  implementing this feature. Dependency meaning and execution behavior remain open;
  do not silently equate these links with the earlier ComfyUI-style workflow idea.
- Design recommendation for the storage discussion: use stable board/item identities
  so future links survive renaming and moving boards between folders. The board
  overlay and graph tab should be views of the same connections, not independent
  copies. No graph framework or persistence schema is approved by this note.

## PureRef: Lower Priority

- Original idea: drop a `.pur` file, show a preview linked to the source, open in PureRef, and refresh after edits.
- The user subsequently deprioritized direct import/synchronization.
- Always-on-top, focused/locked viewing, and selected-image overlays remain possibilities.
- For an overlay, selected images retain their opacity while the board background and controls disappear.
- Copying images into PureRef and using its existing functionality is an acceptable workflow.

## Experience And Constraints

- Image size picker: Alt+click samples displayed width/height in board units;
  Alt+R fits each selected unlocked image inside that size, preserving its current
  proportions, center, crop, rotation and original asset. The session-only size
  buffer works across boards. Alt-drag still duplicates; resizing and attached
  arrows undo together. The Details panel explains these shortcuts. **Auto-fit imports**,
  immediately left of Grid snap, applies the same fit to new file imports, drops,
  and external image pastes. It defaults off and is remembered locally. With no
  size picked this session, imports use their usual size. Pasting copied board
  items keeps their existing geometry.
- Single-image Ctrl+C offers a full-resolution PNG to external apps rather than
  plain-text board JSON. Private clipboard data preserves its geometry, name and
  generation provenance when pasted into Mura. Mixed-item/connected-setup copying
  retains native scene semantics. JPEG/WebP clipboard images convert to PNG at
  source resolution without replacing the stored original.
- Selecting only multiple images and pressing Ctrl+C copies separate original
  files, not a combined image or JSON text. The image context menu offers the same
  operation. Mura paste retains their relative layout and properties. Destination
  apps must support file pasting; Windows' native multi-file clipboard is verified.
  Named temporary exports retain original PNG/JPEG/WebP bytes, reuse content-based
  paths and remain available after Mura closes. These are disposable copies, not
  linked project assets; no board-format change.

- Previously considered Excalidraw, Konva, and Kanvaz. Kanvaz is the application, not the Konva library.
- The user's [Kanvaz feedback](https://github.com/p4inz-code/kanvaz/issues/18) documents blur, flicker, PureRef import trouble, and the overlay idea.
- The user also found copying images out inadequate. These are acceptance concerns, not proof of an Electron limitation.
- No elaborate preliminary benchmark campaign. Use a small functional check and normal interaction; do not invent FPS or image-count guarantees.
- Patched Excalidraw trial feels usable with a few images, but the user reports some panning choppiness. Track this without assuming a web-framework frame-rate cap or blocking progress on a long benchmark project.
- A user-approved [scaling check through 128 image references](research/2026-11-15-excalidraw-image-scaling.md) shows no sharp slowdown in the tested overview; it does not resolve the reported choppiness or promise consistent high-refresh presentation.
- Keep original files and user-authored work safe. Never assume a prototype may be overwritten.
- Mura's original code and documentation use [Apache 2.0 with the Commons Clause](../LICENSE).
  The project is source-available. Third-party terms, including tldraw's, remain separate.
- The user dislikes tldraw's production-license warning and required hobby-license branding. Prefer evaluating permissively licensed foundations; this is not approval to conceal required notices.
- [Board-engine review](research/2026-11-14-board-engine-review.md) records the Excalidraw and custom-board tradeoffs, including stable-version import limits.
- [Excalidraw feasibility trial](research/2026-11-14-excalidraw-trial.md) records actual interaction checks and remaining rendering limitations. It preceded the user's subsequent engine choice.
- [Targeted renderer trial](research/2026-11-14-excalidraw-renderer-patch.md) restores tested high-resolution detail and raster colors with a small SDK override. The source-patched direction is now accepted; production readiness, durable storage, and consistent high-refresh presentation are not established.

## Still Open

- Visual identity.
- Future storage migrations, external-file linking, and richer project management;
  the initial save format copies originals into a project folder.
- Cloud provider, account model, synchronization/conflict behavior, and collaboration scope.
- Exact 3D formats, embedded prototyping tools, and additional generation providers.
- Dependency and notice review for the actual downloadable packages before distribution.

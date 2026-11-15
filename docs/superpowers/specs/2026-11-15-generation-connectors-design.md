# Mura Generation Connectors

Status: proceed. On 2026-11-15 the user delegated review and execution while away
from the computer: keep working and adjust later. Implement this first slice,
preserving the explicitly stated data and installation boundaries.

## Outcome

Use ordinary Mura text/notes and images as connected inputs to a generation node.
Run Codex image generation or an existing ComfyUI workflow from Mura, and bring
the resulting original-resolution images back onto the originating board.

The user accepted a separate Codex session rather than controlling the existing
desktop chat. They authorized installing a separate ComfyUI and downloading
models when necessary. Preserve existing boards, installations, and unrelated
working-tree changes.

## First Delivery

- A generation card on the existing Excalidraw board, with connected text and
  image inputs. The card's controls live in Mura's details panel rather than in
  a replacement editor.
- Create a card from selected inputs, inspect its connections, add/remove inputs,
  select Codex or ComfyUI, and explicitly run it. Connected result images can be
  inputs to another card. Running one card does not automatically run a whole
  graph.
- User refinement: the primary interaction is dragging a small connector from an
  existing text/image item to a compact generator card. Keep settings in Details,
  not a large form on the canvas. Output images can be connected into a later edit
  node along with edit instructions. Show per-node progress, using real ComfyUI
  step counts when available and indeterminate Codex activity otherwise. Do not
  claim a percentage the provider did not report. Keep provider work off the UI
  thread and avoid reserializing images on pointer movement.
- Editable provider/workflow settings belong in the same Details panel. Expose
  scalar and enum workflow controls (including seed, steps, dimensions, and models)
  from the live catalog; keep the canvas card compact.
- Connections used for generation are marked explicitly. Ordinary arrows and
  organizational dependency links never trigger work.
- Status, cancellation, and actionable errors. Editing inputs never automatically
  starts a paid or resource-intensive job; reruns create new images, not overwrite
  the previous output.
- Generated images are normal Mura images: preserved originals, sensible display
  sizes, copy/paste, rename, autosave, and reopen.
- A ComfyUI workflow is one node with exposed prompt/reference inputs. Individual
  third-party ComfyUI widgets, the embedded full ComfyUI editor, cross-board
  dependency navigation, and generic user-configurable MCP connectors remain later
  capabilities, not part of this first delivery.

## Codex

Use a separately owned local `codex app-server` process over standard input/output.
Use the installed Codex and its normal ChatGPT sign-in, not copied credentials,
desktop UI automation, or a silently substituted API-key route. Surface missing
installation, sign-in, unavailable image generation, and usage-limit errors.

Use an isolated work directory and a dedicated conversation for each generation
operation. Send only the explicit prompt and connected reference images, not the
entire board or unrelated project files. Do not grant unrestricted shell or
filesystem access just to generate an image. Request the built-in image tool;
failure must remain visible rather than using Python, a paid API, or SVG as a
fallback. Import only image-generation outputs, not arbitrary files suggested by
assistant prose.

A read-only probe on this machine found ChatGPT sign-in, enabled image generation,
and `modelProvider/capabilities/read` returning `imageGeneration: true`. The
installed protocol reports image-generation results with `savedPath`, `fileId`,
or inline image data. Actual generation and artifact delivery still require a
live check.

## ComfyUI

Connect to an explicitly configured server. The initial verification uses a local
installation and local models, not a hosted paid partner node. Prefer an existing
working installation without changing it; otherwise install a separate copy.
Do not auto-install custom nodes or models when opening a board.

Import a ComfyUI API-format workflow JSON through a native file picker. Expose
selected text and image inputs in the details panel using the live node catalog
to validate types and available values. Preserve the complete workflow rather
than reducing it to a hard-coded text-to-image script. Clearly reject unsupported
frontend-only workflow formats with instructions for exporting API format.

Upload references, submit a filled workflow, track the returned prompt identity,
and collect its image outputs. Report absent nodes/models and connection failures.
Cancellation must target only Mura's queued job; never blindly interrupt another
user's current ComfyUI job. Authentication/secrets belong in local settings, not
board JSON. Initial local-only support must be explicit if remote authentication
is not implemented.

## Ownership And Saving

The Excalidraw scene remains the authoritative board. Mura owns generation
semantics and execution outside the editor. Prefer public APIs and existing
element extension fields; no new Excalidraw source patch is planned.

Proposed storage: generator configuration, explicitly typed connections, and
result provenance use namespaced, versioned `customData` on normal board elements.
Workflow JSON is configuration data, never executable JavaScript. Existing
version-1 board serialization preserves these fields, so no board migration or
new project format is needed. References use stable item IDs, not names. Old
boards remain unchanged until edited. Credentials and machine paths are not
portable board configuration.

Native generation jobs own immutable copies of the inputs captured at Run and
remember the project, board, generator, and run identities. Results cannot be
inserted into whichever tab happens to be active when a job finishes.

Completed output is staged durably outside the live scene. The originating board
imports and autosaves it through the existing save path; if that board is closed,
the result waits for it and the UI explains this. An import is acknowledged only
after saving succeeds. A stable run identity prevents duplicate insertion after
restart. Switching projects must never mix results. Deleted generator cards do
not silently discard successful output; it remains available for explicit import.

Running jobs are not silently restarted after app exit. Mark interrupted work
clearly and preserve completed artifacts. Do not write scene changes behind an
active renderer or bypass the existing autosave queue.

## Settings And Safety

Add generation connection settings alongside the existing cache preferences.
Keep connection preferences local to the computer. Validate every native request
and restrict renderer access to purpose-built methods, not generic shell/file
operations. Use native file selection for workflows and configured executables.
Keep child processes hidden and owned, and terminate only processes Mura started.

## Verification

- Focused tests for graph input resolution, malformed configuration, job identity,
  result deduplication, provider failures, and staged-result recovery.
- Electron interaction check: create a text/image connection, run, switch boards,
  return, import result, and reopen the saved project. Check existing clipboard,
  save, and tab behavior proportionally.
- One real Codex image-generation round trip, using ChatGPT sign-in and the actual
  image tool. Record the image and provider completion, not just assistant text.
- One real local ComfyUI workflow round trip initiated from Mura, with original
  output imported and saved. Include a connected image input when the selected
  workflow supports it; otherwise verify a second image-input workflow.
- Distinguish simulated tests, live provider results, and visual inspection. No
  broad performance campaign or release publication.

## Delivery

Implement in small reviewed steps: provider/artifact probes, scoped job handling,
board controls and connections, ComfyUI configuration, and end-to-end checks.
Keep approved changes committed and pushed. Preserve the pre-existing dirty files
in the legacy tldraw application.

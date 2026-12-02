# Generation Connectors Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for native execution,
> followed by one independent whole-change review. The user delegated decisions
> and asked us to continue without interactive design/plan review.

**Goal:** Run Codex image generation and a local ComfyUI workflow from connected
Mura board items, preserve the results, and reopen them reliably.

**Architecture:** Mura owns typed generation cards and connections in existing
element customData. Native provider adapters execute immutable requests; a small
durable job store stages outputs for the originating board's existing autosave
path. No Excalidraw fork changes or project-format migration.

**Tech Stack:** Existing Electron, React, TypeScript, Vitest, Playwright; installed
Codex app-server over stdio; ComfyUI HTTP API on an explicitly configured endpoint.

**Spec:** ../specs/2026-11-15-generation-connectors-design.md

**Execution:** Implemented and verified 2026-11-15/16. The checklists below are
the original task briefs; completion evidence and final review decisions are in
`../../research/2026-11-15-generation-connectors.md`. Provider setup and user-facing
instructions are in `../../generation.md`. No project format migration or
Excalidraw patch changes were needed.

## Global Constraints

- Never silently substitute a paid API or generated code for actual image output.
- Preserve originals, existing boards/installations, and unrelated dirty files.
- Generation is explicit; ordinary arrows and dependencies are not executable.
- Capture project, board, generator, and run identity before provider execution.
- Native operations stay behind purpose-built trusted IPC. No renderer shell API.
- Keep credentials/machine preferences outside project JSON.
- Only API-format ComfyUI workflows in this slice; explain unsupported exports.
- Commit and push approved work, but do not publish a release.

## Review Focus

- Switching/closing boards or projects while generation runs must not misplace output.
- Failed saves/restarts must retain staged results without inserting duplicates.
- Copied/deleted cards or inputs must not use stale relationships silently.
- Provider cancellation must not kill unrelated Codex or ComfyUI work.
- Untrusted workflows, output paths, and malformed IPC must not expose native access.

## Task 1: Graph And Configuration Contracts

Files: `src/shared/generation.ts`, `src/board/generationGraph.ts`,
`tests/generationGraph.test.ts`.

Interfaces: `GenerationConfig`, `ComfyWorkflow`, `GenerationRequest`, `GenerationJob`,
`GenerationSettings`; `resolveGeneration(elements, files, generatorId)` returns
an immutable prompt/reference request, resolving only explicitly marked links.

- [ ] Write focused tests for connected notes/images, normal-arrow exclusion,
  deleted inputs, duplicate inputs, malformed configuration, and original bytes.
- [ ] Run `npm test -- tests/generationGraph.test.ts` and observe missing behavior.
- [ ] Implement validated contracts and input resolution with stable element IDs.
- [ ] Run focused tests and typecheck; commit the independently testable contract.

## Task 2: Native Provider Adapters

Files: `src/main/generation/codex.ts`, `src/main/generation/comfyui.ts`,
`src/main/generation/settings.ts`, `tests/generationProviders.test.ts`.

Interfaces: providers accept prompt, explicit reference paths, settings, AbortSignal,
and a progress callback; return verified image bytes and optional revised prompt.
Settings read/write uses the existing atomic-write convention.

- [ ] Test JSON-RPC failure/exit/output handling using a bounded fake child, and
  ComfyUI upload/submit/history/errors using a local HTTP fixture.
- [ ] Observe failures, implement adapters, and rerun tests. Disable inherited
  unrelated Codex MCP tools; reject non-image output and unsupported workflow formats.
- [ ] Check local ComfyUI catalog/input validation and cancellation ownership.
- [ ] Record real provider probes separately from simulated tests; commit adapters.

## Task 3: Durable Jobs And Trusted IPC

Files: `src/main/generation/jobs.ts`, `src/main/generation/ipc.ts`,
`src/shared/desktop.ts`, `src/preload/index.ts`, `src/main/index.ts`,
`src/main/projectIpc.ts`, `tests/generationJobs.test.ts`.

Interfaces: job store start/list/cancel/readOutput/acknowledge methods; typed
renderer methods use active project tokens and opaque job IDs, not arbitrary paths.

- [ ] Test immutable origin/input capture, atomic output staging, restart recovery,
  wrong-project access, duplicate acknowledgement, and cancellation.
- [ ] Observe failures; implement bounded single-active generation and durable
  pending outputs. Never write behind an active renderer's save queue.
- [ ] Acknowledge import only after the originating scene is saved. Mark interrupted
  runs explicitly on restart; retain finished output. Run focused tests and commit.

## Task 4: Board Workflow UI

Files: `src/board/generationElements.ts`, `src/board/GenerationPanel.tsx`,
`src/board/useGeneration.ts`, `src/board/GenerationSettingsDialog.tsx`,
`src/board/Board.tsx`, `src/board/useProject.ts`, `src/board/style.css`,
`scripts/verify-generation.cjs`.

Interfaces: create a generation card from selection; explicit connect/disconnect
actions create marked arrows; panel edits config through Excalidraw public APIs.
`useProject.flush()` confirms successful autosave for result acknowledgement.

- [ ] Add an Electron interaction check for creating a card, connecting note/image,
  editing provider settings, running, switching boards, importing, and reopening.
- [ ] Observe missing UI; implement cards, connection actions, provider controls,
  workflow file selection/binding, status, cancellation, and pending-result handling.
- [ ] Preserve prior results, show input identity, and explain stale/missing inputs.
- [ ] Run UI checks, existing save/tab checks, full unit suite, and build; commit.

## Task 5: Real End-To-End Delivery

Files: workflow examples under `examples/generation/`, focused verification script,
`docs/generation.md`, feature inventory, roadmap, and probe report.

- [ ] Run actual Codex generation from Mura using connected references; verify
  saved image bytes, board placement, and reopen. No substituted provider output.
- [ ] Run a real local ComfyUI workflow from Mura with text and image inputs;
  verify progress, original output, board switching, and saved project reopen.
- [ ] Inspect the real UI/output and run an independent code review. Fix material
  findings with reproducing tests, then run full tests/build and focused regressions.
- [ ] Update documentation, commit, push, and verify remote HEAD. Report exact
  boundaries and remaining deferred capabilities; only then complete the goal.

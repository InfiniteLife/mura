# Convenient ComfyUI Setup Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for native execution.

**Goal:** Make local generation a named-workflow selection instead of repeated
file browsing, while reusing installed ComfyUI and models.

**Architecture:** Extend the existing native generation boundary with installation
discovery/lifecycle and a small workflow library. Keep connection preferences and
library entries local; keep graph snapshots in existing board customData.

**Tech Stack:** Electron, TypeScript, React, existing Vitest/Playwright checks.

**Spec:** `docs/superpowers/specs/2026-11-16-comfy-convenience-design.md`

## Global Constraints

- Automatic ComfyUI startup is disabled by default.
- Do not upgrade or mutate existing third-party environments or copy models.
- No arbitrary renderer-supplied paths, commands, or remote endpoints.
- Keep board format version 1 and existing generation/output durability.
- Preserve unrelated legacy-renderer changes in the worktree.

## Review Focus

- Old local preferences must retain their URL and must not start a server.
- Concurrent starts must not launch competing GPU processes.
- A missing installation or occupied endpoint must give actionable feedback.
- A library update must not change an existing board's workflow snapshot.
- Late asynchronous selection/inspection must not overwrite a newly selected node.

## Task 1: Installation Selection And Lifecycle

Files: `src/shared/generation.ts`, `src/main/generation/settings.ts`,
`src/main/generation/installations.ts`, `src/main/generation/localComfy.ts`,
`src/main/generation/ipc.ts`, `src/shared/desktop.ts`, `src/preload/index.ts`.

Interfaces: `ComfyInstallation` describes a native-authorized installation;
`ComfyStatus` reports stopped/starting/ready/failed. `ComfyService.start(settings)`
deduplicates starts; `autoStart(settings)` only acts when enabled.

- [x] Test legacy settings and autostart default; fake installation layouts,
  missing interpreter, prepared launch paths, and concurrent/reused starts.
- [x] Implement bounded detection, native folder selection and persisted IDs.
- [x] Implement nonblocking startup/status; preserve manual URL usage and safe
  provider cancellation. Logs and Mura-owned scratch files stay outside 3D Gen Studio.
- [x] Run focused tests and typecheck; commit this native slice.

## Task 2: Named Workflow Library

Files: `src/main/generation/workflowLibrary.ts`,
`src/main/generation/comfyui.ts`, `src/shared/generation.ts`,
`examples/generation/`, generation IPC and preload.

Interfaces: library summaries list stable ID/name/description/readiness;
loading by ID returns a copied, validated `GenerationConfig.workflow`.

- [x] Test built-in bindings, saved custom workflows, unchanged node snapshots,
  missing models/nodes, and remembered import directory.
- [x] Add curated Z-Image and Qwen presets using installed model filenames.
- [x] Implement local atomic library saves and bounded readiness checks against
  one server catalog per list request, not per board frame.
- [x] Run focused tests and typecheck; commit library support.

## Task 3: Simple Controls And Verification

Files: `src/board/GenerationSettingsDialog.tsx`,
`src/board/GenerationPanel.tsx`, `src/board/Board.tsx`,
`src/board/ComfyConnection.tsx`, `src/board/generation.css`,
`scripts/verify-generation.cjs`, docs.

- [x] Add an accessible installation selector, Start ComfyUI, startup opt-in,
  status, and access to connection settings without creating a node.
- [x] Replace primary API file picker with a named library; keep import/save and
  one-time binding configuration under Advanced. Preserve latest node edits.
- [x] Verify saved selection, disabled-by-default startup, named workflow loading,
  exact input binding and output persistence in an isolated Electron profile.
- [x] Verify real startup of the existing 3D Gen Studio environment and one image
  job, with no dependency/model installation. Record limitations, run all tests
  and build, review the final diff, commit and push.

## Task 4: Guided Installation

- [x] After first-slice verification, inspect the supported local install path,
  official pinned downloads and hardware compatibility; scope an independent
  guided-setup implementation. Do not claim the overall convenience goal complete
  until this remaining step is implemented and verified or the user defers it.

Scoped in `2026-11-16-comfy-guided-installation.md`; implementation remains open.
First-slice evidence and limitations: `docs/research/2026-11-16-comfy-convenience.md`.

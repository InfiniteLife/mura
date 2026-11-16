# Quiet Generation UI Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation with focused failing-first checks and one final review.

**Goal:** Deliver the user's selected concept C and unobtrusive job progress with jump-and-return navigation.

**Architecture:** Keep Excalidraw elements, original images, native generation jobs and the existing save format authoritative. Render compact controls and result-strip outlines as lightweight overlays. A local, session-only return bookmark restores the board ID and camera after an explicit job jump; no camera movement occurs merely because a job finishes.

**Tech Stack:** Existing Electron, React, TypeScript, Excalidraw public APIs and Playwright verification.

**Spec:** User-approved concept C in this chat, plus the explicit request to implement a bottom progress circle, job shortcut, return shortcut and cross-board navigation. Document review was previously delegated; do not restart the interview.

## Global Constraints

- No board format migration or upstream editor changes.
- Existing node bounds and user-arranged images are preserved; new nodes use compact pill proportions.
- Result strips use normal original-quality images and existing Excalidraw groups. Ungrouping releases them into ordinary board items.
- Single-image and whole-group connections reuse explicit image inputs, not automatic multi-step execution.
- Current connector limits remain: one running job and at most eight outputs. No new queue or batch execution engine.
- Progress percentages come only from the provider. No pop-ups, sound or automatic viewport jumps.
- Alt+J visits the active/latest job; Alt+Left returns to the previous board and exact camera. Scope is the open project, with a session-only return point.
- Leave the four unrelated legacy edits and user's running app/profile untouched.

## Review Focus

- Multiple output dimensions and reruns must not overlap or duplicate on reopening.
- Existing nodes, moved images and ordinary arrows must not be silently rewritten.
- A result finishing on another board must remain visible in the bottom bar and import only into its owner.
- Switching must finish saving before camera navigation; failed saves, deleted boards/nodes and pending imports must not strand navigation.
- Panning must update one overlay transform without rebuilding image data; keyboard shortcuts must not hijack text editing/dialogs.

## Task 1: Compact Nodes And Result Strips

Files: `src/board/generationElements.ts`, `generationLayout.ts`, `GenerationOverlay.tsx`, `generation.css`; focused layout tests and `scripts/verify-generation.cjs`.

- [x] Add failing checks for strip bounds/layout, compact nodes, multiple image outputs and group reuse.
- [x] Implement new pill nodes, quiet curved connections and below-node original-image strips using existing groups. Expose individual/group handles and Expand to board; settings remain in Details.
- [x] Verify pointer connections, output hashes, nonoverlapping reruns, undo/group behavior and reopening without duplicates in the existing isolated app check.

## Task 2: Quiet Completion And Return Navigation

Files: new `src/board/GenerationActivity.tsx` and `useGenerationNavigation.ts`; `Board.tsx`, `useGeneration.ts`, `useProject.ts` and narrowly affected callback types.

- [x] Add failing integration checks for same-board and cross-board jump/return, provider progress and terminal status.
- [x] Add a bottom progress ring and persistent finished/error state. Capture a return bookmark only on an explicit jump, wait for board adoption/import, then focus its images or generator. Never navigate on completion alone.
- [x] Support Alt+J and Alt+Left with editing/dialog guards. Surface failures and preserve the return point on a failed switch.
- [x] Verify exact camera restoration, closed-tab reopening, no surprise movement, failure feedback and original autosave behavior.

## Task 3: Release Cached ComfyUI Models

User addendum: provide an unload cached GPU models button.

- [x] Verify the installed ComfyUI `/queue` and `/free` contracts; add failing
  adapter checks for empty responses, running/queued work and server errors.
- [x] Add a typed native action and bottom-bar button. Check the configured server
  before requesting `unload_models` and `free_memory`; never interrupt or stop it.
- [x] Verify button success, external queued work and stopped-server feedback with
  a local fixture, without touching the user's real server.

## Completion

- [x] Run unit suite, typecheck, isolated build and focused UI verification; inspect screenshots.
- [x] One fresh read-only review, fix required findings, update usage/inventory and record evidence.
- Delivery: commit only task changes, push the current implementation branch,
  and verify the remote ref. Do not merge or release as part of this slice.

## Verification Record

- 114 tests across 20 files passed; typecheck and isolated production build passed.
- `--quiet-generation` passed actual pointer node dragging/connections, four-image
  strip hashes, group connections, expand/undo, exact same/cross-board camera
  return, closed tabs, blocked saves, missing targets, field and SDK-dialog guards,
  reruns and restart deduplication.
- `--unload-comfy` and `--open-comfy` passed against local HTTP fixtures. User
  profiles/servers were not touched; no real VRAM or FPS measurement is claimed.
- Fresh review found the SDK ARIA-dialog shortcut guard missing. A real Help
  dialog check failed before the fix and passed afterward. Also reused rotated
  display bounds for output placement after a focused overlap test failed.
- Existing node geometry/native backing remains unchanged. New nodes use the new
  backing style; no migration, generation limit changes or vendor edits.

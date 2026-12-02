# Mura First Desktop Board Implementation Plan

Historical as of 2026-11-15: do not resume these tldraw-specific tasks. The user
selected Excalidraw; see the current [roadmap](../../roadmap.md). Preserve existing
work and board data rather than deleting or migrating them as part of this decision.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Mura's first development-only Electron image-and-notes board without changing the existing browser demo.

**Architecture:** Electron hosts a sandboxed React/tldraw renderer. The SDK owns one board's local document and assets; a small image-shape extension controls initial displayed size without changing source resolution. Portable files and native clipboard enhancements are subsequent milestones.

**Tech Stack:** Electron, React, TypeScript, electron-vite, tldraw, npm, Node 24, Vitest for focused unit checks.

**Spec:** [First desktop board design](../specs/2026-11-14-first-desktop-board-design.md).

**Status:** Draft for user review; no implementation tasks are complete. Recommend native execution for this small, tightly connected slice. Review the written design/plan and choose an execution method before product implementation.

## Global Constraints

- Windows-first; use a clean application, not the Cloudflare image-generation demo.
- Use `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`.
- Initial image longest edge: at most 480 screen pixels; preserve aspect ratio and do not enlarge small images.
- Preserve original imported raster file bytes and original pixel dimensions.
- Persistence key: `mura/main-v1`, in a dedicated Electron profile.
- Surface failures; do not overwrite unreadable state with an empty board.
- No production distribution, license bypass, cloud backend, plugin framework, or benchmark campaign.
- Preserve the existing browser demo and its saved data.

## Review Focus

- Tiny or extremely wide images at a zoom other than 1: preserve aspect and avoid unwanted enlargement (Task 2).
- Original image detail versus shape dimensions: verify stored bytes, not just appearance (Task 2).
- A normal quit immediately after an edit/import: reopen the latest completed work; incomplete imports must be visible (Task 3).
- Invalid imports or failed storage: show an error without silently discarding the previous board (Task 3).
- Untrusted navigation or a renderer reaching native APIs: deny access without breaking local assets (Task 1).

## Planned Files

| Path | Responsibility |
| --- | --- |
| `package.json`, `package-lock.json`, `electron.vite.config.ts`, `tsconfig*.json` | Reproducible main/preload/renderer build and focused test commands. |
| `src/main/index.ts`, `src/main/windowPolicy.ts` | Application profile, window lifecycle, navigation/security policy. |
| `src/preload/index.ts`, `src/shared/desktop.ts` | Minimal typed desktop bridge; no unused future APIs. |
| `src/renderer/index.html`, `src/renderer/src/main.tsx`, `src/renderer/src/App.tsx` | React entry and development app shell. |
| `src/renderer/src/board/BoardView.tsx` | SDK board, theme, persistence, and visible load/import failures. |
| `src/renderer/src/board/importSize.ts`, `src/renderer/src/board/BoardImageShapeUtil.tsx` | Pure import-size policy and SDK shape extension. |
| `src/renderer/src/styles.css` | Minimal dark shell styles, not a replacement editor theme system. |
| `tests/windowPolicy.test.ts`, `tests/importSize.test.ts` | Focused policy tests, not an exhaustive framework suite. |
| `docs/verification/m1.md` | Actual manual/restart/source-preservation evidence and remaining limitations. |

## Task 1: Secure Desktop Window And Plain Board

**Files:** build/config files, main/preload/shared entry points, renderer entries,
`BoardView.tsx`, `styles.css`, `tests/windowPolicy.test.ts`, and `README.md`.

**Interfaces:** `BoardView(): JSX.Element`; `isAllowedNavigation(target: string, appUrl: string): boolean`.
Expose only `window.desktop.getVersion(): Promise<string>` initially; do not expose
raw `ipcRenderer`, filesystem paths, or a generic command runner.

- [ ] Add the window-policy test: the configured app URL is allowed; an external
  HTTPS URL, a different dev port, and a different local file are denied.
- [ ] Set up Electron/React/TypeScript with electron-vite, using a compatible locked
  dependency set. Add `dev`, `typecheck`, `test`, and `build` npm scripts.
  The test command is `vitest run`, not watch mode. Use CommonJS for the sandboxed
  preload output and configure its exact built path in the main process.
- [ ] Implement the security settings and policy above. Use a unique application
  profile and single app instance; do not share the demo's browser data. Deny
  unexpected new windows and validate the sender of the version IPC call.
- [ ] Mount plain tldraw with the SDK stylesheet and normal tools, default dark
  appearance, the specified persistence key, and a visible development-storage label.
  Do not add generation nodes, sample content, Cloudflare, or API credentials.
- [ ] Run `npm run test -- tests/windowPolicy.test.ts`, `npm run typecheck`, and
  `npm run build`; require passing output. Launch `npm run dev` for an ordinary
  desktop interaction check once implementation execution is approved.
- [ ] Commit this deliverable with no generated profile/media files.

## Task 2: Comfortable Imports Without Losing Originals

**Files:** `importSize.ts`, `BoardImageShapeUtil.tsx`, `BoardView.tsx`,
`tests/importSize.test.ts`, and `docs/verification/m1.md`.

**Interfaces:** `getImportSize(width: number, height: number, zoom: number): { w: number; h: number }`.
`BoardImageShapeUtil` extends SDK `ImageShapeUtil` and overrides `createShapeForAsset`;
retain the parent's ID, asset reference, position, and all other shape behavior.

- [ ] Write tests asserting `(3840, 2160, 1) -> {w:480,h:270}`,
  `(3840,2160,0.5) -> {w:960,h:540}`, `(200,100,1) -> {w:200,h:100}`,
  and `(10000,100,1) -> {w:480,h:4.8}`. Invalid/nonpositive dimensions or zoom throw.
- [ ] Run `npm run test -- tests/importSize.test.ts` and confirm the missing policy fails.
- [ ] Implement `scale = min(1, 480 / (max(width, height) * zoom))` and apply it only
  to shape dimensions at import. Configure SDK image-asset dimension handling to
  retain original pixel dimensions, using the pinned version's supported API.
  Do not resize the file or replace the SDK image renderer.
- [ ] Run the focused test, typecheck, and build. Check one portrait, one landscape,
  and one small local raster image with normal zoom/pan and shape resizing.
- [ ] Verify an imported image's persisted original bytes and decoded dimensions
  against its source, including after shape resizing. Record how this was checked
  and the result. If the SDK path transforms originals, fix that specific import/storage
  path before claiming preservation; do not hide the failure by only inspecting the screen.
- [ ] Commit the image behavior and focused verification evidence.

## Task 3: Verify The Complete Restart Workflow

**Files:** `BoardView.tsx` and main lifecycle code only if the check exposes a real
defect, `docs/verification/m1.md`, `README.md`, and `docs/roadmap.md`.

**Interfaces:** use the SDK's persistence and error APIs; no new storage format or
parallel autosave loop. Any necessary change to storage ownership returns to design review.

- [ ] In the dedicated development profile, import an image, write a note, move the
  camera, close normally, and reopen. Repeat once with a normal close soon after an
  edit. Record retained content, media, camera, and any pending-import behavior.
- [ ] Check a corrupt/unsupported image and an intentionally denied storage operation
  in a disposable profile. Confirm visible errors and no silent empty-board fallback.
  Do not run destructive tests against user boards or the original browser demo.
- [ ] Confirm normal editor copy/paste and image resizing still work. Record external
  image copy-out as unverified unless actually checked; M2 owns completing that workflow.
- [ ] Run `npm run test`, `npm run typecheck`, and `npm run build`. Record exact versions
  and commands, and keep functional observations separate from performance claims.
- [ ] Update README with actual run instructions and the app-managed-storage limitation.
  Mark M1 complete only when its acceptance checks pass; leave later stages unimplemented.
- [ ] Commit, push approved work, and verify remote refs. Do not publish a release.

## Next Review

After using M1, review the M2 project-folder and clipboard design. Do not pre-build
those subsystems, 3D, generation, or synchronization merely because they are on the roadmap.

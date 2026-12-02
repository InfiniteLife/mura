# Excalidraw Source Integration

Date: 2026-11-15. Scope: integrate the accepted trial into the main Electron app
and retain a practical upstream-update path. This is not a new performance trial.

## Build And Update Evidence

- Upstream v0.18.1, commit `a2ec2889babf7d2295469c6d90ebe77fae57df84`.
- Three source patches: image fidelity/dark raster colors, explicit local fonts,
  and earlier host paste interception for the context-menu image path.
- Upstream SDK build script succeeds with the pinned npm build toolchain.
- Mura type checking/build succeeds. The public SDK declarations remain release
  matched; this does not claim a full upstream type check or upstream test run.
- `npm test`: 19 tests pass, including patch identity, fail-closed application,
  and a Git fixture proving non-overlapping upstream changes merge while
  overlapping changes preserve visible conflicts. A fresh-checkout fixture with
  Windows line-ending conversion verifies that source patches remain applicable.
- `excalidraw:check-upstream -- v0.18.1`: actual candidate checkout and three-way
  application succeed without modifying the accepted pin. No newer release is
  adopted or claimed compatible by this check.
- `npm audit`: zero reported vulnerabilities on this date after scoped overrides.
  This is advisory-database evidence, not a complete security assessment.

## Main App Checks

`npm run check:board` uses temporary profiles and generated images, not user media.
Results and screenshots are local under `output/playwright/main-board/`.

- Built app loads from local files with sandbox/context isolation and no renderer
  Node access. No HTTP(S) requests or renderer errors in the measured flow.
- Two large PNGs retain source SHA-256 and dimensions; initial placement fits within
  480 screen pixels. Batch undo/redo works.
- Wheel zoom, fine Ctrl-wheel, pointer anchoring, limits and pan behavior pass the
  existing navigation fixture. Adaptive grid spacing changes at 25%, 100%, 400%.
- Original PNG copy reaches the Windows clipboard at source dimensions; keyboard
  and context-menu image paste and internal scene copy/paste work. Context-menu
  paste preserves decoded dimensions and the clipboard payload's SHA-256. Windows
  may re-encode the PNG before delivery; byte identity across the OS clipboard is
  not claimed. Original-output helper is PNG-only.
- A real text-edit gesture loads bundled Excalifont with no CDN request.
- Updated bundled diagram/math dependencies execute a flowchart and math-render smoke.
- Explicit snapshot save survives a complete built-app restart with scene, media,
  and camera preserved. This is not autosave or a durable project-format guarantee.
- A 6000x4000 image retains native-pixel stripe detail. Existing renderer fixtures
  check colors, alpha, transforms, cropping, clipping, ordering and PNG export.
- Separate development-renderer launch loads the same source-built SDK on port 3001.
- Legacy build and isolated-profile launch still load the retained tldraw entry;
  this is a preservation smoke check, not a new full legacy acceptance run.

## Boundaries

Existing tldraw renderer files, trial data and profiles are preserved. No data
migration is attempted. Dev-server and built-app snapshots use different origins.
Unsaved edits remain unsaved; durable save/recovery is the next design decision.
No claim is made about external-app clipboard acceptance beyond the OS clipboard
check, packaged release behavior, arbitrary diagram syntax, hundreds of unique
decoded images, presentation FPS, or elimination of the reported choppiness.

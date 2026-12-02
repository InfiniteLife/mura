# Mura Agent Instructions

## Scope

This is Mura, the game-development workspace app, not Lithweave or an Unreal plugin.
Read `docs/feature-inventory.md` and `docs/roadmap.md` before proposing product changes.
Electron and Excalidraw are decided. Other proposed technical choices must not be
represented as user-approved decisions until reviewed. The original tldraw plan
is historical; preserve its existing code and user data during the transition.

## Working Style

- Explain architecture questions in terms of what changes for the user.
- Build one useful slice at a time. Future ideas are not approval to implement them.
- Preserve the existing image-pipeline experiment and any user-authored boards.
- Prefer Excalidraw public APIs. Keep source changes narrow: the demonstrated image-detail and dark-mode color fixes justify a maintained renderer patch, not a broad editor rewrite.
- Keep upstream Excalidraw integratable: pin the exact revision in `vendor/excalidraw/upstream.json`, maintain reviewable source patches, and use the documented candidate/update checks. Do not edit compiled bundles or silently drop a conflicting patch.
- Preserve source image quality. Display sizing and stored image resolution are different concerns.
- Keep native operations behind a small, typed Electron preload interface.
- Do not expose unrestricted filesystem, shell, or IPC access to renderer content.
- Surface import, save, and load failures; never silently replace unreadable user data with an empty board.
- Test proportionally. No large stress-test or benchmark campaign without user approval.
- Keep automated verification windows hidden so tests do not cover the desktop or steal focus. Use `--verify-visible` / `--visible-test-window` only with explicit user approval for an on-screen check; otherwise use simulated focus in the hidden test window.
- Do not build a plugin framework, cloud backend, image cache framework, or generation engine speculatively.
- Discuss storage formats and migrations before implementing them.
- Never add `Co-Authored-By` trailers to commits.
- Never commit credentials, user media, browser profiles, or local board data.

## Delivery

Use `codex/` for implementation branches. Keep approved work committed and pushed.
Distinguish source/build verification from actual interaction, image-quality, and performance evidence.
Do not publish releases or make licensing claims without reviewing the applicable SDK terms.

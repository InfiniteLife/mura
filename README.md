# Mura

Mura is a desktop workspace for collecting references and tracking game-development progress.
Build it incrementally, starting with a comfortable image-and-notes board.

Repository: [InfiniteLife/mura](https://github.com/InfiniteLife/mura).

## Status

M1 is in development: Electron, React, TypeScript, and the tldraw SDK.
This is not a production release or a performance guarantee.

## Development

Use Node 24, then run:

```powershell
npm ci
npm run setup:electron
npm run dev
```

Electron 45's package installs its binary through the explicit setup command.
The development renderer uses `http://127.0.0.1:3001`, separate from the old demo.
Local board data lives in `%APPDATA%\Mura-Development`; it is app-managed storage,
not a portable project or backup. Do not clear that folder to troubleshoot a board.

Checks: `npm test`, `npm run typecheck`, and `npm run build`.
Building does not grant a production SDK license; no installer is provided yet.

## Start Here

- [Feature inventory](docs/feature-inventory.md): the user's ideas, priorities, and deferred features.
- [Roadmap](docs/roadmap.md): small deliverables rather than a fixed all-features specification.
- [First-board design](docs/superpowers/specs/2026-11-14-first-desktop-board-design.md): proposed first development slice.
- [Implementation plan](docs/superpowers/plans/2026-11-14-first-desktop-board.md): concrete tasks for that slice.

The existing browser-based image-pipeline experiment is a separate reference project.
Its files and saved browser data are not moved, imported, or replaced by this repository.

## Licensing

An open-source license for our own application has not been selected yet.
The tldraw SDK has separate [licensing requirements](https://tldraw.dev/community/license).
Development access does not imply permission for production use or distribution.
Do not remove licensing notices, bypass license checks, or copy the existing starter's
source without checking its applicable terms.

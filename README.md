# Mura

Mura is a desktop workspace for collecting references and tracking game-development progress.
Build it incrementally, starting with a comfortable image-and-notes board.

Repository: [InfiniteLife/mura](https://github.com/InfiniteLife/mura).

## Status

M1 is in development. The main Electron app now uses source-built Excalidraw,
with original-resolution image import, wheel zoom, and optional adaptive snapping.
Our small patch queue is kept separately from the pinned upstream source, so
upstream updates can be reviewed and integrated rather than losing our changes.
This is not a production release or a performance guarantee.

## Development

Use Node 24 and Git, then run in this repository:

```powershell
npm ci
npm run setup:electron
npm run setup:excalidraw
npm run dev
```

Electron 45's package installs its binary through the explicit setup command.
The development renderer uses `http://127.0.0.1:3001`, separate from the old demo.
Source preparation downloads the exact upstream commit and builds it locally.
Run it again after dependency or patch updates; stale/missing builds fail clearly.
See [maintaining Excalidraw](vendor/excalidraw/README.md) for updating upstream.

**Save explicitly using "Save development snapshot" before closing.** This is
disposable development storage, not autosave, a portable project, or a backup.
It lives in `%APPDATA%\Mura-Excalidraw-Development`. Development-server and built
app snapshots are separate because their page origins differ. Do not clear a
profile to troubleshoot a board. Durable saving/recovery is still a design task.

The old tldraw app remains available with `npm run dev:legacy` / `npm run build:legacy`,
using its unchanged `%APPDATA%\Mura-Development` profile. The [Excalidraw trial](experiments/excalidraw/README.md)
also remains separate on port 3002. Neither existing data set is migrated or replaced.

Checks: `npm test`, `npm run build`, then `npm run check:board`.
The board check opens the built app with temporary profiles and generated images;
it replaces clipboard contents. No installer is provided yet.

## Start Here

- [Feature inventory](docs/feature-inventory.md): the user's ideas, priorities, and deferred features.
- [Roadmap](docs/roadmap.md): small deliverables rather than a fixed all-features specification.
- [First-board design](docs/superpowers/specs/2026-11-14-first-desktop-board-design.md): historical tldraw design, superseded in engine choice.
- [Implementation plan](docs/superpowers/plans/2026-11-14-first-desktop-board.md): historical tldraw tasks, not the next integration plan.
- [Image-count scaling check](docs/research/2026-11-15-excalidraw-image-scaling.md): measured results and evidence boundaries.
- [Source integration checks](docs/research/2026-11-15-excalidraw-source-integration.md): what this integration verifies and what remains open.

The existing browser-based image-pipeline experiment is a separate reference project.
Its files and saved browser data are not moved, imported, or replaced by this repository.

## Licensing

An open-source license for our own application has not been selected yet.
The retained tldraw implementation has separate [licensing requirements](https://tldraw.dev/community/license).
Development access does not imply permission for production use or distribution.
Do not remove licensing notices, bypass license checks, or copy the existing starter's
source without checking its applicable terms.

# Mura

Mura is a desktop workspace for collecting references and tracking game-development progress.
Build it incrementally, starting with a comfortable image-and-notes board.

Repository: [InfiniteLife/mura](https://github.com/InfiniteLife/mura).

## Status

M1 is in development. Electron and Excalidraw are the chosen direction as of
2026-11-15, following the image-quality and bounded scaling trials. The root app
still contains the earlier React/TypeScript/tldraw implementation; Excalidraw is
currently a separate trial, not yet the integrated main app.
This is not a production release or a performance guarantee.

## Development

Current Excalidraw trial, after the root dependency/Electron setup below:

```powershell
npm --prefix experiments/excalidraw ci
npm --prefix experiments/excalidraw run dev:patched
```

See the [trial instructions](experiments/excalidraw/README.md) for its separate
profile, explicit snapshot saving, checks, and remaining limitations. It uses
port 3002 and does not replace existing board data.

Earlier root app, retained during the transition:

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
- [First-board design](docs/superpowers/specs/2026-11-14-first-desktop-board-design.md): historical tldraw design, superseded in engine choice.
- [Implementation plan](docs/superpowers/plans/2026-11-14-first-desktop-board.md): historical tldraw tasks, not the next integration plan.
- [Image-count scaling check](docs/research/2026-11-15-excalidraw-image-scaling.md): measured results and evidence boundaries.

The existing browser-based image-pipeline experiment is a separate reference project.
Its files and saved browser data are not moved, imported, or replaced by this repository.

## Licensing

An open-source license for our own application has not been selected yet.
The retained tldraw implementation has separate [licensing requirements](https://tldraw.dev/community/license).
Development access does not imply permission for production use or distribution.
Do not remove licensing notices, bypass license checks, or copy the existing starter's
source without checking its applicable terms.

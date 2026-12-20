# Mura

Mura is a desktop reference board for working with images, notes and PDFs.
Design a character, compare edits of a photograph or track the art for a game.
Your project lives in a folder on your computer. **No account or AI tools
are required to use the board.**

[![Comparing costumes, lining up turnaround views and organizing hair, clothing and expressions on a Mura board](docs/showcase/character-board.webp)](docs/showcase/character-board.mp4?raw=true)

[Watch the character board workflow (20 seconds, MP4)](docs/showcase/character-board.mp4?raw=true)
&middot; AI-assisted illustrations of Neroli

**Status:** Private Windows x64 preview. [Run from source](#development) with
Node.js 24 and Git or [build the installer](docs/windows-preview.md).
There is no public download yet. Mura is free to use
for personal and commercial projects; see [Licensing](#licensing).

## Try a Board

1. **Gather references.** Drop PNG, JPEG or WebP files onto the canvas.
   Scroll to zoom, hold Space and drag to pan. Resize an image on the board
   without reducing its original resolution.
2. **Compare versions.** Select images and choose **Make stack**. Hold Alt and
   scroll over the selected cover to compare versions in place. Double-click
   to see them together. [Image stacks](docs/workbench.md#image-stacks)
3. **Record a decision.** Choose **Add note**, then double-click to write.
   Use **Layers > Annotations** to mark up a reference and hide the ink to see
   the clean image again. Drop a PDF and double-click its card to
   [search the document](docs/pdf-viewer.md) without leaving Mura.
4. **Keep your work.** Choose **Save project** and select an empty folder.
   Mura copies the original images and starts autosaving. Create boards and
   folders in the sidebar. Closing a board tab does not delete it.
   [Saving and recovery](docs/project-saving.md)

## Optional Tools

### Local Image Generation With ComfyUI

Connect a text prompt on the board to a local ComfyUI workflow. The demo
shows ComfyUI's sampling steps in fast-forward, then the finished image
appearing back on the board.

[![A prompt for a flask of liquid sunlight becomes a prop reference through eight ComfyUI sampling steps](docs/showcase/comfyui.webp)](docs/showcase/comfyui.mp4?raw=true)

[Watch the ComfyUI demo (10 seconds, MP4)](docs/showcase/comfyui.mp4?raw=true)

Image generation is off by default. Turn it on in **Settings > Tools**.
Enabling it does not install ComfyUI, download models or run a job.
[Set up ComfyUI or Codex](docs/generation.md)

### Local Agents

**Settings > Agents** is separate. Saved projects default to **Read and append**
for local agents. This permission does not start an agent. A connected agent
can read saved boards in the open project and add undoable sections and arrows
to the active board. Choose **Read and append to any board** to also allow
grouped sections on inactive boards without switching tabs. These background
additions do not enter undo history. Its provider may receive board content. Click **Agents**
in the bottom bar to switch to **Read only** or **Off** for this project on
this computer. [Agent setup](#install-mura-mcp-with-your-agent)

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
The Electron app uses a source-built Excalidraw editor. Source preparation
downloads the exact upstream commit, applies Mura's patches and builds it locally.
Run it again after dependency or patch updates; stale/missing builds fail clearly.
See [maintaining Excalidraw](vendor/excalidraw/README.md) for updating upstream.

### Desktop And Start Menu

Run `npm run setup:shortcuts` once on Windows. This adds **Mura** to the desktop
and Start menu (search for Mura). Both shortcuts use this checkout, not a copied
executable. The hidden launcher rebuilds the default Excalidraw app when source,
patches or dependencies change, and reuses the last build only when its contents
still match. First launch after an update takes longer and shows a **Preparing
Mura** window while it works; quick cached starts skip that window. Build failure
shows an error rather than starting an old version. Details are in
`.cache/desktop-launch.log` (including diagnostics from `.cache/desktop-launch-error.log`).

An already open Mura window is brought forward without interrupting your work.
Close it normally and click the icon again to apply updates. This does not pull
Git changes or install dependencies automatically. After dependency updates, run
`npm ci` and `npm run setup:electron`; after moving the checkout, rerun shortcut
setup. Node 24 and the checkout must remain installed. This is a local development
launcher, not a packaged release or installer.

The running window and shortcuts share Mura's Windows identity, icon, and relaunch
command. Taskbar pins launch the same updating launcher, not bare Electron. After
updating from an older build, unpin the old Electron entry, close/reopen Mura through
its desktop or Start-menu shortcut, and pin the running Mura window again.

## Working With Projects

Use **Open existing project** on the first board or the project menu beside
the Mura mark. Normal startup restores the last project. Original images are
copied into `assets/`; board data is readable JSON. Ctrl+S saves immediately.

Use the left sidebar to create folders and boards. Right-click an entry or use its
three-dot button to rename or move it; F2 also renames the focused entry. Drag a
board or folder onto a folder to move it inside, or onto **BOARDS** / the empty
sidebar area to move it to the project root. Right-click a folder to create entries
inside it. Tabs switch boards after saving pending edits. One editor stays mounted,
with a bounded recent-image cache for faster switches back to visited boards.
Tab close buttons and right-click menus support Close, Close others, Close all,
and Rename. Closing saves pending edits and keeps boards in the sidebar. Closed
tabs stay closed after restart. On an unsaved board, closing the app lets
you save the draft, keep it open or explicitly discard the edits.

Choose **New stack** to start empty. Drag an image into the tray **above** a
stack to add it. Dropping on the picture itself still lets you overlap it.
The first image becomes the cover. Use **Expand** to open several stacks at once.

Use **Mesh** to add a linked Blender working file or a self-contained GLB.
Double-click its poster to inspect it. See [mesh cards](docs/mesh-viewer.md)
for Blender save-to-refresh and per-asset storage.

**Settings > Cache** configures cached boards, ready-to-display image memory,
cached file memory and file count. Apply saves preferences on this computer; Restore
defaults fills in the original limits. Image limits take effect on the next board
switch without clearing the current board or undo history. These are cache budgets,
not limits on saved content or total app RAM.

**Copy board as project...** in the project menu copies only the current board.
To duplicate all boards, copy the entire project folder. Failed saves keep the
window open unless you explicitly discard changes. Recovery retains the
previous saved board version, not a full backup history.

## Install Mura MCP With Your Agent

This is optional. After [setting up Mura](#development) on Windows, open a saved
project. See the [board MCP guide](docs/board-mcp.md) for access settings,
examples and privacy details. Paste this line into your agent's chat, even
from another repository:

```text
Install Mura's board MCP (https://github.com/InfiniteLife/mura) for this agent. Find my local Mura checkout or ask me for its path. Register a stdio server named mura using Node.js 24 with the absolute path to scripts/mura-mcp.mjs as its only argument. Verify with list_boards without editing any boards, or tell me if I need to start a new session first.
```

For Codex, you can instead run this once in PowerShell from the Mura checkout:

```powershell
codex mcp add mura -- node "$PWD\scripts\mura-mcp.mjs"
```

## Development Notes

Old development snapshots remain untouched in `%APPDATA%\Mura-Excalidraw-Development`.
Open old snapshot in the project menu reads the snapshot for the current page origin; Save project
creates a separate project from it. Dev-server and built-app old snapshots have
different origins, but new project folders work in both. Do not clear a profile
to troubleshoot a board.

The old tldraw app remains available with `npm run dev:legacy` / `npm run build:legacy`,
using its unchanged `%APPDATA%\Mura-Development` profile. The [Excalidraw trial](experiments/excalidraw/README.md)
also remains separate on port 3002. Neither existing data set is migrated or replaced.

Checks: `npm test`, `npm run build`, `npm run check:board`, `npm run check:project`,
`npm run check:workbench`, `npm run check:tabs`, `npm run check:stacks`, `npm run check:settings`,
`npm run check:tools`, `npm run check:generation`, and `npm run check:desktop` (Windows).
The board check opens the built app with temporary profiles and generated images;
it replaces clipboard contents. Use `npm run check:pdf -- --preserve-clipboard`
to check PDF reading without the system clipboard test.

### Design History

- [Feature inventory](docs/feature-inventory.md): the user's ideas, priorities, and deferred features.
- [Roadmap](docs/roadmap.md): small deliverables rather than a fixed all-features specification.
- [First-board design](docs/superpowers/specs/2026-11-14-first-desktop-board-design.md): historical tldraw design, superseded in engine choice.
- [Implementation plan](docs/superpowers/plans/2026-11-14-first-desktop-board.md): historical tldraw tasks, not the next integration plan.
- [Image-count scaling check](docs/research/2026-11-15-excalidraw-image-scaling.md): measured results and evidence boundaries.
- [Source integration checks](docs/research/2026-11-15-excalidraw-source-integration.md): what this integration verifies and what remains open.

The existing browser-based image-pipeline experiment is a separate reference project.
Its files and saved browser data are not moved, imported, or replaced by this repository.

## Licensing

Mura's original code and documentation are **source-available** under the
[Apache License 2.0 with the Commons Clause 1.0](LICENSE). The two parts apply
together; this is not plain Apache 2.0 or an open-source license.

- **Use Mura to make a game you sell.** Hobbyists, freelancers, and studios can
  use the app internally for free. You do not need permission from Mura to sell
  your own games, artwork, or other work just because you used the app.
- **Modify Mura and share it for free.** When distributing a fork, keep the
  license and attribution notices and identify files you changed.
- **Get separate permission to sell Mura itself.** You cannot rebrand Mura and
  sell it, or charge others for a hosted Mura service, under this license.
  The restriction also covers paid offerings, including hosting or support,
  whose value comes entirely or substantially from Mura's functionality.

Third-party software and assets keep their own licenses. In particular,
[Excalidraw's MIT license](https://github.com/excalidraw/excalidraw/blob/a2ec2889babf7d2295469c6d90ebe77fae57df84/LICENSE)
and the [tldraw SDK's separate terms](https://tldraw.dev/community/license)
are not replaced by Mura's license. Mura does not grant rights to someone
else's artwork, models, or other content you bring into a board.

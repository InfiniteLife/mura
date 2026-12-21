# Mura

Mura is a desktop reference board for working with images, notes and PDFs.
Design a character, compare edits of a photograph or track the art for a game.
Your project lives in a folder on your computer. **No account or AI tools
are required to use the board.**

This project uses Excalidraw as a base for the board and grown from my needs to work with concept art for gamedev. Because of that some features are rather niche, but, for example, nodes workflow with codex/tripo/comfyui is optional and turned off by default in options.  

[![Comparing costumes, lining up turnaround views and organizing hair, clothing and expressions on a Mura board](docs/showcase/character-board.webp)](docs/showcase/character-board.mp4?raw=true)

[Watch the character board workflow (20 seconds, MP4)](docs/showcase/character-board.mp4?raw=true)
&middot;

**Status:** Private Windows x64 preview. [Run from source](#development) with
Node.js 24 and Git or [build the installer](docs/windows-preview.md).
There is no public download yet. Mura is free to use
for personal and commercial projects; see [Licensing](#licensing).

## Features

| On the board | What you can do |
| --- | --- |
| Import images | Drop, import or paste (`Ctrl+V`) one or more PNG, JPEG or WebP images. Resizing never changes the originals. |
| Select images | `Ctrl+click` adds or removes individual images, even inside a group. Click the first image and `Shift+click` the last to select a row or rectangular range. |
| Copy to other apps | `Ctrl+C` copies one image as a full-resolution PNG or multiple images as separate original files. Paste the files into apps that accept them, or back into Mura to keep the layout. |
| Copy file paths | Select one image, PDF or mesh in a saved project. Use `Alt+C` for its path or `Alt+Shift+C` for its file URI. Both actions are also in **Details**. |
| Match sizes | `Alt+click` an image to pick its displayed size. Select other images and press `Alt+R` to fit them inside that size without stretching. |
| Auto-fit imports | Apply the picked size to new imports, drops and external pastes. Copied board items keep their sizes. |
| Grid snap | Toggle snapping with `Ctrl+'`. Choose fixed spacing or an adaptive grid that changes with zoom. |
| Object snap | `Alt+S` toggles alignment guides that snap edges and centers together as you drag. Use it with or without the grid. |
| [Image stacks](docs/workbench.md#image-stacks) | Select images and choose **Make stack**. Hold `Alt` and scroll over the selected cover to compare versions, or double-click to expand them. |
| Notes and annotations | Add notes and arrows to explain a decision. Draw on **Layers > Annotations** and hide the marks to see the clean artwork. |
| [PDF reader](docs/pdf-viewer.md) | Drop a PDF and double-click its card to open a tab. Search with `Ctrl+F`, copy text and return to the same page after switching boards. |
| [Mesh viewer](docs/mesh-viewer.md) | Orbit a GLB or linked Blender model and save a viewing angle as its thumbnail on the board. |
| [Local projects](docs/project-saving.md) | Organize boards in tabs and folders, autosave changes and keep the original images with the project. |

## Try a Board

Drop a few references onto the canvas. Scroll to zoom or hold `Space` and
drag to pan. Choose **Save project** and select an empty folder to start
autosaving. Closing a board tab does not delete the board.

## Optional Tools

Image generation and Tripo are off by default. Enable only the tools you
want in **Settings > Tools**. Turning them on does not install software,
download models or submit jobs.

| Integration | What you can do |
| --- | --- |
| [Image generation nodes](docs/generation.md) | Connect prompts and references to Codex, ComfyUI or Tripo. Run the node to add results to the board. |
| [ComfyUI editor](docs/generation.md) | Open the full local workflow editor in a Mura tab. Choose **Use on board** to turn the current workflow into a reusable node. |
| [Tripo nodes](docs/tripo.md) | Generate turnarounds, assign views to a mesh step or export a model. Studio MCP and the developer API use separate credit balances. |
| [Local agents](docs/board-mcp.md) | Let an agent search a saved board or add editable images, labels and arrows within the project's permissions. |

### Local Image Generation With ComfyUI

Connect a text prompt on the board to a local ComfyUI workflow. The demo
shows ComfyUI's sampling steps in fast-forward, then the finished image
appearing back on the board.

[![A prompt for a flask of liquid sunlight becomes a prop reference through eight ComfyUI sampling steps](docs/showcase/comfyui.webp)](docs/showcase/comfyui.mp4?raw=true)

[Watch the ComfyUI demo (10 seconds, MP4)](docs/showcase/comfyui.mp4?raw=true)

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

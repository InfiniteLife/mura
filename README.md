# Mura

Mura is a desktop workspace for collecting references and tracking game-development progress.
Build it incrementally, starting with a comfortable image-and-notes board.

Repository: [InfiniteLife/mura](https://github.com/InfiniteLife/mura).

Free to use for hobby projects and commercial game development. See [Licensing](#licensing)
for what you can do with Mura itself.

## Status

M1 is in development. The main Electron app now uses source-built Excalidraw,
with original-resolution image import, wheel zoom, and optional adaptive snapping.
Our small patch queue is kept separately from the pinned upstream source, so
upstream updates can be reviewed and integrated rather than losing our changes.
This is not a production release or a performance guarantee.

## Install Mura MCP With Your Agent

After [setting up Mura](#development) on Windows, open a saved project.
Paste this line into your agent's chat, even from another repository:

```text
Install Mura's board MCP (https://github.com/InfiniteLife/mura) for this agent. Find my local Mura checkout or ask me for its path. Register a stdio server named mura using Node.js 24 with the absolute path to scripts/mura-mcp.mjs as its only argument. Verify with list_boards without editing any boards, or tell me if I need to start a new session first.
```

For Codex, you can instead run this once in PowerShell from the Mura checkout:

```powershell
codex mcp add mura -- node "$PWD\scripts\mura-mcp.mjs"
```

**Read and append is the default.** Local agents can read saved boards in the
open project and add undoable sections and arrows to the active board. Choose
**Settings > Agents > Read only** or **Off** to restrict access. Mura remembers
that choice for this project on this computer. See the [board MCP guide](docs/board-mcp.md)
for example requests and privacy details.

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

**Use "Save project" and choose an empty folder** to start a project from
the current board. Image originals are copied into `assets/`; board data is readable
JSON. Use **Mesh** to add a linked Blender working file or a self-contained GLB.
Double-click its poster to inspect it; see [mesh cards](docs/mesh-viewer.md) for
Blender save-to-refresh and per-asset storage. Autosave starts after choosing a
folder, and Ctrl+S saves immediately.
Use the project dropdown beside the Mura mark to open a project; normal startup restores the last one.
Open boards share the top row with the project menu and save status. The fixed
row beneath it keeps board actions in reach, with **Image generation** and
**Open ComfyUI** in their usual locations when image generation is enabled.
Use the left sidebar to create folders and boards. Right-click an entry or use its
three-dot button to rename or move it; F2 also renames the focused entry. Drag a
board or folder onto a folder to move it inside, or onto **BOARDS** / the empty
sidebar area to move it to the project root. Right-click a folder to create entries
inside it. Tabs switch boards after saving pending edits. One editor stays mounted,
with a bounded recent-image cache for faster switches back to visited boards.
Tab close buttons and right-click menus support Close, Close others, Close all,
and Rename. Closing saves pending edits and keeps boards in the sidebar. Closed
tabs stay closed after restart. Project autosave is always on; closing a changed
unsaved draft asks where to save it rather than discarding it.
**Settings > Tools** chooses optional tools for this computer, not for each
board. Turn on **Image generation** for Codex and ComfyUI, or **Show all Mura
tools** to also see future built-in tools. Neither choice installs a provider.
Fresh profiles start with generation off; existing Mura profiles keep it available.
**Settings > Cache** configures cached boards, ready-to-display image memory,
cached file memory and file count. Apply saves preferences on this computer; Restore
defaults fills in the original limits. Image limits take effect on the next board
switch without clearing the current board or undo history. These are cache budgets,
not limits on saved content or total app RAM.
**Add note** creates a borderless margin callout. Double-click its heading or
body to write, then drag the whole callout beside a reference. The bottom Details
button shows selected-item information; the grid uses subtle dots with adaptive
snapping by default.
Choose **New stack** to start empty, or select one or more board images and
choose **Make stack**. The first image added to an empty stack becomes its cover.
Drag a loose image into the tray **above** a stack to add it; dropping on the
picture itself still lets you overlap it. Double-click a stack cover to show or
hide its versions, or use **Expand** on several selected stacks. To compare
without changing the cover, hold Alt and scroll over the selected cover.
See [image stacks](docs/workbench.md#image-stacks).
Once a project is open, **Copy board as project...** in the project menu copies only the current board.

**Image generation** adds a compact Codex or ComfyUI node. Select a note, text,
or image and drag its **+** handle onto the node; editable settings are in the
existing Details panel. Generation is explicit, and results return to the board
that started the run even if you switch tabs. See [image generation](docs/generation.md)
for sign-in, local ComfyUI setup, example workflows, and recovery. No separate
API-key fallback is used for Codex.

Normal close saves pending edits. Failed saves keep the window open unless you
explicitly discard changes. Recovery retains the previous saved board version,
not a full backup history. See [project saving](docs/project-saving.md) for the
format, Git behavior, recovery and current limitations.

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

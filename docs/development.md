# Development

## Setup

Use Node 24 and Git, then run in this repository:

```sh
npm ci
npm run setup:electron
npm run setup:excalidraw
npm run dev
```

Electron 45's package installs its binary through the explicit setup command.
The development renderer uses `http://127.0.0.1:3001`.

The app uses a source-built Excalidraw editor. Source preparation downloads the
exact upstream commit, applies Mura's patches and builds it locally. Run it again
after dependency or patch updates; stale or missing builds fail clearly. See
[maintaining Excalidraw](../vendor/excalidraw/README.md) for updating upstream.

To package an installer, see the [Windows preview](windows-preview.md) or the
[Mac preview](mac-preview.md).

## Desktop and Start menu shortcuts

Run `npm run setup:shortcuts` once on Windows. This adds **Mura** to the desktop
and Start menu. Both shortcuts use this checkout, not a copied executable. The
hidden launcher rebuilds the app when source, patches or dependencies change, and
reuses the last build only when its contents still match. The first launch after
an update takes longer and shows a **Preparing Mura** window while it works; quick
cached starts skip that window. A build failure shows an error rather than
starting an old version. Details are in `.cache/desktop-launch.log` (including
diagnostics from `.cache/desktop-launch-error.log`).

An already open Mura window is brought forward without interrupting your work.
Close it normally and click the icon again to apply updates. This does not pull
Git changes or install dependencies automatically. After dependency updates, run
`npm ci` and `npm run setup:electron`; after moving the checkout, rerun the
shortcut setup. Node 24 and the checkout must remain installed. This is a local
development launcher, not a packaged release or installer.

The running window and shortcuts share Mura's Windows identity, icon and relaunch
command. Taskbar pins launch the same updating launcher, not bare Electron. After
updating from an older build, unpin the old Electron entry, close and reopen Mura
through its desktop or Start menu shortcut, and pin the running window again.

## Checks

| Command | What it covers |
| --- | --- |
| `npm test` | Unit tests |
| `npm run build` | Type checking and the default build |
| `npm run check:board` | Import, text, zoom, transforms and clipboard in the built app |
| `npm run check:project` | Creating, saving, recovering and moving projects |
| `npm run check:workbench` | Notes, folders, tabs, details and switching boards |
| `npm run check:tabs` | Closing, renaming and restoring tabs |
| `npm run check:stacks` | Image stacks |
| `npm run check:notes` | Note layout |
| `npm run check:pdf` | PDF cards and the reader |
| `npm run check:mesh` | Mesh cards; needs Blender |
| `npm run check:settings`, `npm run check:tools` | Settings and optional tools |
| `npm run check:generation`, `npm run check:tripo`, `npm run check:tripo-studio` | Generation nodes and Tripo steps with simulated providers |
| `npm run check:mcp` | Local agent access |
| `npm run check:desktop` | Shortcuts and taskbar identity, only on Windows |
| `npm run check:mac` | Window buttons, key names, menu bar and trackpad, only on a Mac |

Build before running the app checks. They open the built app in hidden windows
with temporary profiles, projects and generated pictures.

`npm run check:board` replaces the contents of the clipboard. Use
`npm run check:pdf -- --preserve-clipboard` to check PDF reading without the
system clipboard test.

## Older data and versions

Profiles are in `%APPDATA%` on Windows and `~/Library/Application Support` on a
Mac. Early development snapshots remain untouched in
`Mura-Excalidraw-Development` there. **Open old snapshot** in the project menu
reads the snapshot for the current page origin; **Save project** creates a
separate project from it. Snapshots from the dev server and from the built app
have different origins, but project folders work in both. Do not clear a profile
to troubleshoot a board.

The first version of Mura was built on tldraw. It is still available with
`npm run dev:legacy` and `npm run build:legacy`, using its unchanged
`Mura-Development` profile, and has [its own checks](verification/m1.md).
The [Excalidraw trial](../experiments/excalidraw/README.md) also remains separate
on port 3002. Neither data set is migrated or replaced.

## Design notes

- [Board engine review](research/2026-11-14-board-engine-review.md): the options
  weighed before moving from tldraw to Excalidraw.
- [Renderer patch](research/2026-11-14-excalidraw-renderer-patch.md): keeping full
  picture detail and correct colors in dark mode.
- [Source integration](research/2026-11-15-excalidraw-source-integration.md): how
  the patched editor is built and checked.
- [Image-count scaling](research/2026-11-15-excalidraw-image-scaling.md): measured
  results and their limits.
- [Layers mockup](designs/layers-concept-2026-11-17.png): the concept the Layers
  panel was built from.

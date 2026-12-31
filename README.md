<p align="center"><img src="docs/showcase/logo.svg" width="80" alt=""></p>
<h1 align="center">Mura</h1>
<p align="center"><b>One big desk for your concept art.</b><br>A free desktop board for pictures, notes, PDFs and 3D models.</p>

<p align="center">
  <a href="https://github.com/InfiniteLife/mura/releases/download/v0.1.0-preview/Mura-0.1.0-preview-win-x64.exe"><img src="docs/showcase/download-windows.svg" width="296" alt="Download for 64-bit Windows 10 or newer"></a>
  <a href="https://github.com/InfiniteLife/mura/releases/download/v0.1.0-preview/Mura-0.1.0-preview-mac-arm64.dmg"><img src="docs/showcase/download-mac.svg" width="296" alt="Download for Macs with Apple silicon and macOS 13 or newer"></a>
</p>
<p align="center">Works offline. No account. It's an early preview, so <a href="#expect-a-warning">expect a warning</a> when you open it.</p>

<p align="center"><img src="docs/showcase/tour.webp" width="100%" alt="The whole board of a character called Neroli. The view flies to her portrait and a note about repeating the citrus motif, then to a set of expressions, then to paintings of her town, and back out to the whole board"></p>

Mura is for people who like to throw everything onto one big desk and zoom across it.
It grew out of my own needs when working with concept art for games. I tried several
other boards, but none of them made it easy to organize hundreds of pictures mixed
with notes.

It uses [Excalidraw](https://github.com/excalidraw/excalidraw) as the base for the
board. The pictures on this page follow one demo project: Neroli, a dragon alchemist
who bottles sunlight.

## Ideas behind the interface

### Versions share one spot

![Four costume pictures fold into one stack. Scrolling over it flips through the versions, then the stack opens and a different costume becomes the cover](docs/showcase/stack.webp)

Four versions of a costume don't need four places on the board. Select them,
choose **Make stack**, and they fold into one picture. With the stack selected,
hold `Alt` and scroll to see each version beside the cover; let go and the board
is exactly as it was. Double-click to unfold them below it, then choose
**Use as cover** on the one you settle on. The others stay in the stack.

### Marks live on their own layer

![A circle, an arrow and a handwritten question are drawn over a row of flasks, then hidden and shown again](docs/showcase/layers.webp)

Review marks help while you discuss a picture and get in the way afterwards.
Draw them on a layer above the board, then hide the layer to see the clean
artwork. The pictures underneath are never touched.

### Sizes are picked, not typed

![An oversized character view shrinks to match its neighbors and snaps into line with them](docs/showcase/match.webp)

To match another picture's size, `Alt`+click the one that looks right, select
the rest and press `Alt+R`. They fit that size without stretching. Guides line up
edges and centers as you drag, and the dot grid adapts to the zoom. Only the
size on the board changes; every original keeps its full resolution.

### References open next to the work

![A PDF style guide opens in a tab and is searched for the word flask. Back on the board, a 3D lantern is turned inside its card](docs/showcase/open.webp)

A style guide opens in a tab beside your boards, and `Ctrl+F` searches the whole
document. A 3D model turns inside its own card, and the angle you choose becomes
its picture on the board. Link a Blender file, and the card refreshes after you
save in Blender.

### Settings stay off the canvas

![A drawing of a flask and a short description are connected to a small node, which runs and places a new picture of the flask below it](docs/showcase/generate.webp)

Node editors tend to bury the work under settings. Here a node is a small pill:
wire in a picture and some text, press **Generate**, and the result lands on the
board as an ordinary picture that you can stack, mark up or wire into another
node. Its settings are in the side panel, where every other item keeps its
details. `Alt+J` jumps to the latest result, and `Alt+Left` returns you to
exactly where you were.

These nodes are optional and turned off by default. The clip shows a local
ComfyUI run with the wait shortened.

### Pictures leave as easily as they arrive

Drop or paste pictures in. `Ctrl+C` on one picture copies it at full resolution.
On several, it copies them as separate original files, ready to paste into any
app that accepts files. `Alt+C` copies the path of the original instead.

## The rest of the app

A project holds as many boards as you like. Organize them in nested folders in the
sidebar and open them as tabs. A saved project is an ordinary folder that keeps saving
itself, with your original pictures next to readable JSON, so you can move it, back it
up or keep it in Git.

- [Features and shortcuts](docs/feature-inventory.md)
- [Roadmap](docs/roadmap.md)
- Guides: [boards and stacks](docs/workbench.md), [saving](docs/project-saving.md),
  [PDFs](docs/pdf-viewer.md), [3D models](docs/mesh-viewer.md)

### Optional tools

| Tool | What it adds |
| --- | --- |
| [Image generation](docs/generation.md) | Nodes that create pictures with a local ComfyUI workflow, Codex or Tripo, and a tab for editing ComfyUI workflows |
| [Tripo](docs/tripo.md) | Steps that turn pictures on the board into turnaround views and 3D models |
| [Local agents](docs/board-mcp.md) | Lets an agent on your computer read saved boards and add pictures, captions and arrows |

Image generation and Tripo stay off until you turn them on in
**Settings > Tools**. Turning them on doesn't install software, download models
or submit jobs. **Settings > Agents** controls what a connected agent may do in
each project.

## Not there yet

- **Floating above other windows.** If you need your references on top of your painting
  app, [PureRef](https://www.pureref.com/) does that well. You can copy pictures from
  Mura into it.
- **GIFs, videos and PureRef's `.pur` files.** Mura imports PNG, JPEG and WebP pictures,
  PDFs, and GLB and Blender models.
- **Linux.** It needs its own testing first.

The [roadmap](docs/roadmap.md) says what comes next. Missing something else?
[Open an issue](https://github.com/InfiniteLife/mura/issues).

## Install

| Your computer | Download | Guide |
| --- | --- | --- |
| 64-bit Windows 10 or newer | [Installer, 134 MB](https://github.com/InfiniteLife/mura/releases/download/v0.1.0-preview/Mura-0.1.0-preview-win-x64.exe) | [Windows](docs/windows-preview.md#install) |
| Mac with Apple silicon, macOS 13 or newer | [Disk image, 111 MB](https://github.com/InfiniteLife/mura/releases/download/v0.1.0-preview/Mura-0.1.0-preview-mac-arm64.dmg) | [Mac](docs/mac-preview.md#install) |

The [release page](https://github.com/InfiniteLife/mura/releases/tag/v0.1.0-preview)
has the checksums. You can also build the installer for
[Windows](docs/windows-preview.md#build) or [Mac](docs/mac-preview.md#build), or
[run Mura from source](#run-from-source).

### Expect a warning

The installers aren't signed, because that takes a paid certificate. Windows and
macOS can't tell who made Mura, so they warn you about the downloaded file or block it
at first. Only continue with an installer that comes from this repository.

| What you see | What to do |
| --- | --- |
| Edge: the file "isn't commonly downloaded" | Point at the file and choose **... > Keep**. Then open the arrow beside **Delete** and choose **Keep anyway** |
| "Windows protected your PC" | Choose **More info > Run anyway** |
| Microsoft Defender or another antivirus reports a virus | Wait an hour and download it again. If that doesn't help, [make an exception](docs/windows-preview.md#if-your-antivirus-reports-a-virus) |
| Smart App Control blocks Mura | Windows 11 allows no exception for a single app. Mura runs only where this is turned off |
| Mac: "Mura Preview" Not Opened | Choose **Done**, not **Move to Trash**. Open **System Settings > Privacy & Security**, choose **Open Anyway** twice and enter your password |

New, unsigned programs are sometimes mistaken for a virus. During testing, Microsoft
Defender blocked one build of the Windows installer and accepted the same file within
the hour.

### Not tested on a Mac: image generation

Boards, PDFs and 3D models were tested on macOS 26. Image generation wasn't, neither
with ComfyUI nor with Codex or Tripo. Mura also can't install ComfyUI on a Mac. It
can only connect to a running server or use a ComfyUI folder you already have.

### Run from source

You need Node.js 24 and Git.

```sh
git clone https://github.com/InfiniteLife/mura.git
cd mura
npm ci
npm run setup:electron
npm run setup:excalidraw
npm run dev
```

`setup:excalidraw` downloads Excalidraw's source and builds it with Mura's
changes. The [development notes](docs/development.md) cover desktop shortcuts,
tests and project history.

### First steps

Drop a few pictures onto the board. Scroll to zoom, or hold `Space` and drag to
move around. Choose **Save project** and pick an empty folder to start saving
automatically. On a Mac, press `Cmd` instead of `Ctrl` and `Option` instead of
`Alt`. With its trackpad, pinch to zoom and scroll with two fingers to move
around.

## License

Mura's original code and documentation are **source-available** under the
[Apache License 2.0 with the Commons Clause 1.0](LICENSE). The two parts apply
together; this is not plain Apache 2.0 or an open-source license.

- **Use Mura to make a game you sell.** Hobbyists, freelancers and studios can
  use the app internally for free. You do not need permission from Mura to sell
  your own games, artwork or other work just because you used the app.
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
else's artwork, models or other content you bring into a board.

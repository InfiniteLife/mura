# Features

What Mura does today. Ideas that are not built yet are in the
[roadmap](roadmap.md).

## Boards and projects

- **Several boards in one project.** Organize them in nested folders in the
  sidebar and open them as tabs. Each board keeps its own camera position.
- **Closing is not deleting.** Closing a tab saves pending edits first, and the
  board stays in the sidebar. Open tabs are remembered after a restart.
- **A project is a plain folder.** It holds readable JSON and copies of your
  original files, so you can move it, back it up or keep it in Git.
- **Saving.** A saved project saves itself as you work. The previous saved
  version of each board is kept for recovery, and a failed save never closes the
  window without asking.
- **Changes from outside.** If a board file was changed by another program, Mura
  stops and tells you instead of overwriting it.

More: [boards and stacks](workbench.md), [project saving](project-saving.md).

## Pictures

- **Import** PNG, JPEG and WebP files by dropping, pasting or choosing them.
  Large pictures arrive at a comfortable size on the board, and the original
  file is kept unchanged.
- **Zoom** around the pointer, out to 1%. Overviews draw small copies to stay
  quick, and close-ups use the original pixels.
- **Select** single pictures with `Ctrl`+click, even inside a group. Click one
  picture and `Shift`+click another to take the whole row or rectangle between
  them.
- **Copy out.** One picture is copied as a full-resolution PNG. Several are
  copied as separate original files, for apps that accept files. Pasting back
  into Mura keeps their layout.
- **Copy a location.** Get the file path or file URI of a picture, PDF or model.
- **Details.** The side panel shows the name, original resolution, size on the
  board, format, position, rotation and opacity. Renaming a picture there does
  not touch the original file.

## Comparing and arranging

- **[Stacks](workbench.md#image-stacks)** fold versions of a picture into one
  spot. Preview each one beside the cover, unfold them all below it, add a note to
  a version, or choose a different cover. Unstacking puts them all back on the
  board.
- **Size matching.** Pick the size of one picture and fit others inside it
  without stretching. New imports can use the picked size too.
- **Grid snap** with fixed spacing, or adaptive spacing that gets finer as you
  zoom in.
- **Object snap** lines up edges and centers with guides as you drag. It works
  with or without the grid.

## Notes and layers

- **Notes** are callouts with a heading, a body and a pointer. They move as one
  piece.
- **Annotation layers** sit above the board. Draw and erase on them without
  touching the pictures, and rename, hide, lock or clear each layer on its own.
- **Drawing tools.** Text, shapes, arrows and freehand drawing are also
  available on the board itself.

## Documents and models

- **[PDFs](pdf-viewer.md)** appear as a card with the first page. Double-click to
  read one in a tab, search the whole document and copy text. The reader works
  offline and keeps your place when you switch tabs.
- **[3D models](mesh-viewer.md)** appear as a still picture until you inspect
  them. Turn the model inside its card and save the angle as its picture.
  Self-contained GLB files and Blender scenes are supported.
- **Linked Blender files** refresh on the board after you save in Blender.

## Optional tools

Image generation and Tripo are off in a new profile. Turn them on in
**Settings > Tools**. That does not install software, download models or submit
jobs.

- **[Image generation](generation.md)** connects notes and pictures to a node
  that uses a local ComfyUI workflow, Codex or Tripo. Results are ordinary
  pictures on the board, and nothing runs until you press **Generate**.
- **Jobs stay quiet.** A small indicator in the bottom bar shows progress. Jump
  to the result and back again, even across boards.
- **ComfyUI.** Use an installation you already have or a guided one for Windows
  and NVIDIA cards. Edit the full workflow in a tab and choose **Use on board**
  to turn it into a node.
- **[Tripo](tripo.md)** adds separate steps for turnaround views, 3D models,
  processing, animation and export. Paid tasks ask for confirmation first.
- **[Local agents](board-mcp.md)** can read the saved boards of the open project
  and add pictures, captions and arrows. Each project has its own setting, from
  **Off** to **Read and append to any board**. New projects start with **Read
  and append**.

## Shortcuts

On a Mac, press `Cmd` instead of `Ctrl` and `Option` instead of `Alt`. With its
trackpad, pinch to zoom and scroll with two fingers to move around the board.

| Keys | Action |
| --- | --- |
| `Scroll` | Zoom around the pointer |
| `Ctrl` + scroll | Zoom in finer steps |
| `Space` + drag | Move around the board |
| `Alt` + scroll over a selected stack | Preview its versions beside the cover |
| `Ctrl` + click | Add a picture to the selection, or remove it |
| `Shift` + click | Select the row or rectangle of pictures in between |
| `Alt` + click | Pick a picture's size |
| `Alt+R` | Fit the selection to the picked size |
| `Alt+S` | Turn object snap on or off |
| `Ctrl+'` | Turn grid snap on or off |
| `F2` | Rename the selected picture, board or folder |
| `Ctrl+C`, `Ctrl+V` | Copy and paste, including to and from other apps |
| `Alt+C`, `Alt+Shift+C` | Copy the file path, or the file URI |
| `Ctrl+F` | Search the open PDF |
| `Alt+J`, `Alt+Left` | Go to the latest generation job, then back |
| `Ctrl+S`, `Ctrl+Shift+S` | Save now, or save a copy of the board as a project |

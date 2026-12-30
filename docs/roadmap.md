# Roadmap

Mura grows one useful piece at a time. This page is a direction, not a promise:
order and scope can change. What already works is listed under
[features](feature-inventory.md).

## Next

- **More testing of the preview.** The Windows and Mac installers are out. Each still
  has to pass its full checklist on a clean computer:
  [Windows](windows-preview.md#clean-machine-acceptance),
  [Mac](mac-preview.md#clean-mac-acceptance).
- **Smoother panning on large boards.** Overviews are already much faster than
  they were, and there is more to do.
- **Copying into more apps.** Check copied pictures and files in more of the
  programs people use beside Mura.

## Later

- **Moving pictures.** Play model animations and video on the board.
- **Playable prototypes in a tab.** Try a small game idea next to its references
  before building it in an engine.
- **Dependency links.** Connect boards or items that rely on each other. A link
  could open the board it points to, and all links could be shown or hidden at
  once.
- **More of ComfyUI.** Run several connected nodes in one go, and use a ComfyUI
  server on another computer.
- **Reference overlay.** Keep selected pictures on top of other windows, with the
  board and its controls hidden. Until then, the simple route is to copy pictures
  into PureRef; opening `.pur` files directly has low priority.
- **Sync between computers.** This comes after local saving has proved itself.
- **Linux.** It needs its own testing first. Access for local agents and finding
  Blender and Codex still have to be written for it.

## Open questions

- What should a dependency link connect: single items, whole boards or both?
- Is backup enough, or do people need sync or live collaboration? These are three
  different features.
- How should older projects move to a new file format when one is needed? Today,
  boards keep their format until they use a feature that needs a newer one.

# Mura Feature Inventory

Updated 2026-11-14. This records ideas, not a commitment to implement everything.
Only the first development slice is planned in detail. Revisit priorities as the app is used.

## Purpose And Decisions

- Track game-development progress in a visual workspace, not merely collect images.
- Develop step by step; do not design all future features now.
- Reuse a mature infinite-board editor rather than build one from scratch.
- **Decided:** Product name Mura; repository `InfiniteLife/mura`.
- **Decided:** Electron desktop application.
- **Proposed:** React + TypeScript + tldraw SDK, using supported extension APIs.
- Windows is the initial development target. Other desktop platforms are not yet commitments.
- Separate application and repository from Lithweave/Unreal.

## Core Experience

- Infinite board with text/notes and drag/drop of concept art, images, and eventually other files.
- Smooth panning and zooming, comfortable navigation, stable selection visuals.
- Preserve original image detail; zooming back in must not leave images or notes blurry until hovered.
- Large images should arrive at a sensible displayed size without reducing stored source quality.
- Reliable copying and pasting into the app and out to other applications, including Ctrl+C for images.
- Reliable saving, closing, reopening, and media persistence.
- Multiple saved boards and tabs within the application.
- Inactive boards may remain unloaded. Hundreds of high-resolution images do not all have to be resident at once.
- Dark appearance, with Kanvaz's style preferred over tldraw's default white appearance.
- Grid snapping/alignment for images is a useful convenience, not a first-slice prerequisite.

## Future Possibilities

- Preview 3D meshes and characters, animations, and video.
- Tabs for small playable prototypes or mini-games, then move successful ideas into Unreal.
- Tabs for other development tools. Embedding arbitrary native applications is not promised.
- Generate-image action, potentially through a Codex connector, displaying results on the board.
- ComfyUI-style node workflows with local or remote models. The current image-pipeline demo is a reference, not a selected backend.
- Cloud synchronization. Backup, own-device sync, and realtime collaboration are distinct and not yet chosen.
- More progress-tracking tools as needs become clear; no task-management schema has been requested yet.

## PureRef: Lower Priority

- Original idea: drop a `.pur` file, show a preview linked to the source, open in PureRef, and refresh after edits.
- The user subsequently deprioritized direct import/synchronization.
- Always-on-top, focused/locked viewing, and selected-image overlays remain possibilities.
- For an overlay, selected images retain their opacity while the board background and controls disappear.
- Copying images into PureRef and using its existing functionality is an acceptable workflow.

## Experience And Constraints

- Previously considered Excalidraw, Konva, and Kanvaz. Kanvaz is the application, not the Konva library.
- The user's [Kanvaz feedback](https://github.com/p4inz-code/kanvaz/issues/18) documents blur, flicker, PureRef import trouble, and the overlay idea.
- The user also found copying images out inadequate. These are acceptance concerns, not proof of an Electron limitation.
- No elaborate preliminary benchmark campaign. Use a small functional check and normal interaction; do not invent FPS or image-count guarantees.
- Keep original files and user-authored work safe. Never assume a prototype may be overwritten.
- Personal use, open-source publication, and commercial distribution have different licensing implications. The application license is undecided; tldraw's terms remain separate.

## Still Open

- Visual identity.
- Portable storage format and whether external files are copied, linked, or both.
- Cloud provider, account model, synchronization/conflict behavior, and collaboration scope.
- Exact 3D formats, embedded prototyping tools, and image-generation providers.
- Production SDK licensing and the license for our own application code.

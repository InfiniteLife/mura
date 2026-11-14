# Excalidraw Integration Trial

Disposable experiment, not Mura's selected editor or production storage format.
Approved questions: original-preserving batch imports, comfortable image sizing,
copy/paste, save/reopen, zoom-dependent grid snapping, and one interactive embed.
No Excalidraw source patches. See [results and limitations](../../docs/research/2026-11-14-excalidraw-trial.md).

Run from the repository root after its normal dependency/Electron setup:

```powershell
npm --prefix experiments/excalidraw ci
npm --prefix experiments/excalidraw run dev
```

The trial uses port 3002 and a separate `Mura-Excalidraw-Trial` Electron profile.
Only put disposable test data here. Saving is an explicit trial snapshot, not
autosave or Mura's future portable-project format. The tldraw board is untouched.

`npm --prefix experiments/excalidraw run check` runs the bounded Electron check
with a temporary profile, then closes its windows/server. It exercises the system
clipboard, replacing its current contents with generated test images/text.
`build` checks bundling only; this experiment runs through the dev server and is
not a packaged desktop build. The default image tool is hidden in adapted mode
so its lossy importer is not confused with the custom importer.

The grid selector distinguishes Excalidraw's fixed grid from a custom adaptive
grid implemented through its public API. Double-click the 3D card, then use its
Rotate button. Neither grid preference nor the cube's rotation is persisted.
PNG original copying is a separate button; Ctrl+C retains SDK scene-copy behavior.

Known baseline issues include high-resolution render-cache detail loss, dark-mode
image color adjustment, blocked CDN font-fallback console warnings, and npm audit
findings in the SDK dependency tree. Do not use this disposable trial as a secure,
durable media library or import untrusted documents. See the results for boundaries.

## Checkpoints

- [x] Observe stock 0.18.1 import behavior.
- [x] Compare original bytes and dimensions through a public-API importer.
- [x] Check batch undo, resize, zoom/pan, clipboard, and snapshot restart.
- [x] Check fixed and zoom-adaptive grid snapping with pointer drags.
- [x] Interact with a simple Three.js embed without editor source modifications.
- [x] Record concrete limitations and whether a fork is justified.

# Excalidraw Integration Trial

Disposable experiment, not Mura's production storage format or finished main app.
The user selected Excalidraw as the board direction on 2026-11-15; the experimental
bundle patch still needs a maintainable source build before main-app integration.
Approved questions: original-preserving batch imports, comfortable image sizing,
copy/paste, save/reopen, zoom-dependent grid snapping, and one interactive embed.
The default mode leaves Excalidraw unpatched. See [baseline results](../../docs/research/2026-11-14-excalidraw-trial.md)
and the subsequent [targeted renderer experiment](../../docs/research/2026-11-14-excalidraw-renderer-patch.md).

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

In adapted mode, the wheel zooms around the pointer; hold Ctrl for five-times-finer
zoom changes (Cmd also works). Space-drag still pans, and Shift-wheel retains
horizontal panning. Wheel input over controls or active embeds is not intercepted.
Stock mode retains upstream navigation. With the dev server running,
`node experiments/excalidraw/verify-navigation.cjs` checks navigation in its own
temporary-profile window without changing the clipboard or the user's board.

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

## Patched Renderer Experiment

```powershell
npm --prefix experiments/excalidraw run dev:patched
npm --prefix experiments/excalidraw run check:patched
npm --prefix experiments/excalidraw run build:patched
```

Stop the other trial before launching; both use port 3002. The patched launcher
uses its own `Mura-Excalidraw-Renderer-Trial` profile, separate from baseline data.
Its header says `Patched renderer trial`. Checks use temporary profiles instead.

The patch draws raster images directly into the viewport canvas, bypassing the
per-element image cache, and applies dark-mode filtering per drawing operation
rather than to the final composited static canvas. It does not increase cache
limits, add a tiling system, or change image files/document storage.

`renderer-patch/plugin.mjs` parses the exact installed 0.18.1 readable JS chunk,
inserts the bounded changes at syntax-tree locations, and rejects a changed SDK
hash. It operates in Vite's prebundler and production bundler; it does not edit
installed dependencies. `build:patched` intentionally uses the readable SDK module
too, so it cannot quietly build the unpatched production entrypoint. This is a
disposable investigation mechanism, not the proposed way to maintain a release.
Restart the dev server after editing the patch.

On Windows, `node experiments/excalidraw/verify-launcher.cjs` checks that the real
launcher exposes a visible native window. Run it while a trial dev server is
already running. It opens and closes only its own temporary-profile test window;
it does not stop the server or touch the open trial's data. Playwright's separate
Electron launcher does not cover this Windows startup behavior.

The comparison and regression checks pass for the recorded fixtures. No frame-time
or many-image performance guarantee is established. Existing dependency-audit,
font-fallback, packaging, and durable-storage limitations still apply.

User feedback on 2026-11-15: navigation is usable with a few images, but panning
feels somewhat choppy. This is unresolved, not an established Electron limitation
or a measured frame rate. Defer a broad performance campaign; do not describe the
trial as proven smooth at high refresh rates.
The subsequent user-requested [image-count graph](../../docs/research/2026-11-15-excalidraw-image-scaling.md)
records a bounded overview check up to 128 references, including the slower
instrumented zoom result and the distinction between callbacks and presentation.

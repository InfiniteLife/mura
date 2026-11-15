# Mura First Desktop Board Design

Historical as of 2026-11-15: the user selected Excalidraw instead of tldraw.
Preserve this design as context; use the current [roadmap](../../roadmap.md) for
the next slice. Its tldraw persistence assumptions do not apply to Excalidraw.

Status: proposed for review. Electron is approved; this written design and its
implementation details have not yet been approved. Repository setup is not app implementation.

## Intended Outcome

A small development version of Mura, the user's visual game-development workspace:
launch a desktop window, drop reference images, write notes, navigate comfortably,
and return to the same board after a normal restart. It is not yet the complete
reference-management or progress-tracking product.

The user's priorities are smooth interaction, retained image quality, reliable
basics, and incremental development. No benchmark campaign is required to start.

## Scope

- Windows-first Electron host with React, TypeScript, and the tldraw SDK.
- One dark board using tldraw's normal tools, text, selection, and navigation.
- Local images display at a maximum initial longest edge of 480 screen pixels,
  preserving aspect ratio and never enlarging an image beyond its source-sized
  board dimensions. This is a proposed convenience default, not a quality limit.
- Preserve original imported raster file bytes and original pixel dimensions.
  Changing a shape's displayed dimensions must not resample its stored image.
- Normal close/reopen retains board content, local media, and camera state using
  tldraw's local persistence in a dedicated Electron application profile.
- A visible indication that this is a development version with app-managed storage.

Native clipboard enhancements, portable project files, multiple boards, arbitrary
file attachments, 3D, video, AI generation, sync, and PureRef integration are outside M1.
Keep standard editor copy/paste working, but do not claim external clipboard parity
until M2 verifies it with real applications.

## Architecture

Use a clean app rather than copying the image-pipeline starter. That starter adds
Cloudflare/Replicate and graph execution unrelated to the first board.

The React renderer owns the editor and presentation. Electron's main process owns
the window, lifecycle, and native integration. A preload script exposes only named,
typed operations; there is no generic IPC, filesystem, or shell escape hatch.
Use `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`.
Allow only the app's development origin or packaged content; block unexpected
navigation/new windows and keep web security enabled.

Proposed tooling: electron-vite with React/TypeScript. It builds main, preload,
and renderer together without importing the generation demo's Cloudflare setup.
Use Node 24 for development. Resolve and lock supported dependency versions at
implementation time, starting from the inspected tldraw 5.6.0 API surface.

Retain normal SDK shapes and behavior. Customize image creation through an
ImageShapeUtil subclass, not a new image renderer or a fork of tldraw. Configure
ImageAssetUtil to retain original dimension metadata; its inspected default caps
dimensions at 5000. Verify storage separately instead of assuming that metadata
configuration proves byte preservation.

## State And Persistence

M1 uses one named persistence key, `mura/main-v1`, in a dedicated Electron
userData profile. This is deliberately not the existing browser demo's storage.
Do not import, clear, or modify that demo's browser data.

Let the SDK own its document/session schema and IndexedDB asset persistence in
this slice. Do not introduce a second JSON store, duplicate autosave scheduler,
or migration framework. Surface load/storage/import failures without silently
substituting a fresh board. Existing SDK file-size limits remain explicit; do not
remove safety limits merely to make an unsupported file appear to import.

App-managed storage is not backup, portable save, or cross-device sync. M2 requires
a separately reviewed persistence design before important project data is entrusted
to the app. No automatic migration or deletion of the prototype is authorized.

## First-Slice Acceptance

1. The development app opens a dark board without starting Cloudflare or requiring an account/API key.
2. A 3840x2160 image dropped at zoom 1 initially occupies 480x270 board units;
   at zoom 0.5 it occupies 960x540. A 200x100 image at zoom 1 stays 200x100.
3. The stored raster file's hash and decoded dimensions match the input. Resizing
   the displayed shape does not change those values.
4. A note, image, and camera position survive a normal app close/reopen in the
   same profile. Clearing the profile is destructive and is not part of the test.
5. An invalid/unsupported import or storage failure has a visible error; no silent
   empty-board fallback. Existing editor shortcuts and image resizing still work.
6. The renderer cannot invoke arbitrary Node APIs, navigate to an untrusted site,
   or create an unrestricted extra window.

Use a few focused tests for dimension policy and native-window restrictions, plus
one ordinary interaction/restart check. No fabricated 60-FPS or hundreds-of-images claim.

## Licensing And Delivery

Do development only until the appropriate tldraw production license is settled.
Keep SDK attribution and checks intact. A local executable is not automatically
exempt from production licensing. Packaging/signing/public release is not M1.

## References

- [Electron security](https://www.electronjs.org/docs/latest/tutorial/security)
- [electron-vite](https://electron-vite.org/guide/)
- [tldraw persistence](https://tldraw.dev/docs/persistence)
- [tldraw assets](https://tldraw.dev/docs/assets)
- [tldraw licensing](https://tldraw.dev/community/license)

Local context inspected on 2026-11-14: the separate browser demo uses React,
TypeScript, Vite, Cloudflare, and tldraw 5.6.0; it has no Git repository. No source
or saved data from that demo is included here.

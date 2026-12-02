# Image Size Picker And External Copy

## Behavior

- Alt+left-click an image with the selection tool to pick its displayed size in
  board units. Alt+R fits each selected unlocked image inside those bounds without
  stretching, around its existing center. The current proportions, crop, rotation,
  flips and original asset remain unchanged. The buffer lasts for the app session
  and works across boards. Alt-drag retains native duplication.
- Image geometry and attached drawing arrows resize in one undoable operation.
  Text fields, dialogs, cropping and in-progress board operations block the shortcut.
- Ctrl+C with one selected image supplies a full-resolution PNG, not plain-text
  Excalidraw JSON. It copies the original image, not a board screenshot. The
  original JPEG/WebP stays unchanged when a PNG clipboard representation is made.
- Private clipboard data lets Mura restore displayed geometry, name and generation
  provenance with a fresh element identity. Mixed-item/connected-setup copy retains
  its existing native behavior. The separate Copy original PNG action is unchanged.

## Implementation

Public pointer gesture subscriptions distinguish clicks from native Alt-drags.
The size operation uses newElementWith and immediate history capture. A maintained
SDK re-export supplies the existing bound-arrow updater; its explicit element map
is threaded into elbow routing so detached arrow copies do not acquire diagonal
segments. Existing updater callers retain their defaults.

The clipboard carries standard image/png and a private web custom format, using
the [Chromium clipboard format API](https://developer.chrome.com/blog/web-custom-formats-for-the-async-clipboard-api).
No internal JSON is offered as text/plain for a single-image copy. On paste, the
PNG snapshot must match before private metadata is restored. The original-image
import path handles ordinary external images. A one-condition SDK patch gives
host-restored scene elements priority over the accompanying PNG flavor.

## Verification

- Typecheck and isolated production build pass; 127 tests in 23 files pass after
  the multiple-image follow-up below.
- `scripts/verify-image-size.cjs` checks actual Alt-click/Alt-R, zoom-independent
  dimensions, mixed image proportions, original files, crop/rotation/flips, locked
  images, straight/elbow connections, Undo/Redo, text-field guards, Alt-drag,
  cross-board use and autosaved geometry.
- `scripts/verify-image-clipboard.cjs` first reproduced text-only Ctrl+C. It now
  checks PNG dimensions/no plain text, native paste and context-menu paste,
  metadata/geometry preservation, Undo, unrelated external PNGs and JPEG conversion.
  Browser clipboard calls are intercepted to preserve the user's OS clipboard;
  single-image Windows/Codex paste delivery remains a manual acceptance check.
- The fixture-only generation-editing check passes, including internal connections,
  native shortcuts, framed input ordering, navigation and restart persistence.
- All eight source patches apply through the upstream candidate check at v0.18.1.
  This proves applicability, not compatibility with a newer upstream release.

Checks used disposable profiles, generated images and a separate build directory.
No real provider/model runs, user-board edits or performance claims.

## Separate Multiple-Image Copy

Ctrl+C on an image-only selection now writes separate originals to the native file
clipboard. The host image menu offers Copy image / Copy images as files; advanced
drawing/connected-setup copy remains scene-oriented. Copy progress is visible and
overlapping host image-copy commands are blocked until the pending copy finishes.

The typed desktop bridge accepts image data, not arbitrary paths or clipboard
formats. Main validates the complete selection, creates safe unique names beneath
the temporary `mura-clipboard` folder, and writes original bytes. Content-based
paths reuse identical exports. Copies remain there after exit for later paste;
normal temporary-folder cleanup may eventually remove them. Project assets are
never renamed, moved or modified.

The installed Electron 45 clipboard API maps
[text/uri-list to native copied files](https://www.electronjs.org/docs/latest/api/clipboard-item#files-the-texturi-list-mime-type).
A private format retains board data. Keyboard paste checks a hash multiset against
the pasted file snapshot before restoring metadata; native menu paste reads the
current private payload. Mura restores independent images, relative layout and a
single undo step. Other destination apps must support pasting files; no universal
multi-image support is claimed.

`scripts/verify-multiple-image-clipboard.cjs` checks byte-identical PNG/JPEG files,
unique names, layout/metadata, Undo, context-menu Copy/Paste, mixed selections and
a delayed-copy gate. Its default intercepts native clipboard writes. The user
approved an actual `--native` check using two generated images: Electron and an
independent Windows Forms GetFileDropList reader saw both native file references,
and real Ctrl+V into Mura preserved their board properties. The prior Windows
clipboard contents were restored afterward. No external app content was changed.

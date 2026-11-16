# Generation Editing Follow-up

Scope: connected setup copy/duplicate, labeled/reorderable inputs, image Edit
with AI, and result-to-producing-generator navigation with the existing Back.
No real generation, model downloads, ComfyUI startup, or GPU model loading was
performed for this change. Tests use disposable profiles and a local HTTP fixture.

## Design

- Keep the existing board JSON, arrow bindings/order, immutable result provenance,
  media assets, Details panel and navigation bookmark. No migration or new graph store.
- Last image-capable editing configuration is a local preference. Clear prior
  instructions, preserve workflow values, and wait for an explicit Generate action.
- A narrow upstream-tracked SDK patch includes internal arrows only at native
  copy/duplicate/Alt-drag entry points, preserving native binding/history handling.
  Normal selection, lock and stacking operations are unchanged. Include copied
  elements in scene order even when a frame already contains some input wires.
- Copied strips receive independent group IDs; results still identify the actual
  generating run and producer, not a new node that never generated them.

## Evidence

- Unit tests cover internal-only selection, identity/binding remapping, original
  asset/provenance retention, input order, editing configuration, copied strips,
  and foreground-object context hit testing.
- `--generation-editing` exercises native Copy, Duplicate and Alt-drag, Ctrl+C/V/D,
  internal binding isolation and undo, native Lock, overlapping-object menus,
  input reorder/undo/redo and stacking isolation, framed clipboard input order,
  remembered workflow and instruction focus, same/cross-board producer navigation,
  exact same-board return and restart persistence.
- `--generation-wires` samples held-pointer movement and existing wire interactions.
- `--quiet-generation` covers four-image batches, navigation, saves, failures,
  editing guards and restart using only simulated outputs.
- Typecheck, 123 unit tests, source SDK preparation and an isolated application
  build passed. Source patch applicability was checked against the pinned v0.18.1;
  this is not approval of a newer upstream release.

One quiet-test attempt stopped in the pre-existing installation-settings setup
with a Windows EPERM file-rename failure, before board/generation testing. It was
not hidden with production retry logic; the fresh isolated rerun was checked.
No frame-rate/GPU benchmark or real-provider behavior claim is made here.

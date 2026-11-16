# ComfyUI Convenience Verification

## Delivered Slice

Follow-up: the [guided installer](2026-11-16-comfy-installer.md) is now implemented
and verified. The results below describe the earlier existing-installation slice.
The deferred wrong-address HTML error below is also fixed in that follow-up.

Existing-installation selection, named workflow library, custom workflow saves,
Start ComfyUI, Open ComfyUI, and opt-in automatic startup. Automatic startup is
off by default, including for old preferences. No board-format migration, model
copies, package upgrades, or modifications to third-party environments.

## Verification

- `npm test`: 17 files, 92 tests passed.
- `npm run typecheck`: passed.
- Electron/Vite build to absolute `.cache/comfy-check-build`: passed. The user's
  running app/profile was not closed, cleared or rebuilt underneath it.
- Isolated `scripts/verify-generation.cjs`: installation picker, immediate
  checkbox persistence, default-off startup, named custom workflow reuse, pointer
  connections, exact output hashes, board switching, autosave and duplicate-free
  reopening passed.
- `--status-ordering`: delayed discovery with a newer ready event passed. This
  failed before the fix because the dialog reverted to Starting indefinitely.
- Cancellation regression failed before the fix (still waiting after abort),
  then passed: a cancelled job releases its wait immediately while shared server
  startup continues, and cannot submit a generation afterward.
- Owned-startup failure also verifies that launcher children are stopped in the
  current Windows test environment. No new process-management framework added.

## Real Existing Installation

3D Gen Studio's existing ComfyUI 0.42.0 / Python 3.13.5 / torch 2.10.0+cu130,
NVIDIA RTX 3080 Ti Laptop GPU (16 GiB). Mura started it on test port 8191 using
the existing `comfy-data/models` directory and isolated Mura scratch directories.
The named **Edit image** preset used the existing Qwen Image 2.1 INT8 model,
Qwen3-VL encoder and VAE. No dependency or model installation was performed.

Connected board note and original image reached the workflow; the generated
image was painted on the original board, saved byte-for-byte, and reopened once.
The fixture reference is a solid color, so this verifies image-input plumbing,
not preservation of a detailed character's identity.

Two real runs completed in 85.47 and 83.93 seconds of server-reported workflow
execution. These are functional observations, not a performance benchmark or
minimum hardware claim. The later output SHA256 is
`cbe796edf7e0cc9c856ce027ecb7bc745758639f7a53ed93e9d63da9f5057eab`.

The Windows child server retained Playwright's debugging pipe after native app
closure. The harness now stops only the server belonging to its exact disposable
profile. An initial harness path-escaping error interrupted automatic cleanup;
`--live-installation --reopen-result` then verified cleanup, painted reopening,
single insertion and clean closure without another expensive generation.

Latest UI/lifecycle fixes were rerun against the full fixture and unit suite;
the real model was not repeatedly rerun for those independent changes.

## Review And Boundaries

A fresh read-only reviewer found two Important issues (cancellation and stale
dialog status); both have failing-before/passing-after checks. No Critical
issues were identified. Minor deferred: an unrelated HTTP service that returns
HTML at `/system_stats` can produce a technical JSON error instead of a friendly
wrong-address explanation. It is rejected and is never stopped.

Decisions retained: use the existing ignored plan ledger on Windows; deliver
guided installation as its next independent slice; keep the unrelated legacy
renderer changes untouched; push the approved work to its existing feature
branch per repository instructions, without merging or publishing a release.
Their costs are respectively different bookkeeping, installation still required
for new users, no legacy cleanup, and no main-branch/release delivery claim.

At this slice's delivery, guided installation was scoped but not implemented. Automatic
Comfy Desktop adopted-folder detection, universal GPU/runtime compatibility,
packaged distribution, full graph editing and FPS guarantees are not claimed.
The overall convenience goal remained active until the guided installer follow-up.

# Guided ComfyUI Installation

This continues the approved convenience goal after installation selection and
the workflow library. Implementation, focused/live verification, and fresh review
are complete. No downloads are authorized merely by
opening the setup screen.

## Intended User Flow

1. AI connections offers **Install ComfyUI...**. Existing installations remain
   the recommended choice so their models and environments are reused.
2. A native folder chooser selects the parent directory. Show a separate, new
   `MuraComfyUI` destination, hardware compatibility, exact package/model sizes,
   required free space and licenses/source links before confirmation.
3. Offer the curated Z-Image Turbo text/variation starter pair. Check the known
   existing model roots for the three exact files, not a recursive disk scan.
   Reuse verified existing files through a Mura-owned model-path configuration;
   only missing files are downloaded. Never alter third-party directories.
4. Explicit **Install** downloads pinned, hash-verified artifacts, shows real
   bytes/progress, extracts into a new staging directory, and registers the
   installation only after validation succeeds. Failed or canceled setup is
   clearly incomplete; never overwrite an existing installation.
5. Select the installed entry, leaving automatic startup off. Start/Generate
   uses the existing lifecycle service. No embedded full ComfyUI graph editor.

## Bounded Implementation

- First supported package: Windows x64 NVIDIA RTX. Probe the installed GPU and
  driver and explain unsupported/unknown hardware instead of choosing an
  unverified alternate backend. Establish the model-memory compatibility gate
  before implementing it; the actual 16 GiB workstation is not a minimum spec.
- Use the official self-contained portable package rather than a new Python,
  Git, pip, or custom-node dependency manager. No implicit custom-node installs.
- Native main-process install state owns the selected destination, manifest,
  progress and cancellation. Renderer requests refer to native-approved plans,
  not arbitrary URLs or executable paths. Closing setup does not block boards.
- Use the Windows system libarchive `tar.exe` only after testing its 7z support
  and safe extraction of the verified archive. Do not silently fall back to an
  arbitrary executable from PATH.
- Disk estimates include the archive, extraction and missing models. Validate
  path containment and existing directories before rename or cleanup. Only
  setup-owned temporary files can be removed. Preserve recoverable failure logs.
- Reuse existing typed IPC and installation discovery, with a small dedicated
  installer module. No generic download manager or package framework.

## Verified Manifest Inputs (2026-11-16)

Official [ComfyUI release v0.45.0](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.45.0):
`ComfyUI_windows_portable_nvidia.7z`, 2,071,479,423 bytes,
SHA256 `60c12e8c7af778047ad0413722dd3dc0f6ca773a41cbf5cb229ee9bc92c44a6f`.
The official portable guide distinguishes CUDA 13.0 RTX and legacy CUDA 12.6
packages; use its current driver requirements, not an inferred threshold.

[Comfy-Org Z-Image-Turbo](https://huggingface.co/Comfy-Org/Z-Image-Turbo), pinned
revision `6fc90a3b1b653e935a0d175e260736de25b84df5`, under `split_files/`:

| Relative Model Path | Bytes | SHA256 |
| --- | ---: | --- |
| diffusion_models/z_image_turbo_int8_convrot.safetensors | 6201001296 | be517ebd47c912a5626a588e1aeea43e6be4a43c0cdcd2b48a2a780d9f358635 |
| text_encoders/qwen_3_4b_fp8_mixed.safetensors | 5631994051 | 72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15 |
| vae/ae.safetensors | 335304388 | afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38 |

## Acceptance

Focused tests: reused versus missing models, checksum failure, low disk space,
cancel/interrupted download, existing destination protection, explicit approval,
and registration only after complete extraction. Fixture downloads exercise the
full native path without another large workstation download. An isolated app
check verifies the setup review/progress/error screens and default-off startup.
Do not call the installer ready from mock UI alone: verify the actual portable
archive/extractor contract and record any untested hardware boundaries.

## Execution Evidence

- Native fixture checks cover reused/missing models, bad checksums, active
  cancellation, existing destination/extraction ownership, low space, plan IDs
  and registration only after extraction. Full suite: 19 files / 107 tests passed.
- Isolated setup UI checks review before download, one confirmation button,
  real progress-state rendering and default-off installation selection.
- The official 2,071,479,423-byte archive was downloaded and verified, then
  extracted with Windows system tar. Extracted runtime: 4,549,125,960 bytes;
  reserve 6 GiB for extraction plus another 1 GiB for temporary space.
- All three existing starter models were verified and referenced in place.
  Fresh portable runtime startup and one real Z-Image generation passed without
  dependency installation. After review, the final nested portable layout was
  installed again from the verified cache and generated successfully (12.47
  seconds server execution, not a startup or performance benchmark).
- Review fixes: publish the intact portable tree with one rename, check hard-link
  support before downloads, and retain setup failure diagnostics. Each has a
  failing-before/passing-after regression. No unresolved Critical/Important finding.
- A real cold start exceeded the earlier 90-second bound. Startup now allows five
  minutes with visible background status; a regression crosses the former cutoff
  without restarting the child. Final real runtime verification passed, and
  cancelling a generation still stops its wait immediately.
- Typecheck, isolated build, setup UI, and original generation UI passed after
  the final changes. See the [verification report](../../research/2026-11-16-comfy-installer.md)
  for the completion audit and explicit hardware/recovery boundaries.

# Guided ComfyUI Installer Verification

## Scope

Reviewed installation of official ComfyUI portable and the Z-Image Turbo image
starter workflows. Native folder approval and a current plan ID authorize the
operation. Renderer content cannot supply executable paths or download URLs.
Existing installations remain the recommended route when already configured.

## Evidence

- Full unit suite: 19 files / 107 tests passed; typecheck and isolated build passed
  after the final changes.
- New focused checks: actual HTTP bytes and hashes, bad checksum rejection,
  active cancellation and partial cleanup, real 7z extraction, model reuse,
  missing model installation, low space, existing destination protection,
  native plan confirmation, and no premature installation registration.
- A failing cleanup-ownership regression proved a pre-existing stage directory
  could be removed; the fix only cleans a stage created by this invocation.
- Isolated setup UI passed: download/reuse review, no installation merely by
  reviewing, one explicit Install confirmation, progress, and selection with
  automatic startup off. No redundant approval checkbox.
- Existing generation UI passed again, including named workflows, native
  settings, connections, exact output bytes, save and duplicate-free reopening.

The large-file test used the actual pinned official release:
`ComfyUI_windows_portable_nvidia.7z`, 2,071,479,423 bytes,
SHA256 `60c12e8c7af778047ad0413722dd3dc0f6ca773a41cbf5cb229ee9bc92c44a6f`.
Windows system `tar.exe` (libarchive 3.8.9) extracted 63,143 files / 4,549,125,960
bytes. The installer conservatively budgets 6 GiB for extraction plus 1 GiB for
temporary space, in addition to missing downloads.

All three starter models were hashed and reused from the existing prepared
installation, through the new installation's own `extra_model_paths.yaml`.
No model or third-party package was copied, rewritten or upgraded. The official
portable runtime then started and generated an image on the RTX 3080 Ti Laptop
GPU (16 GiB), Python 3.13.14, torch 2.14.1+cu130, ComfyUI 0.45.0. ComfyUI reported
11.60 seconds for the initial workflow. After the publication fix, a second
installation used the verified archive cache and final nested portable layout;
the real runtime generated again in 12.47 seconds. These are server workflow
times, not startup times, a benchmark, or a minimum hardware promise. The final
768 x 768 PNG was visually inspected.

The final cold-start check initially hit Mura's 90-second startup deadline while
ComfyUI was still loading (no Python exception in the fresh server log). Startup
now allows five minutes, with visible background status. A failing-before/passing-
after test advances beyond the old cutoff and confirms the same child becomes
ready. The final real startup/generation passed; cancellation of a waiting job
remains immediate. The verification server was stopped after completion.

Reproduce deliberately (first command downloads about 2 GB; existing starter
models are required and the script refuses additional model downloads):

```powershell
node scripts/verify-comfy-installation.cjs --download-package
node scripts/verify-comfy-installation.cjs --verify-runtime
node scripts/verify-comfy-setup.cjs
```

The real test installation and package cache live under
`.cache/comfy-installer-live`, ignored by Git. Its server uses test port 8192 and
is stopped afterward. The user's active Mura profile was not closed or changed.
The UI check uses an isolated profile with fixture setup-state replies; real
download/extraction/runtime evidence comes from the native checks above.

## Boundaries And Decisions

- Fresh independent review found two Important issues: piecemeal publication
  could leave a broken final folder, and a filesystem without hard links could
  be rejected only after a large download. Both are fixed and regression-tested.
  Publication claims a new parent exclusively and renames the intact portable
  tree once; a failed publish removes only its empty parent. A native hard-link
  probe now runs before confirmation and again before installation.
- Review also found that setup errors were not durable. Treated as required by
  the plan, not deferred: the last failure/cancellation, phase, plan and timestamp
  are saved in profile-local `comfy-setup-last.json`. Logging failures are visible.
  No unresolved Critical/Important findings remain from this review.
- Guided package support is Windows x64 NVIDIA RTX with a CUDA 13-compatible
  driver. Other machines can connect an existing server; no backend substitution.
- Starter downloads are Z-Image creation/variation. Qwen generation/edit presets
  remain available for installations containing their models, including the
  already-verified 3D Gen Studio environment.
- Completed downloads remain cached. Downloaded models share disk storage with
  their installer-owned cache through hard links; pre-existing external models
  are only referenced. An incompatible filesystem is rejected before downloads
  with writable-NTFS guidance, not a hidden copy or model-directory rewrite.
- A handled cancel/failure removes only this operation's partial/staging files.
  Hard crashes may leave unclaimed temporary files; no automatic destructive
  recovery is attempted. Existing final destinations are never overwritten.
- Model memory and speed depend on hardware and resolution. No universal GPU,
  desktop-distribution or FPS claim is made.
- No board format, upstream Excalidraw patch, third-party environment, or existing
  model was changed. The four pre-existing legacy worktree edits remain separate.

## Completion Audit

| Requested Outcome | Evidence / Boundary |
| --- | --- |
| Pick a named workflow and Generate | Existing built-in Z-Image/Qwen presets and saved custom library; generation UI regression passed. |
| Import an advanced workflow once, without starting in Downloads | Remembered import directory, initially bundled examples; covered by workflow-library tests. |
| Reuse 3D Gen Studio or another installation | Native picker/discovery, original model roots and separate scratch files; real 3D Gen Studio proof is in the convenience report. |
| Start button and optional startup | Start ComfyUI and immediately saved checkbox; defaults false, including old preferences and newly installed entries. Native and UI checks passed. |
| Offer installation and starter workflows | Reviewed official package plus Z-Image create/variation models; exact sizes/hashes, source links, real progress and Cancel. Real package installed and generated. |
| Avoid duplicate models and unapproved changes | Existing exact models hash-verified and referenced, only missing artifacts downloaded after confirmation; fixture and real reuse checks passed. |
| Clear failures and safe retry | Checksums, filesystem/space checks, owned cleanup, intact publication and durable error record have focused tests. Hard-crash leftovers are retained conservatively. |
| Keep boards and future upstream updates intact | No board migration or vendor changes; original generation/save/reopen test passed. Full graph editing remains future work. |

Verification artifacts are ignored local files under `.planning/comfy-installer`,
`.cache/comfy-installer-live`, and `output/playwright/comfy-setup`. The setup UI
check exited normally, as did the original generation check; no verification
server was left running. The user's open application was not restarted.

Sources: [official portable guide](https://docs.comfy.org/installation/comfyui_portable_windows),
[pinned release](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.45.0),
[pinned model repository](https://huggingface.co/Comfy-Org/Z-Image-Turbo/tree/6fc90a3b1b653e935a0d175e260736de25b84df5),
[NVIDIA driver compatibility](https://docs.nvidia.com/deploy/cuda-compatibility/minor-version-compatibility.html).

# Convenient ComfyUI Setup

## Approved Intent

The user approved a workflow library and existing-installation selection first,
followed by guided installation. Normal use is choose a named workflow, connect
board inputs, and Generate. API JSON and input mapping are advanced setup only.
The user additionally requires a Start ComfyUI button and automatic start when
Mura opens, disabled by default. Earlier instructions delegate document review;
continue implementation and accept subsequent UI feedback rather than asking the
user to review another document.

## First Slice

- Detect known local installations, especially 3D Gen Studio and Mura's prepared
  installation. Allow a native folder picker for other supported layouts. Store
  selection locally. Never execute a renderer-supplied program or shell command.
- Start explicitly with a button, on Generate when a selected installation is
  stopped, or at app startup only when opted in. Coalesce simultaneous starts.
  Startup must not block the board. Show starting, ready, and failure states.
- Reuse a compatible running server; never stop unrelated servers or upgrade
  another application's Python, packages, custom nodes, or model files.
- A Mura-started process uses its own input/output/user directories and log;
  reference existing model directories in place. No model copies or downloads
  in this slice. Preserve the existing manual local-server URL option.
- Offer a small named workflow library with built-ins and saved custom workflows.
  Built-ins include prebound prompt/image inputs. Distinguish ready, unavailable
  models/nodes, and not-yet-checked when the server is stopped.
- Start with existing Z-Image Turbo generation/variation and Qwen Image 2.1
  generation/editing using the files already present on this workstation.
  Official source templates inform these presets; availability is not a claim
  that every installed GPU/runtime is compatible until checked.
- Advanced API import remembers its directory; imported/configured workflows
  can be saved once in the library. The existing board keeps a snapshot of its
  workflow. Updating the library must not alter existing nodes silently.
- Keep editable settings in Details and preserve existing graph/job/output
  persistence and original-image handling. Existing settings gain backward-
  compatible optional fields; board format remains version 1.

## Next Slice

Implemented and verified in the [guided installation follow-up](../../research/2026-11-16-comfy-installer.md).

Guided installation is separate from the above: offer setup if no usable
installation exists; show destination, exact missing downloads, disk requirements,
and progress before installing. Reuse existing model files. Do not install or
upgrade custom nodes implicitly. Pin and verify downloads. This remains required
for the overall convenience goal, but not the first delivery's acceptance claim.

## Verification

Focused tests cover legacy defaults (autostart false), native path authorization,
installation layouts, start reuse/failure, workflow snapshots and readiness.
An isolated Electron check covers named selection, settings persistence and
startup toggles. Verify one real existing-installation generation without changing
its packages/models. Never close or clear the user's actual Mura profile.

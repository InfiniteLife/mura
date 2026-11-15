# Image Generation

Mura can generate or edit images using a separate signed-in Codex session or a
local ComfyUI workflow. These are explicit actions, not automatic graph execution.
The board stays usable while a provider works.

## Use A Node

1. Save the board to a project folder first.
2. Add ordinary text, a note, or an image. Select inputs and click **Image
   generation** to create a connected node, or create the node first.
3. To add another input, select it and drag its **+** handle onto the node.
   Ordinary drawing arrows are not executable connections.
4. Select the node to edit its provider, additional prompt, workflow bindings,
   and workflow settings in the existing **Details** panel. Remove connections
   there or delete their arrows. Renaming an input does not break a connection.
5. Press **Generate**. Text inputs are combined in connection order. Image inputs
   fill ComfyUI's selected image slots in that same order.
6. The generated image appears to the right of the node as an ordinary board
   image. It retains its original bytes and can become another node's input.

Settings changes never trigger generation. One job runs at a time across the
app in this slice. Previously generated images are not replaced.

ComfyUI supplies actual sampling progress when available. Queuing/model loading
and Codex generation use an indeterminate bar, not invented percentages. Cancel
targets only Mura's own Codex process or the exact ComfyUI job ID. Older ComfyUI
servers without targeted cancellation report that the job may still be running;
Mura never falls back to interrupting all work on the server.

## Connections

Select a node, then **AI connections...** in Details. Preferences are stored
locally on this computer, not in the project.

### Codex

- Install a Codex CLI with app-server and built-in image generation support, then
  sign in with ChatGPT. The verified version for this slice was 0.167.0.
- The standard Windows npm installation is detected automatically. Use **Choose
  Codex executable...** for another location. The native file picker approves the
  executable; renderer settings cannot silently substitute another program.
- Generate starts a separate ephemeral session, not a message in the current
  Codex desktop chat. Connected text and original reference images are sent to
  that session. It uses the signed-in account's Codex usage; no separately billed
  API-key fallback is attempted.
- Unrelated MCP servers, plugins, apps, shell tools, and other agents are disabled
  for the worker. Failures or text-only replies are errors, not substitute images.
- Mura copies returned image artifacts; it does not change the originals in
  Codex's generated-image folder.

### ComfyUI

Enter a local loopback address, usually `http://127.0.0.1:8188`. This slice does
not accept remote servers, credentials in URLs, or paid partner nodes.

Choose an **API-format** workflow JSON exported by ComfyUI, not the visual canvas
export. Mura checks the installed server's node catalog. Select which text field
receives the combined prompt and which image slots receive connected images.
Editable scalar values and choices, including seeds, steps, models, and working
resolution, appear under **Workflow settings** in Details. The graph itself is
edited in ComfyUI for now. Workflow custom nodes execute on that server: use only
workflows and node packs you trust.

Two examples are included:

- `examples/generation/z-image-turbo-api.json`: text to image, 768 x 768.
- `examples/generation/z-image-turbo-img2img-api.json`: one original image and
  text to an image variation. Its working copy is resized to 768 x 768; the
  original board image is unchanged. This is image-to-image sampling, not a
  promise of instruction-following edits equivalent to Codex.

Both need the models below. Merely importing a workflow does not install models
or custom nodes.

## Prepared Local Installation

For this workstation, a separate optional installation was prepared at
`D:\dev\mura\.cache\comfyui`, listening only on `127.0.0.1:8190`. The existing
3DGenStudio installation was not modified. Use **Start prepared local ComfyUI**
in AI connections, then **Apply**. This button starts the fixed local installation
hidden, or reports an already available server. It does not install software.
Custom nodes are disabled and offline mode is used. The server stays running
after Mura closes so models can be reused. Startup failures name the log file
at `.cache/comfyui/mura-server.log`; an existing server is never killed.

This local setup is ignored by Git and is not bundled with Mura. To reproduce it
on another Windows checkout, create an isolated installation deliberately:

```powershell
git clone https://github.com/Comfy-Org/ComfyUI.git .cache/comfyui
git -C .cache/comfyui checkout 157db2ea2f835917c16191147c11e5896eca01a9
uv venv .cache/comfyui/.venv --python 3.12
uv pip install --python .cache/comfyui/.venv/Scripts/python.exe torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu130
uv pip install --python .cache/comfyui/.venv/Scripts/python.exe -r .cache/comfyui/requirements.txt
```

The CUDA wheel selection is specific to the verified NVIDIA setup; other hardware
needs a compatible PyTorch installation. The checked installation used Python
3.12.11, ComfyUI 0.45.0, torch 2.14.1+cu130, and an RTX 3080 Ti Laptop GPU with
16 GiB VRAM. This is compatibility evidence, not a minimum hardware specification.

Download the following files from the official
[Comfy-Org Z-Image-Turbo repository](https://huggingface.co/Comfy-Org/Z-Image-Turbo)
into `.cache/comfyui/models/`. About 11.34 GiB of model downloads are required.
Verify hashes before use; do not commit these model files.

| Model Path | SHA256 |
| --- | --- |
| `diffusion_models/z_image_turbo_int8_convrot.safetensors` | `be517ebd47c912a5626a588e1aeea43e6be4a43c0cdcd2b48a2a780d9f358635` |
| `text_encoders/qwen_3_4b_fp8_mixed.safetensors` | `72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15` |
| `vae/ae.safetensors` | `afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38` |

## Saving And Recovery

Node settings, workflow JSON, typed arrow connections, and generated-image
provenance use `customData` in the existing version-1 board format. No migration
is needed. Completed images use the existing separate, content-addressed assets.

Jobs capture their inputs and originating project/board when Generate is pressed.
Changing tabs or projects cannot redirect an output. Finished results wait in
the local profile's `generation-jobs/` directory until the originating board
imports and successfully autosaves them. The bottom bar can open that board or
explicitly add waiting results, including after the original node is deleted.
Stable run/output IDs prevent duplicate insertion after a failed save or restart.

Closing Mura cancels its active run. A crash marks unfinished jobs interrupted on
the next start; it never resubmits them automatically. Inspect ComfyUI after an
interrupted run because its remote process may have continued. Completed files
and input copies are retained locally even after import; automatic history
cleanup is not implemented. Do not clear the profile to troubleshoot a pending
result. Pending jobs do not travel with a copied/moved project; imported images do.

Current bounds: at most 16 references / 256 MiB total reference bytes, 128 MiB per
image, and eight outputs / 512 MiB total output bytes. These are connector safety
bounds, not board image-count or app RAM limits. Full graph editing, automatic
multi-step execution, remote ComfyUI, dependency tabs, and general MCP setup remain
future work.

## Verification

`npm run check:generation` opens isolated Electron profiles and a local HTTP
fixture. It exercises real pointer connections, settings, workflow values,
cross-tab delivery, exact file hashes, painted output, and restart deduplication.
It does not consume provider usage or download models.

Opt-in live runs consume actual provider resources:

```powershell
node scripts/verify-generation.cjs --live-codex --reference D:/path/to/reference.png
node scripts/verify-generation.cjs --live-comfy --reference D:/path/to/reference.png
```

Live ComfyUI verification expects the prepared server on port 8190 and uses the
included image-to-image workflow. See the [verification report](research/2026-11-15-generation-connectors.md)
for actual evidence and limitations. No high-refresh/FPS guarantee was measured.

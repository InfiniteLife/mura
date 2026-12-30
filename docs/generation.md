# Image Generation

Mura can generate or edit images using a separate signed-in Codex session, a
local ComfyUI workflow, or Tripo's developer API. All three use the same
**Image generation** node and **Provider** dropdown. These are explicit actions, not automatic graph execution.
The board stays usable while a provider works.

## Turn The Tool On Or Off

Open **Settings > Tools** and turn on **Image generation** once for this
computer. Its board actions, image context menu, and **AI connections** become
available immediately, using your existing provider settings. **Show all Mura
tools** includes image generation and future built-in tools. Turning that
switch off restores your individual choices. These switches do not install
models, sign in, start a server, or submit a job.

New profiles start with generation off; existing Mura profiles retain it on
upgrade. When off, Mura does not check ComfyUI or use its startup preference.
Generated images are still ordinary board images. Nodes and their saved
connections stay in the project without running: select an inactive generator
and choose **Enable image generation** in Details to use it. Saving or sharing
a board does not change anyone's tool preferences. Close an open ComfyUI tab
and finish or cancel active generation or installation before turning the tool
off. No server is stopped and no provider settings or pending outputs are erased.

## Use A Node

1. Save the board to a project folder first.
2. Add ordinary text, a note, or an image. Select inputs and click **Image
   generation** to create a connected node, or create the node first.
3. To add another input, select it and drag its **+** handle onto the node.
   Drop an image's **+** on open canvas to choose a connected node instead.
   The menu lists enabled image providers and compatible Tripo steps. Choosing
   one places its input at the drop and opens Details without running anything.
   **Escape** or clicking outside dismisses the menu; **Undo** removes the new
   node and its connections together. This also works from a result strip's
   **+** with all its images. A blank drop from text or a note still cancels
   the wire. Ordinary drawing arrows are not executable connections.
4. Select the node to edit its provider, additional prompt, workflow bindings,
   and workflow settings in the existing **Details** panel. Remove connections
   there, **Alt+left-click** a wire, or right-click it and choose **Disconnect**. Renaming an input does
   not break a connection.
5. Press **Generate**. Text inputs are combined in connection order. Image inputs
   fill ComfyUI's selected image slots in that same order.
6. Results appear in a compact image strip below the node. Each image retains
   its original bytes. Drag the strip's **+** handle to connect all its images
   to another node, or double-click into the group to select an individual image.
   **Expand to board** ungroups the images without changing their positions or
   quality; this is undoable. ComfyUI still requires matching image-input slots.

Settings changes never trigger generation. Codex/ComfyUI share one active-job
limit; Tripo retains its own single-action limit. Previously generated images are not replaced.
New nodes use the selected compact pill design; existing node sizes and positions
are preserved. The image strip is a normal Excalidraw group, not a new file format.

Generation wires follow their connected items and cannot be moved, resized or
box-selected independently. Incoming links have separate, ordered attachment
points across the node's top edge; hover a point to grab that specific link.
Hover a wire to highlight its connection and items. Drag
either highlighted endpoint to a compatible item to reconnect it; drop on empty
space to remove the connection. **Escape** cancels the drag, leaving an existing
connection intact. Disconnect/reconnect actions support Undo. Existing saved
connections get this behavior too; ordinary annotation arrows remain editable.

### Reuse And Edit

- Select inputs and their generator, then use **Ctrl+C / Ctrl+V**, **Ctrl+D**,
  **Alt+drag**, or the context-menu copy/duplicate actions. Internal connections
  travel with the selection and bind to the copied items, not the originals.
  Connections to unselected items are not added to the copied setup.
- **Connected inputs** in Details labels each Prompt and Image slot and shows
  the destination workflow input. Use **Up / Down** to reorder images or prompt
  fragments without disconnecting. The additional prompt comes first.
- Right-click an image and choose **Edit with AI**, or use its Details button.
  Mura creates a connected generator and focuses the instruction field. It reuses
  the last image-capable settings chosen on an image-connected node or used for
  a run on this computer. With no previous editing settings, it starts with
  Codex. Previous instructions are cleared; nothing runs until **Generate**.
- Select a generated image and click its small **Generator** button, or **Go to
  producing generator** in Details/context menu. **Alt+Left** returns to the
  previous view. A result copied to another board can still visit its original
  producer while that job is available in this project's local history.
  Copies keep the true run's provenance, not a claim that a copied node ran it.
  Missing producers are reported without discarding the current board.

Input order remains the existing arrow order in board JSON. No migration or
second graph store is introduced. Last editing settings are a local preference,
not a change to other existing nodes. **Drawing actions...** retains access to
the editor's other context-menu operations.

### Tripo Provider

Enable **Tripo** in Settings > Tools and configure its developer API key in
**AI connections > Tripo**. You don't need to enable Codex or ComfyUI.
The shared Image generation button is also available when only Tripo is enabled;
this does not enable Codex/ComfyUI or start a local server. Choose **Tripo** in
Provider, then **Text to image** or **Edit or fuse images**, a model, 1-4 outputs,
and model-specific image settings. Selecting Tripo on a node with image inputs
initially chooses editing mode. When adding references to a text-only Tripo node,
switch Image mode to editing; references are never silently ignored.

Provider changes keep the same node, prompt, wires, ComfyUI workflow and Tripo
settings. Switching is disabled while that node has a tracked running task.
Generate retains the native upload/billing confirmation and existing Tripo
recovery history. **Stop watching** is not cloud cancellation. Results keep their
original pixels and Tripo task provenance, form normal grouped image strips, and
can feed another image node or a separate Tripo mesh step. Explicit stack edits
append versions without replacing the cover.

Older Tripo image steps remain readable and runnable. **Use shared Image
Generation node** converts one selected step, preserving its identity, geometry,
settings, inputs and output history; the conversion is undoable. Nothing is
converted just by opening a board. New generator settings use the existing
element metadata and board JSON envelope, with no bulk migration. Turnarounds,
mesh generation, rigging and other specialized operations stay under **Tripo step**.

ComfyUI supplies actual sampling progress when available. Queuing/model loading
and Codex generation use an indeterminate bar, not invented percentages. Cancel
targets only Mura's own Codex process or the exact ComfyUI job ID. Older ComfyUI
servers without targeted cancellation report that the job may still be running;
Mura never falls back to interrupting all work on the server.

### Quiet Progress And Navigation

The bottom bar shows the active job, or the latest available result until viewed. Its
circle fills with real reported progress; unknown-duration stages show activity
instead. Finished images remain available without sounds, completion pop-ups,
or moving your current view. When an output lands on the board you're editing,
your selection and keyboard focus stay where they are. A failed run ends its
activity indicator and does not leave a permanent "Needs attention" label on the canvas. New failures use
the temporary notification described below; full diagnostics remain in the
node's Details and the session Log. Old failures do not re-notify on board
switches or app restart, and the node remains ready for a deliberate retry.

Click the indicator or press **Alt+J** to visit the job's images (or its node
while running). Mura saves first and opens the originating board, even if its
tab was closed. A successful visit to finished images clears their ready indicator;
visiting a running node or a failed navigation does not mark the result as viewed.
Viewed job IDs are remembered in local UI preferences, including across restart,
without changing board files or generation history. Dismissal does not replay
older completion history; new jobs still notify.
Looking at results also clears the indicator after about one second of a settled,
focused view. All remaining images in a batch must be substantially visible at an
inspectable size, not distant thumbnails or edge slivers. Panning/zooming restarts
that interval; background/minimized windows, open dialogs, and results covered
by board objects or clipped away by frames do not count.
Passive viewing never moves the camera or creates a Back bookmark. The check uses
cached bounds while an unread result is on the current board, not image reloads.
**Alt+J** can revisit the latest available result after its indicator clears.
**Alt+Left**, or **Back** beside the indicator, restores the exact
previous board position and zoom. Shortcuts leave text fields and open dialogs
alone. The return point lasts for this session and resets on a project change;
this is not general navigation history. The ready count tracks images still on
the board; deleting the last result removes the ready indicator, even if its
generator remains. Undo restores the indicator only for unviewed results. Previously
imported history on other boards is not advertised on restart until those boards
have been visited; new pending outputs remain available across boards. No image
files are reloaded just to update the indicator. These controls do not create a batch queue;
the existing eight-output limit still applies.

Action errors and warnings appear as small bottom-corner notifications, not a
full-width banner. They disappear after eight seconds (paused while hovered or
focused), or immediately with the close button. Click a notification for its
full diagnostic text, or open **Log** in the bottom bar. The last 20 messages
remain available for this app session. Dismissing a message does not mark a failed
save successful or discard unsaved work; normal save/close protection still applies.

## Connections

Open **AI connections** in the top bar, or **AI connections...** in a node's
Details or Settings > Tools. They open the same dialog. Details selects the
node's provider; the top bar returns to the last enabled provider you viewed.
Switching tabs does not change the node or enable a tool. Preferences are
stored locally on this computer, not in the project.

### Codex

- Install a Codex CLI with app-server and built-in image generation support, then
  sign in with ChatGPT. The verified version was 0.167.0.
- On Windows, automatic location checks the standard npm installation, the
  currently registered Codex desktop app, then the per-user standalone CLI. On a
  Mac, it checks the places used by Homebrew and npm, the per-user standalone
  CLI, then the Codex app in Applications. This setting is shared by all boards.
  An explicitly chosen executable takes precedence: if it moves, open **AI
  connections > Codex** and choose its new location or **Use automatic
  location**. Mura never runs a project-local executable or shell shim as part
  of automatic discovery.
- Generate starts a separate ephemeral session, not a message in the current
  Codex desktop chat. Connected text and original reference images are sent to
  that session. It uses the signed-in account's Codex usage; no separately billed
  API-key fallback is attempted.
- Unrelated MCP servers, plugins, apps, shell tools, and other agents are disabled
  for the worker. Failures or text-only replies are errors, not substitute images.
- Mura copies returned image artifacts; it does not change the originals in
  Codex's generated-image folder.

### ComfyUI

1. Select your installation. Known 3D Gen Studio and Mura installations are
   detected; **Choose another installation...** supports a ComfyUI folder with
   a local/sibling virtual environment or a Windows portable installation.
2. Press **Start ComfyUI**, or let the first **Generate** start the selected
   installation. **Start automatically when Mura opens** is optional and **off
   by default**, including for existing users. Changing this checkbox saves it
   immediately. Startup runs in the background; you can close the dialog.
   A cold first start can take several minutes; Mura allows up to five minutes
   before reporting a startup failure. Cancelling a generation stops its wait
   immediately without interrupting another job's shared server startup.
3. Pick a named **Workflow** in the node's Details and Generate. Built-in inputs
   are already connected to the appropriate text/image fields:
   - **Create image - fast**: Z-Image Turbo text to image, 768 x 768, 8 steps.
   - **Create image - Qwen**: Qwen Image 2.1 text to image, direct prompts.
   - **Edit image**: Qwen Image 2.1, one image plus instructions; preserves aspect.
   - **Image variation - fast**: Z-Image Turbo image-to-image at 768 x 768. This
     reinterprets an image, rather than promising instruction-following editing.

The library reports missing nodes/models without downloading anything. Ready
means required nodes and filenames exist, not a GPU-memory guarantee. Qwen
presets use the installed INT8 model and Qwen3-VL encoder without an additional
prompt-enhancer model. Seeds, steps, resolution and other supported scalar
settings remain under **Workflow settings**. Original board images are unchanged.

In the ComfyUI tab, click **Use on board** to add the active workflow to the
board named in the toolbar. It captures unsaved edits and returns to the board
with the new generation node selected. It does not queue a job, change the
editor, or add a library entry. The node keeps its own copy of the graph and
its input values; referenced models and input files stay on the ComfyUI server.
To override those values with board text or images, map the inputs under
**Advanced workflow** in Details. Choose **Save to library** to reuse it elsewhere.
For workflows already on disk, **Import custom workflow...** still accepts API-format JSON.

**Open ComfyUI** opens the configured server's full workflow editor in a Mura tab.
Click a board tab to return; switching back to ComfyUI keeps the workflow open.
Closing the tab closes only the editor, not the server or its jobs. Save any
workflow edits you want to keep before closing it. If Mura is already starting
ComfyUI, the button waits until the server is ready. If it is stopped, use **AI
connections > Start ComfyUI**. If the computer won't allow the selected port,
change it under **Connection address** and start again. This changes where
Mura connects, not the selected installation or its models.

**Unload models** in the bottom bar asks the configured ComfyUI server to release
cached models and execution memory. ComfyUI stays running; the next generation
reloads what it needs. A stopped server simply reports "Nothing to unload" without
an error; requesting an unload from an idle server with no models is harmless.
Mura refuses the request when the server reports running
or queued work, including jobs from another application. Success means ComfyUI
accepted the request, not a measured amount of VRAM reclaimed. It does not touch
other applications' GPU allocations or a Codex session.

Mura uses existing model directories in place, with separate profile-local input,
output, temporary files and logs under `comfy/<installation-id>/server.log`. It
does not upgrade another application's environment. Installed custom nodes may
run their own initialization code: select only installations you trust. Compatible
running servers are reused, and unrelated servers are never stopped. A server
started by Mura stays running after Mura closes so models can be reused.

For an already-running server whose installation cannot be matched, select
**Running server (manual address)** explicitly. Addresses must be local loopback,
usually `http://127.0.0.1:8188`; remote servers, credentials and paid partner nodes
are not enabled. Older versions without model-folder selection must be started
externally. Comfy Desktop's adopted-folder metadata is not auto-detected yet.

## Prepared Local Installation

For this workstation, a separate optional installation was prepared at
`D:\dev\mura\.cache\comfyui`, listening only on `127.0.0.1:8190`. The existing
3DGenStudio installation was not modified. Select **Mura local ComfyUI** in
AI connections and press **Start ComfyUI**. It does not install software.
Alternatively, use guided installation below. No large downloads happen on launch.

## Guided Installation

In **AI connections**, click **Install ComfyUI...**, then choose its location.
Review the exact package/model list, reused files, total download size, available
space, and source/license links. **Download and install** is the confirmation;
there is no extra approval checkbox. Reuse an existing installation instead when
one is already configured. The initial starter pair is Z-Image Turbo image
creation and image variation; Qwen presets still require their separate models.

Guided installation is not offered on a Mac. The package targets Windows x64
with an NVIDIA RTX GPU and a CUDA 13-compatible driver (580 series or newer).
Other environments can still use a separately configured ComfyUI server; on a
Mac this hasn't been tested yet, and neither have the other providers. Model
memory/performance depends on hardware and working resolution; the installer
does not claim a universal VRAM minimum. Windows' system `tar.exe` must support
the official 7z package.

Setup uses the pinned official ComfyUI 0.45.0 portable package (2.07 GB), verifies
SHA256 checksums, and reuses matching starter models from detected/previously
chosen installations. Missing models need about 12.17 GB of downloads. Existing
model files are referenced in place, never moved or rewritten. Installer-owned
downloaded models and their cache share storage through hard links on the chosen
drive. A new `MuraComfyUI` directory is required; existing folders are not replaced.
Setup checks that the chosen location supports writable hard links before any
download. Use a writable NTFS drive if this check fails. The complete portable
tree is published together under `MuraComfyUI/ComfyUI_windows_portable`.

Progress appears in the dialog and top bar. You can close the dialog and keep
working. **Cancel installation**, or closing Mura, cancels unfinished work and
retains completed downloads in `.mura-comfy-downloads` for another attempt.
Partials from a handled cancellation/failure and this run's extraction folder
are removed. A hard process/system crash can leave temporary files; these are
not treated as a completed installation or deleted silently on restart. A failure
during final registration may leave the completed folder available to choose
manually, rather than deleting installed files. Handled setup failures and
cancellations retain their latest diagnostic record in the local Mura profile's
`comfy-setup-last.json`; the message shows its full path.

After completion, **Use this installation** selects it with automatic startup
**off**. Start ComfyUI or Generate when ready. The installer never adds custom
nodes, upgrades another application's packages, or starts ComfyUI automatically.
It suggests port 8190 to avoid the usual external ComfyUI port 8188; an occupied
port still needs an explicit connection-address change.

The verified package, reuse, cancellation and runtime evidence is recorded in
[the installer report](research/2026-11-16-comfy-installer.md).

### Manual Reproduction Of The Earlier Prepared Installation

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

`npm run check:tools` exercises local tool preferences, a disabled native
request, and sharing a generated board between two hidden Electron profiles.
It uses a local HTTP fixture and a synthetic image, not a live model.

`npm run check:generation` uses hidden windows, isolated Electron profiles and a local HTTP
fixture. It exercises real pointer connections, settings, workflow values,
cross-tab delivery, exact file hashes, painted output, and restart deduplication.
It does not consume provider usage or download models.

`--generation-focus` completes a fixture job while a different image is being
renamed and checks the object selection, focused field, draft and text selection.

`node scripts/verify-generation.cjs --quiet-generation` additionally checks four
outputs, strip connections/ungrouping, jump/return across boards and closed tabs,
save failures, missing targets, editing guards, and exact camera restoration.
`--generation-notifications` checks click-to-dismiss, failed visits, Back and
Alt+J, fresh-job notifications, and viewed-state persistence across restart.
`--generation-visibility` checks sustained manual viewing, partial/covered/clipped
batches, brief passes, other boards, and dialogs. Focus is simulated in the hidden
window so tests cannot interrupt desktop work. `--visible-test-window` opts into
real focus/minimize checks; only use it with explicit approval for an on-screen test.
`--unload-comfy` checks the memory-release button against an isolated server,
including queued external work, harmless stopped-server handling, notification
dismissal/timeout and retained diagnostic details. These checks do not
unload models on your real server or measure GPU memory/performance.
`--generation-failure` verifies failed-run notifications expire, diagnostics
remain available, and revisiting/reopening does not restore stale warnings.
`--generation-wires` checks distinct incoming ports, pointer reconnection, blank
drops, Escape, context/Alt+left-click disconnect, undo, item movement/deletion, selection exclusion, panning, ordinary
arrows and saved-board reopening without invoking a generation provider.
It samples wire endpoints during held-pointer drags of images, notes and
generators, rather than only checking their positions after mouse-up.
`--generation-editing` checks native Alt+drag/context duplication, Ctrl+D,
clipboard internal bindings, undo, image editing defaults/focus, input ordering,
same/cross-board result navigation and restart. It uses a disposable HTTP fixture
and an in-window clipboard stub, not real generation or the user's clipboard.

Opt-in live runs consume actual provider resources:

```powershell
node scripts/verify-generation.cjs --live-codex --reference D:/path/to/reference.png
node scripts/verify-generation.cjs --live-comfy --reference D:/path/to/reference.png
node scripts/verify-generation.cjs --live-installation --reference D:/path/to/reference.png
```

Live ComfyUI verification expects the prepared server on port 8190 and uses the
included image-to-image workflow. See the [verification report](research/2026-11-15-generation-connectors.md)
for actual evidence and limitations. No high-refresh/FPS guarantee was measured.
`--live-installation` starts 3D Gen Studio's existing environment on port 8191 in
an isolated profile, selects the built-in Qwen edit workflow, and checks its
output and reopening. The harness stops only its own test-profile server after
the native window closes, to release inherited Windows debugging handles.

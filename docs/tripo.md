# Tripo on the Mura board

1. Enable **Tripo** in Settings > Tools, then open **AI connections > Tripo** from Tools, the top bar or node Details. For **Studio MCP** steps, use **Connect Studio account** (see below). For developer API steps, enter your API key and choose **Save key**, or set `TRIPO_API_KEY` before launching Mura. A saved key requires OS-protected storage. Enabling the tool makes no account or generation requests.
2. Save a board in a Mura project. For image creation or editing, choose **Image generation > Provider > Tripo** alongside Codex and ComfyUI. Connect board text/images with the shared drag handles. For turnarounds, meshes and processing, choose **Tripo step** instead: selecting an image or mesh first preselects a relevant operation. In **Details**, choose the operation and model, connect named board items, and expand **Step settings**. Nothing downstream runs automatically.
3. For example, select Tripo's **Text to image** mode, enter an additional prompt, and choose **1, 2, 3 or 4** output images. **Generate 2 images** asks for confirmation of two separate API tasks. A batch runs sequentially. You can select one candidate for **Image to mesh**, or prepare a turnaround and assign named views in **Views to mesh**. The [control matrix](tripo-controls.md) covers image fusion, per-view edits, H/P models, textures, segmentation, animation and conversion.
4. Each completed output has its own provenance. Images keep their original bytes. A supported GLB gets a mesh card and local **Inspect 3D**. Other formats can be saved from the run. **Tripo runs** at the bottom of the board also works after deleting the producing node. You can add missing results without replacing ones already on the board.

Connecting a reference image to **Image generation > Tripo** automatically selects
**Edit or fuse images**, including on existing nodes. Mura keeps a compatible
model and settings, or shows the edit model it uses instead. Disconnect all
image wires to use **Text to image**. Connecting a wire never submits a task.
Both modes require a developer API key, even when Studio is connected. Without
one the canvas shows **Options** instead of Generate. With a single connected
image, expand **Tripo Studio MCP image steps** in Details and choose turnaround,
upscale or split to add a separate Studio step. It keeps the original node and
prompt intact. Studio MCP does not accept image-edit prompts; use Codex or
an image-edit workflow in ComfyUI for a prompted edit without the Tripo API.

## Assign the selected board object

Open a **Tripo step** in Details, then click an object on the board. The step's
input selectors stay above the object's own details. Click the **left arrow**
beside the input you want to fill or replace: for example, assign a note to
**Prompt** or an image to **Front view**. An empty row adds a reference; an
occupied row replaces just that reference. The dropdown still works, too.

The arrow requires one compatible object. Selecting a grouped note counts as
one note, and choosing a prompt source leaves any typed prompt intact. Click the
step name to return to its settings or **×** to dismiss the shortcuts. Assigning
is undoable and does not upload anything or start a task.

## Use Studio credits instead of API credits

Opening **AI connections > Tripo** checks an existing Studio profile, including after restarting Mura. If verification fails, retry **Check Studio connection**; a failed check does not sign you out. If not signed in, choose **Connect Studio account** and approve the personal account in your browser. Mura uses the installed Codex executable as the MCP client, with a separate profile and OS keyring entry. No ChatGPT prompt or generation session is run, no global connector is installed, and the renderer receives neither tokens nor signed URLs. **Disconnect Studio account** removes this connection's local authorization.

On a saved board, choose **Tripo step > Operation**. Without a developer key,
new steps default to Studio MCP. Select one image for **Studio image to mesh**,
multiple images for **Studio views to mesh**, an existing Studio model for
processing, or a local GLB for import. Turnaround results retain their view
labels; review the labels when using ordinary images. Missing inputs and
incompatible settings are shown before you run the step.

The **Studio MCP** groups use Studio credits and quotas; **Developer API** uses
the API key and its separate balance. Existing steps never switch billing
accounts automatically. Previously connected accounts can use **Check Studio
connection > Authorize editing and task cancellation** to grant the additional
permissions.

| What you want | Where to go |
| --- | --- |
| Generate a new image from a prompt, edit or fuse images, or choose 1-4 candidates | **Image generation > Provider > Tripo**. Set image mode, model, count, size, rendering quality, format and other model-specific options. Uses the developer API, not Studio credits. |
| Generate a turnaround, split a reference into subjects, or upscale it | **Studio MCP: Images**. Connect an original board image or specify a Studio image ID or uploaded key. Each returned image is a separate board result. |
| Create geometry from text, an image, or named views | **Studio MCP: Modeling**. Choose HD 2.5, 3.0, 3.1, or Smart Mesh P1/P2. Controls follow the model: face budget, triangles/quads, symmetry, geometry quality, parts, negative prompt, texture detail, PBR and lighting removal. Studio accepts a version string; Mura limits it to these five models. |
| Process or deliver an asset | **Studio MCP: Processing**. Import/copy, remesh, smart low-poly, unwrap UVs, texture, generate PBR, upscale textures, segment/complete parts, rig, create motion from ordered segments, retarget, or export. The form shows the operation's own settings, including per-format export controls. |
| Find a model ID, inspect its parts, browse motions, page through tasks, save an existing original, or cancel a cloud task | Expand **Studio assets & tasks** in step Details or **AI connections > Tripo**. Lookups are explicit. Cancellation requires separate confirmation and is not a refund. **Upload image/model** uses a native picker and asks before sending the file; only the opaque input key is returned. |

For processing, connect a Studio model result from this board, or switch **Source model** to **Studio model ID** and use an ID from your account. The local run history shows output asset IDs separately from task IDs. Older Mura results without a recorded model ID can still be used by looking up the original Studio task. Multi-view sources need front plus at least one other labeled view. Higher texture tiers can require membership and cost additional credits.

Results use the same run history as the API steps. A supported GLB gets a local mesh card; use **Save original** for unsupported previews or formats. If the response to submission is lost, **Look up original Studio task** checks the original idempotency key without resubmitting. **Resume existing task / download** fetches an existing confirmed result, including a fresh download URL when needed. Use the same Studio account.

Triangle models can be compressed GLBs; quad models (the P2 default) can be
FBX files. Standalone motion and retargeted clips are files, not mesh cards.
**Save original** on a retarget result saves the animation, not the source mesh.
To retrieve an older clip, use **Studio assets & tasks > Get model task** with
its retarget task ID, then **Save animation clip**. **Get model asset** lists
attached animations and their task IDs. Exporting the model does not bake them in.

Tripo says MCP models do not appear in the Studio web library, and free trial attempts and creative retries do not apply through MCP. Mura does not infer an editor URL, remaining balance, or final cost. See [Studio MCP setup](https://studio.tripo3d.ai/mcp) and [Tripo's Studio MCP account and asset notes](https://www.tripo3d.ai/blog/tripo-studio-mcp).

## Retry or recover an API step?

| What you want | Action | What happens |
| --- | --- | --- |
| Another candidate with different geometry or settings | New API generation | Review the setup and confirm another billable API task. Existing results stay put. |
| The API accepted a task, but Mura stopped polling or the download expired | Resume existing task / download | Uses the recorded task ID. No new paid submission and no automatic remaining batch candidates. |
| Mura lost the response to a submission | Check Tripo before starting another run | An unconfirmed POST is never replayed. Earlier successful results are kept. |
| Stop waiting on this computer | Stop watching | Stops polling and prevents the next candidate from starting; **does not cancel a cloud task or refund credits**. |
| Use an included creative retry, or regenerate a selected region | Mesh Details > Open in Tripo Studio | Uses the exact supported editor link the artist attached. The original plus three retries is a Studio benefit on eligible plans, not an API balance Mura can read. |

If no Studio address came with the model, open the model in your Studio account and attach its **Generate workspace** URL in Details. An API task ID, a public share page, and a signed file download are not editor links. Mura cannot establish that an API-only model appears in your Studio account. Attaching a link does not open it, upload a mesh or make it public. After editing in Studio, export a GLB and use **Import edited version** to keep it alongside the original.

## Persistence and verification

Steps, named connections, and result provenance are additive board element metadata. Images and copied meshes use Mura's existing project formats; no migration is required. API task IDs, candidate statuses, input hashes, settings, and original outputs are retained in a **computer-local run history** scoped to the project location and board. Moving a project does not transfer this history or any credentials. Portable copied images and meshes remain usable as files; operations that specifically require prior Tripo task IDs need the original history and API account.

Older image steps still work. Their **Use shared Image Generation node** action
converts only that selected step, preserving its ID, inputs and history and
supporting Undo. New Tripo image nodes keep their settings while switching
between Codex, ComfyUI and Tripo. See [image generation](generation.md).

Mura asks for confirmation before sending any board references and before a potentially billable task. It never submits when opening a board, editing settings, importing results or opening Studio. On 2026-11-28 authenticated discovery returned 39 Studio MCP tools: 20 creation/processing operations, 17 lookup/list/cancellation tools, and two upload grants. No personal assets were queried. Requests, transfers, recovery, and board delivery were verified with fixtures, not paid live runs. The reviewed input contracts are pinned in `src/shared/tripoStudioContracts.ts`; new tools must be reviewed before exposing them.

On 2026-12-02, authenticated discovery still returned 39 tools. One authorized
live Studio MCP turnaround in hidden Electron uploaded a synthetic lantern and
returned four 1024 x 1024 JPEGs. A fresh launch found the same Studio sign-in
and all four saved views, without an API key.

A second, separately authorized Studio task used the generated front view:
HD 3.1, textures off, triangle limit 20,000. Mura opened the resulting
meshopt-compressed GLB (18,914 triangles), reopened it after restart, and saved
a byte-identical original from the Studio library. Lookup by the original keys
recovered both task IDs. All 12 processing operations that take a model ID
were prepared locally from the saved card without uploading the mesh. This
checks the bindings, not whether the lantern meets every operation's prerequisites.
Motion preset pagination and model grant validation were also checked live; no
model upload or other creation, processing, export or cancellation task was run.

Run `npm run check:tripo-contracts` to compare the 39 input schemas and the
response fields Mura uses with the signed-in service. It does not run jobs or
read account assets. `npm run check:tripo` exercises hidden desktop interactions
with simulated providers, including lost responses and compressed mesh delivery.

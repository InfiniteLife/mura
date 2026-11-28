# Tripo on the Mura board

1. Open Settings > Tools and enable **Tripo**. For the two **Studio MCP** mesh steps, use **Connect Studio account** (see below). For the separate developer API steps, enter your own API key on this computer, or set `TRIPO_API_KEY` before launching Mura. A saved key requires OS-protected storage. Enabling the tool makes no account or generation requests.
2. Save a board in a Mura project and choose **Tripo step**. Selecting an image or mesh first preselects a relevant operation. In **Details**, choose the operation and model, connect named board items, and expand **Step settings**. The lines on the board show what a step uses. Nothing downstream runs automatically.
3. For example, choose **Text to image**, enter a prompt, and choose **1, 2, 3 or 4** output images. **Generate 2 images** asks for confirmation of two separate API tasks. A batch runs sequentially. You can select one candidate for **Image to mesh**, or prepare a turnaround and assign named views in **Views to mesh**. The [control matrix](tripo-controls.md) covers image fusion, per-view edits, H/P models, textures, segmentation, animation and conversion.
4. Each completed output has its own provenance. Images keep their original bytes. A supported GLB gets a mesh card and local **Inspect 3D**. Other formats can be saved from the run. **Tripo runs** at the bottom of the board also works after deleting the producing node. You can add missing results without replacing ones already on the board.

## Use Studio credits instead of API credits

Use **Check Studio connection** to check a previous sign-in, or **Connect Studio account** and approve the personal account in your browser. Mura uses the installed Codex executable as the MCP client, with a separate profile and OS keyring entry. No ChatGPT prompt or generation session is run, no global connector is installed, and the renderer receives neither tokens nor signed URLs. **Disconnect Studio account** removes this connection's local authorization.

On a saved board choose **Tripo step > Operation > Studio MCP** and select **Studio text to mesh** or **Studio image to mesh**. Enter a prompt (up to 2,000 Unicode characters) or connect one original PNG, JPEG or WebP. Choose HD v3.1 or Smart Mesh P2 and whether to generate textures. **Generate mesh with Studio** confirms one task against Studio credits before sending the prompt or image. Existing API steps never switch accounts or billing routes.

Results use the same run history as the API steps. A supported GLB gets a local mesh card; use **Save original** for unsupported previews or formats. If the response to submission is lost, **Look up original Studio task** checks the original idempotency key without resubmitting. **Resume existing task / download** fetches an existing confirmed result, including a fresh download URL when needed. Use the same Studio account.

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

Mura asks for confirmation before sending any board references and before a potentially billable task. It never submits when opening a board, editing settings, importing results or opening Studio. Live Studio OAuth and authenticated discovery of the six MCP tool schemas were checked on 2026-11-28 without querying personal assets or generating a model. Transfers, paid submission, recovery and result handling are exercised with fixtures; those checks do not establish live charges or model quality.

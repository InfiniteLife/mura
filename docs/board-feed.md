# Append progress to an open board

For a trusted local workflow, close Mura normally and launch the built app:

```powershell
.\node_modules\.bin\electron . --board-feed="D:\Work\progress.json"
```

Without the switch there is no feed. Use a private directory. A producer with
write access can append text and PNGs to the specified active project board.
There is no server or permission to run tools. The renderer cannot select a
filesystem path. Close and relaunch normally to stop listening.

Write UTF-8 JSON to a sibling temporary file and rename it onto the feed path.
Use IDs from the target project's project.json and a fresh batch ID per step.

```json
{
  "project": "project-uuid", "board": "board-uuid", "id": "step-01",
  "items": [
    { "x": 0, "y": 0, "text": "First study", "size": 28, "color": "#0b7285" },
    { "x": 0, "y": 60, "png": "<base64 original bytes>", "width": 400, "name": "Study.png" }
  ]
}
```

Positions and widths are board units; height follows the original aspect ratio.
Optional top-level `"fit": true` reframes the board. By default the view stays
put. A batch may contain 1-100 items, up to 48 MiB of JSON and 64 Mi pixels
total (8192 pixels per edge). Validation and image decoding precede insertion.
No new project format: these are ordinary editable objects, one undo per batch,
with the same autosave and original-image storage as manual changes.

This is a single mailbox, not a queue. Keep the target board open. Wait until
all items with `customData.muraFeedBatch === id` appear in its saved JSON
before replacing the batch. Never edit the live board file. Remove the mailbox
when done. Existing batch markers suppress duplicates, not a permanent receipt:
if you delete or undo every marked item and reopen, an old mailbox can replay.

Verify with `npm test -- tests/boardFeed.test.ts`, `npm run build` and
`node scripts/verify-board-feed.cjs` (isolated project, hidden Electron window).

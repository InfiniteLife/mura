# Mesh cards

Open a saved project, click **Mesh** in the board toolbar, then **Choose mesh file**.
Pick a trusted Blender scene or self-contained glTF 2.0 binary, choose storage,
and click **Add to board**. Dropping one file opens the same import dialog. A mesh
card is a still image until you inspect it; ordinary panning doesn't draw models.

Double-click a card, or select it and use **Inspect 3D** in Details. Left-drag to
orbit, right-drag to pan, wheel to zoom and double-click a surface to focus on
that point. **Frame model** resets framing. **Clay** temporarily shows shape
instead of authored materials. **Use view as preview** saves the current angle
and shading as an undoable poster change. Done or Escape closes the viewer.

## Working in Blender

Link the actual `.blend`. Save in Blender and return to Mura: changed visible
cards refresh at their saved angles. **Refresh now** is available in Details.
Off-screen cards can refresh when brought into view. Mura keeps the last good
poster if a source disappears or conversion fails. **Locate source** starts at the
linked file, or its last folder if it moved. When that location is unavailable
on this computer, it starts in the project folder so you can reconnect the link.
Closing a live inspector lets deferred changes refresh.

Conversion uses the newest Blender from Steam, from Program Files/Blender
Foundation on Windows or from Applications on a Mac. It runs hidden, offline, with
embedded script auto-execution disabled, to export visible mesh objects from the
saved active scene. Only choose Blender files you trust: Blender may read linked
local files while opening a scene, before it reports unpacked dependencies. A
copied scene from another computer asks for trust before its first inspection.
Mura never saves over the Blender file. Make linked libraries local and pack
dependent files before importing; conversion refuses external dependencies. It
does not reproduce arbitrary Cycles shaders, animation or scripted drivers.
Self-contained GLBs with `EXT_meshopt_compression` (including Studio triangle
meshes) use Three.js's bundled WebAssembly decoder, with a 512 MiB limit on
decoded views. Mura keeps the compressed original. External files, unsupported
extensions and other required decoders are refused; viewing does not fetch code
or textures from the network.

## Storage

- New projects default to **Link to source**. The project keeps posters, not
  copies of linked originals. Local derived previews take additional disk space.
- **Copy into project** stores unchanged originals once by content. Switching
  back to Link only changes future imports. Switching to Copy estimates the
  collection and asks whether to include any explicitly linked files.
- Use the import dialog or the selected mesh's Details to override the project
  default. A source is shared by duplicates; each card keeps its own angle.
  To switch a project copy to an external link, select the matching original.
- **Copy board as project** collects its referenced sources for portability.
  Missing, changed (not yet refreshed), or nonportable sources need attention
  before collection. Do not delete source files to reclaim space on Mura's behalf.

Mesh cards use version 4 of board JSON and `mesh-sources.json` in the project.
Older Mura readers cannot open mesh boards. Existing boards without mesh cards
retain their prior format. Project copies live in `assets/<sha256>.blend|glb`.
File grants and the most recent prepared preview per source path live in the
local application profile; they are not authority granted by a project file.

## Verification

`npm run check:mesh` uses hidden Electron windows, temporary projects and
generated Blender files. It is a functional interaction check, not a large-board
benchmark or a guarantee for a particular high-poly character.

The Windows check exercised Blender 5.2.3 and Three.js on an RTX 3080 Ti Laptop
GPU. It verified that saving a generated scene changed both the linked poster
pixels and the live triangle count. Orbit, zoom, clay shading, poster undo/redo,
reopening a moved source's project copy, keeping or collecting explicitly linked
WIPs, and copying a board with both originals were also checked. This run used
small synthetic meshes, not a production character or a board of hundreds.

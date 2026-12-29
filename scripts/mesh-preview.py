"""Mura's read-only Blender preview export; run with factory startup and autoexec off."""
from pathlib import Path
import sys

import bpy


def comes_with_blender(path):
    # A scene remembers where the Blender that saved it kept its brushes. That one may be older or in another folder.
    bundled = (Path(bpy.utils.resource_path("LOCAL")) / "datafiles").resolve()
    return "/datafiles/assets/" in path.replace("\\", "/") or Path(path).resolve().is_relative_to(bundled)


source, output = sys.argv[sys.argv.index("--") + 1:]
# List data-blocks without requesting any of them. Opening the scene first
# would let Blender resolve linked .blend libraries before we could reject them.
with bpy.data.libraries.load(source) as (available, _):
    if available.libraries:
        raise RuntimeError("This scene uses linked Blender libraries. Make them local and save before previewing.")
bpy.ops.wm.open_mainfile(filepath=source, load_ui=False, use_scripts=False)
external = [p for p in bpy.utils.blend_paths(absolute=True, packed=False) if p and not comes_with_blender(p)]
if external:
    raise RuntimeError("Unpacked or linked Blender resources: " + Path(external[0]).name
                       + ". Pack resources and libraries in Blender, then save and refresh.")
bpy.ops.object.select_all(action="DESELECT")
meshes = [obj for obj in bpy.context.visible_objects if obj.type == "MESH"]
if not meshes:
    raise RuntimeError("The saved active scene has no visible mesh objects.")
for obj in meshes:
    obj.select_set(True)
result = bpy.ops.export_scene.gltf(filepath=output, export_format="GLB", use_selection=True,
                                  use_active_scene=True, export_apply=True, export_animations=False,
                                  export_cameras=False, export_lights=False)
if "FINISHED" not in result:
    raise RuntimeError("Blender could not export this mesh.")

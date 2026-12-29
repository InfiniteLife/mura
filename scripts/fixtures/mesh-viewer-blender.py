"""Build synthetic, non-user fixtures for Mura's hidden mesh verification."""
import bpy
import sys
from pathlib import Path

folder, edit = sys.argv[sys.argv.index("--") + 1:]
folder = Path(folder)
if edit == "edit":
    bpy.ops.wm.open_mainfile(filepath=str(folder / "Work.blend"), use_scripts=False)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.9, location=(1.8, 0, 1.2))
elif edit == "unpacked":
    picture = bpy.data.images.new("Wood", 8, 8)
    picture.filepath_raw, picture.file_format = str(folder / "Wood.png"), "PNG"
    picture.save()
    material = bpy.data.materials.new("wood")
    material.use_nodes = True
    material.node_tree.nodes.new("ShaderNodeTexImage").image = picture
    bpy.data.objects["Cube"].data.materials.append(material)
else:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    bpy.ops.mesh.primitive_cube_add()
    ob = bpy.context.object
    ob.scale = (1, .5, 1.4)
    material = bpy.data.materials.new("coral")
    material.diffuse_color = (.9, .13, .045, 1)
    ob.data.materials.append(material)
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=.7, depth=1.8, location=(1.1, 0, .45))
    bpy.ops.export_scene.gltf(filepath=str(folder / "Reference.glb"), export_format="GLB")
saved = folder / ("Unpacked.blend" if edit == "unpacked" else "Work.blend")
bpy.ops.wm.save_as_mainfile(filepath=str(saved), compress=False)
if edit != "edit":
    # Every scene remembers where the Blender that saved it keeps its brushes. Pretend that it was an older version.
    data = saved.read_bytes()
    own = data.index(b"datafiles")
    saved.write_bytes(data[:own - 4] + b"0.0" + data[own - 1:])

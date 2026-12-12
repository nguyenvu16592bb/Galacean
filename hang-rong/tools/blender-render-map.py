"""Import GLB/FBX map vào Blender thật + render mặt tiền để kiểm chứng.
Chạy: blender -b --python tools/blender-render-map.py -- glb|fbx <out.png>
"""
import bpy, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
fmt, out = argv[0], argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path = os.path.join(root, "assets", "models", f"ong-chu-cho-lon-map.{fmt}")

bpy.ops.wm.read_factory_settings(use_empty=True)
if fmt == "glb":
    bpy.ops.import_scene.gltf(filepath=path)
else:
    bpy.ops.import_scene.fbx(filepath=path)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
tris = sum(len(o.data.polygons) for o in meshes)
verts = sum(len(o.data.vertices) for o in meshes)
mins = Vector((1e9, 1e9, 1e9)); maxs = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        mins = Vector(map(min, mins, w)); maxs = Vector(map(max, maxs, w))
print(f"IMPORT_OK fmt={fmt} objects={len(meshes)} polys={tris} verts={verts}")
print(f"BBOX min={tuple(round(v,2) for v in mins)} max={tuple(round(v,2) for v in maxs)}")

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 8
scene.cycles.device = "CPU"
scene.render.resolution_x = 1600
scene.render.resolution_y = 900
scene.render.filepath = out
world = bpy.data.worlds.new("Sky"); scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.35, 0.65, 0.95, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.85

sun_data = bpy.data.lights.new("Sun", "SUN"); sun_data.energy = 3.2
sun = bpy.data.objects.new("Sun", sun_data); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(52), 0, math.radians(-28))

cam_data = bpy.data.cameras.new("Cam"); cam_data.lens = 32
cam = bpy.data.objects.new("Cam", cam_data); scene.collection.objects.link(cam)
scene.camera = cam
# Mặt tiền model hướng -Y trong Blender (glTF/FBX +Z -> -Y), camera phía trước
cam.location = (0, -56, 9.5)
direction = Vector((0, 0, 2.6)) - cam.location
cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
bpy.ops.render.render(write_still=True)
print(f"RENDER_OK {out}")

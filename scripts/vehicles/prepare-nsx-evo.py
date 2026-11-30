"""Separate the authored wheel assemblies from the baked NSX and Evo bodies."""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wheel_geometry import material, wheel

MODELS = HERE.parents[1] / "src/assets/vehicles2"
# Measured on orthographic renders of the original in its game frame.
PROFILES = {
    "nsx": (4.4, (-1.267, 1.204), .733, .346, .159, (.09, .11, .13)),
    "evo": (4.5, (-1.288, 1.287), .719, .345, .129, (.46, .32, .104)),
}


def prepare(name):
    length, axles, track, radius, width, stock_rim = PROFILES[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(MODELS / f"{name}.glb"))
    chassis = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    world = chassis.matrix_world.copy()
    chassis.parent = None
    chassis.matrix_world = Matrix.Identity(4)
    data = chassis.data
    source = [world @ v.co for v in data.vertices]
    data.calc_normals_split()
    normal_transform = Matrix.Rotation(math.pi / 2, 3, "Z") @ world.to_3x3().inverted().transposed()
    original_normals = [(normal_transform @ loop.normal).normalized() for loop in data.loops]
    scale = length / (max(v.x for v in source) - min(v.x for v in source))
    ground = min(v.z for v in source)
    for vertex, point in zip(data.vertices, source):
        # Blender Y is opposite game Z. Source yaw is +90° in the Y-up game.
        vertex.co = (-point.y * scale, point.x * scale, (point.z - ground) * scale)

    def corner_key(loop):
        uv = data.uv_layers.active.data[loop.index].uv
        return (*data.vertices[loop.vertex_index].co, *uv)

    source_normals = {corner_key(loop): normal for loop, normal in zip(data.loops, original_normals)}
    chassis.name = "chassis"
    atlas = chassis.data.materials[0]
    atlas.name = f"{name}_atlas"
    image = next(node.image for node in atlas.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image.name.startswith("Color_"))
    w, h = image.size
    pixels = list(image.pixels)

    bm = bmesh.new()
    bm.from_mesh(chassis.data)
    uv = bm.loops.layers.uv.active

    def exterior_paint(face):
        u = sum(loop[uv].uv.x for loop in face.loops) / len(face.loops)
        v = sum(loop[uv].uv.y for loop in face.loops) / len(face.loops)
        off = (min(h - 1, max(0, int(v * h))) * w + min(w - 1, max(0, int(u * w)))) * 4
        r, g, b = pixels[off:off + 3]
        if name == "nsx":
            return min(r, g, b) > .27 and max(r, g, b) - min(r, g, b) < .24
        return r > .23 and g > r * .50 and b < g * .65

    def original_wheel(face):
        mid = face.calc_center_median()
        if abs(mid.x) < track - width - .060:
            return False
        for axle in axles:
            extent = max((v.co.z - radius) ** 2 + (v.co.y + axle) ** 2 for v in face.verts)
            if extent < (radius * .82) ** 2:
                return True
            if extent < (radius + .020) ** 2 and not exterior_paint(face):
                return True
        return False

    deleted = [face for face in bm.faces if original_wheel(face)]
    assert 500 < len(deleted) < 5100, f"{name}: removed {len(deleted)} wheel polygons"
    bmesh.ops.delete(bm, geom=deleted, context="FACES")
    bm.to_mesh(data)
    bm.free()
    data.use_auto_smooth = True
    data.normals_split_custom_set([source_normals[corner_key(loop)] for loop in data.loops])

    tire = material("tire_rubber", (.021, .023, .030), .04, .83)
    factory = material("rim_alloy", stock_rim, .61, .32)
    alternate = material("rim_bronze", (.55, .28, .088), .67, .28)
    brake = material("brake_steel", (.107, .119, .143), .67, .46)
    for end, axle in zip(("F", "R"), axles):
        for corner, side in (("L", -1), ("R", 1)):
            wheel(end + corner, axle, side, tire, factory, alternate, brake,
                  track=track, radius=radius, half_width=width)
    bpy.ops.export_scene.gltf(filepath=str(MODELS / f"{name}-rig.glb"), export_format="GLB",
                              export_apply=True, export_yup=True, export_animations=False)
    print(f"{name}: removed {len(deleted)} baked wheel polygons")


if __name__ == "__main__":
    requested = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else tuple(PROFILES)
    for model in requested:
        prepare(model)

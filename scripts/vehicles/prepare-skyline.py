"""Rebuild the four wheel wells/assemblies of the existing Skyline GLB in Blender 4.x."""
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import material, wheel

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "src/assets/vehicles2"
SOURCE = ASSETS / "r34.glb"
OUTPUT = ASSETS / "r34-rig.glb"
# Centres measured from the source model in the game's final metre frame.
AXLES = {"F": -1.280, "R": 1.316}
AXLE_HEIGHT = 0.352
TIRE_RADIUS = 0.352


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    chassis = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    world = chassis.matrix_world.copy()
    chassis.parent = None
    chassis.matrix_world = Matrix.Identity(4)
    source_positions = [world @ v.co for v in chassis.data.vertices]
    scale = 4.6 / (max(v.y for v in source_positions) - min(v.y for v in source_positions))
    ground = min(v.z for v in source_positions)
    for vertex, point in zip(chassis.data.vertices, source_positions):
        vertex.co = (-point.x * scale, -point.y * scale, (point.z - ground) * scale)
    chassis.name = "chassis"
    atlas = chassis.data.materials[0]
    atlas.name = "r34_atlas"
    image = next(node.image for node in atlas.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image.name.startswith("Color_"))
    pixels = list(image.pixels)
    width, height = image.size

    def blue_face(face, uv):
        u = sum(loop[uv].uv.x for loop in face.loops) / len(face.loops)
        v = sum(loop[uv].uv.y for loop in face.loops) / len(face.loops)
        off = (min(height - 1, max(0, int(v * height))) * width +
               min(width - 1, max(0, int(u * width)))) * 4
        r, g, b = pixels[off:off + 3]
        return b > max(r, g) * 1.48 and b - max(r, g) > .07

    bm = bmesh.new()
    bm.from_mesh(chassis.data)
    uv = bm.loops.layers.uv.active
    cutoff = (TIRE_RADIUS + .026) ** 2

    def wheel_face(face):
        mid = face.calc_center_median()
        if abs(mid.x) < .554 or blue_face(face, uv):
            return False
        return any(all((v.co.z - AXLE_HEIGHT) ** 2 + (v.co.y + z) ** 2 <= cutoff
                       for v in face.verts) for z in AXLES.values())

    removed_wheels = [face for face in bm.faces if wheel_face(face)]
    rejected = [face for face in bm.faces if face.calc_area() < 1e-10 and face not in removed_wheels]
    removed_count = len(removed_wheels)
    # Delete polygons only. Other authored atlas coordinates stay attached to their loops.
    bmesh.ops.delete(bm, geom=[*removed_wheels, *rejected], context="FACES")
    bm.to_mesh(chassis.data)
    bm.free()
    assert 500 < removed_count < 5200, f"Unexpected wheel removal: {removed_count}"
    tire = material("tire_rubber", (.021, .023, .030), .04, .83)
    aluminum = material("rim_alloy", (.32, .36, .44), .63, .28)
    bronze = material("rim_bronze", (.55, .28, .088), .67, .28)
    brake = material("brake_steel", (.107, .119, .143), .67, .46)
    for axle, z in AXLES.items():
        wheel(axle + "L", z, -1, tire, aluminum, bronze, brake)
        wheel(axle + "R", z, 1, tire, aluminum, bronze, brake)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    print(f"Removed {removed_count} baked wheel polygons and {len(rejected)} degenerate faces")


prepare()

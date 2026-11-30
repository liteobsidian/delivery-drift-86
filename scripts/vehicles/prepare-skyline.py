"""Rebuild the four wheel wells/assemblies of the existing Skyline GLB in Blender 4.x."""
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "src/assets/vehicles2"
SOURCE = ASSETS / "r34.glb"
OUTPUT = ASSETS / "r34-rig.glb"
# Centres measured from the source model in the game's final metre frame.
AXLES = {"F": -1.280, "R": 1.316}
TRACK = 0.777
AXLE_HEIGHT = 0.352
TIRE_RADIUS = 0.352
HALF_WIDTH = 0.147


def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    surface = mat.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*color, 1)
    surface.inputs["Metallic"].default_value = metallic
    surface.inputs["Roughness"].default_value = roughness
    return mat


def mesh(name, parent, vertices, faces, mat, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.materials.append(mat)
    data.update()
    result = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(result)
    result.parent = parent
    if smooth:
        for face in data.polygons:
            face.use_smooth = True
    return result


def lathe(name, parent, profile, mat):
    segments = 36
    points = []
    for x, radius in profile:
        points.extend((x, radius * math.cos(a), radius * math.sin(a))
                      for a in (math.tau * i / segments for i in range(segments)))
    faces = []
    for row in range(len(profile)):
        next_row = (row + 1) % len(profile)
        for i in range(segments):
            n = (i + 1) % segments
            faces.append((row * segments + i, row * segments + n, next_row * segments + n, next_row * segments + i))
    result = mesh(name, parent, points, faces, mat, True)
    bm = bmesh.new()
    bm.from_mesh(result.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(result.data)
    bm.free()


def spokes(name, parent, outward, count, twist, thickness, mat):
    vertices, faces = [], []
    for i in range(count):
        a = i * math.tau / count
        corners = [(0.064, a - thickness * 1.5), (0.064, a + thickness * 1.5),
                   (0.255, a + twist + thickness), (0.255, a + twist - thickness)]
        start = len(vertices)
        for depth in (0.093, 0.127):
            vertices.extend((outward * depth, radius * math.cos(angle), radius * math.sin(angle))
                            for radius, angle in corners)
        faces.extend(tuple(start + i for i in face) for face in (
            (3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)))
    result = mesh(name, parent, vertices, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(result.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(result.data)
    bm.free()
    bevel = result.modifiers.new("Machined spoke edges", "BEVEL")
    bevel.width, bevel.segments = 0.005, 2


def wheel(name, forward, side, tire, aluminum, bronze, brake):
    hub = bpy.data.objects.new("hub_center_" + name, None)
    bpy.context.collection.objects.link(hub)
    hub.location = (side * TRACK, -forward, AXLE_HEIGHT)
    lathe("tire_" + name, hub, [
        (-HALF_WIDTH, .272), (-.148, .314), (-.128, .342), (-.103, TIRE_RADIUS),
        (.103, TIRE_RADIUS), (.128, .342), (.148, .314), (HALF_WIDTH, .272), (.12, .262), (-.12, .262)
    ], tire)
    lathe("wheel_barrel_" + name, hub, [(-.123, .266), (.128, .266), (.140, .273),
                                       (.137, .282), (-.125, .282)], aluminum)
    lathe("hub_cap_" + name, hub, [(side * .085, .007), (side * .138, .007), (side * .139, .069),
                                  (side * .114, .078), (side * .085, .072)], aluminum)
    lathe("brake_disc_" + name, hub, [(side * .055, .074), (side * .073, .074), (side * .073, .203),
                                    (side * .055, .203)], brake)
    spokes("rim_factory_" + name, hub, side, 6, 0.12, 0.11, aluminum)
    spokes("rim_mesh_" + name, hub, side, 12, 0.24, 0.051, bronze)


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

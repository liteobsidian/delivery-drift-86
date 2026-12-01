"""Rebuild AE86 wheel assemblies and retain the original body atlas in Blender 4.x."""
import json
import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import lathe, material, mesh

ASSETS = Path(__file__).resolve().parents[2] / "src/assets/vehicles2"
SOURCE = ASSETS / "ae86.glb"
OUTPUT = ASSETS / "ae86-rig.glb"
SOURCE_NODE = "node_fd41c581-4839-4537-9de4-ec14a7e6dde8"

LENGTH = 4.2
AXLES = {"F": (-1.309, .746), "R": (1.061, .750)}
TIRE_RADIUS = .338
HALF_WIDTH = .133


def node(name, parent=None, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    return obj


def ring(name, parent, side, profile, finish):
    lathe(name, parent, [(side * x, radius) for x, radius in profile], finish)


def blades(name, parent, side, count, finish, *, split=False):
    """Make solid spokes with tapered roots and rounded machining edges."""
    vertices, faces = [], []
    for i in range(count):
        branch = (-1 if i % 2 else 1) if split else 0
        direction = (i // 2 + branch * .16) * math.tau / (count // 2) if split else math.tau * i / count
        corners = [
            (.053, direction - (.16 if split else .48)),
            (.053, direction + (.16 if split else .48)),
            (.120, direction + (.095 if split else .24)),
            (.224, direction + branch * .08 + (.049 if split else .13)),
            (.224, direction + branch * .08 - (.049 if split else .14)),
            (.120, direction - (.095 if split else .24)),
        ]
        start = len(vertices)
        size = len(corners)
        for depth in (.080, .115):
            vertices.extend((side * (depth - (r - .053) * .065), r * math.cos(angle), r * math.sin(angle))
                            for r, angle in corners)
        ends = [tuple(range(size)), tuple(range(2 * size - 1, size - 1, -1))]
        walls = [(i, i + size, (i + 1) % size + size, (i + 1) % size) for i in range(size)]
        faces.extend(tuple(start + j for j in (face if side > 0 else face[::-1])) for face in ends + walls)
    part = mesh(name, parent, vertices, faces, finish)
    bevel = part.modifiers.new("Rounded spoke edges", "BEVEL")
    bevel.width, bevel.segments = .004, 2


def fan_slots(name, parent, side, finish):
    """Eight raised directional fins on the face of the solid white dish."""
    vertices, faces = [], []
    for i in range(8):
        angle = math.tau * i / 8
        profile = [(0.113, .104, angle - .09), (0.117, .201, angle + .21),
                   (0.119, .207, angle + .31), (0.123, .104, angle + .01)]
        start = len(vertices)
        for offset in (-.0015, .0015):
            vertices.extend((side * (depth + offset), r * math.cos(theta), r * math.sin(theta))
                            for depth, r, theta in profile)
        quads = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1),
                 (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        faces.extend(tuple(start + j for j in (face if side > 0 else face[::-1])) for face in quads)
    part = mesh(name, parent, vertices, faces, finish)
    bevel = part.modifiers.new("Rounded fan edges", "BEVEL")
    bevel.width, bevel.segments = .003, 2


def icebreaker_spokes(name, parent, side, finish):
    vertices, faces = [], []
    for i in range(7):
        angle = math.tau * i / 7
        outline = [(.052, -.29), (.052, .26), (.119, .40),
                   (.225, .57), (.225, .26), (.142, .14), (.093, -.16)]
        start, size = len(vertices), len(outline)
        for depth in (.078, .116):
            vertices.extend((side * (depth - (r - .052) * .045),
                             r * math.cos(angle + side * shift), r * math.sin(angle + side * shift))
                            for r, shift in outline)
        ends = [tuple(range(size)), tuple(range(2 * size - 1, size - 1, -1))]
        walls = [(i, i + size, (i + 1) % size + size, (i + 1) % size) for i in range(size)]
        faces.extend(tuple(start + j for j in face) for face in ends + walls)
    part = mesh(name, parent, vertices, faces, finish, True)
    bevel = part.modifiers.new("Machined spoke shoulders", "BEVEL")
    bevel.width, bevel.segments = .004, 2


def wheel(name, forward, track, side, finishes):
    tire, graphite, silver, bronze, cream, brake, caliper, ice, copper = finishes
    carrier = node("wheel_carrier_" + name, location=(side * track, -forward, TIRE_RADIUS))
    hub = node("hub_center_" + name, carrier)
    lathe("tire_" + name, hub, [
        (-HALF_WIDTH, .234), (-HALF_WIDTH - .002, .276), (-.123, .302),
        (-.100, .326), (-.078, TIRE_RADIUS), (.078, TIRE_RADIUS),
        (.100, .326), (.123, .302), (HALF_WIDTH + .002, .276),
        (HALF_WIDTH, .234), (.113, .221), (-.113, .221),
    ], tire)
    ring("brake_rotor_" + name, hub, side, [(.036, .067), (.036, .176), (.056, .176), (.056, .067)], brake)

    # Offset from the axis so the caliper steers with the carrier without spinning with the rotor.
    points = [(side * depth, y, z) for depth in (.029, .078)
              for y, z in ((.05, .132), (.05, .174), (.124, .174), (.124, .132))]
    quads = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1),
             (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    part = mesh("brake_caliper_" + name, carrier, points,
                quads if side > 0 else [face[::-1] for face in quads], caliper)
    bevel = part.modifiers.new("Cast caliper edges", "BEVEL")
    bevel.width, bevel.segments = .008, 2

    for variant, finish in (("factory", graphite), ("mesh", bronze), ("forged", cream), ("icebreaker", ice)):
        rim = node(f"rim_{variant}_{name}", hub)
        ring(f"{variant}_barrel_{name}", rim, side, [
            (-.110, .206), (-.107, .223), (.111, .224), (.126, .235),
            (.131, .230), (.131, .217), (.111, .212), (-.095, .206),
        ], finish)
        hub_finish = silver if variant == "factory" else finish
        ring(f"{variant}_hub_{name}", rim, side,
             [(.076, .006), (.076, .062), (.117, .062), (.129, .050), (.131, .006)], hub_finish)
        if variant == "forged":
            ring("forged_dish_" + name, rim, side, [
                (.089, .059), (.089, .209), (.118, .225), (.120, .222), (.105, .202), (.106, .059),
            ], cream)
            fan_slots("forged_fins_" + name, rim, side, graphite)
        elif variant == "icebreaker":
            icebreaker_spokes("icebreaker_spokes_" + name, rim, side, ice)
            ring("icebreaker_pinstripe_" + name, rim, side,
                 [(.128, .221), (.128, .225), (.132, .225), (.132, .221)], copper)
            ring("icebreaker_locknut_" + name, rim, side,
                 [(.129, .013), (.129, .036), (.133, .036), (.133, .013)], graphite)
        else:
            blades(f"{variant}_blades_{name}", rim, side, 12 if variant == "mesh" else 5,
                   finish, split=variant == "mesh")


def rear_wheelhouse(name, forward, side, finish):
    """Keep the original rear arches opaque after removing the baked tires."""
    segments, radius = 36, .374
    sections = ((.51, 109), (.70, 105), (.87, 97))
    vertices = []
    for column, (depth, sweep) in enumerate(sections):
        for i in range(segments + 1):
            fraction = 2 * i / segments - 1
            angle = math.radians(sweep * fraction)
            # Move the low outer corners behind the rocker and bumper.
            inset = .07 * abs(fraction) ** 6 if column == 2 else 0
            vertices.append((side * (depth - inset), -forward + radius * math.sin(angle),
                             TIRE_RADIUS + radius * math.cos(angle)))
    stride = segments + 1
    faces = [tuple(range(stride))]
    for column in range(len(sections) - 1):
        start = column * stride
        faces.extend((i, i + stride, i + stride + 1, i + 1) for i in range(start, start + segments))
    mesh("wheelhouse_" + name, None, vertices, faces, finish, True)


def chassis(source):
    data = source.data
    source_uv = data.uv_layers.active.data
    points = [source.matrix_world @ vertex.co for vertex in data.vertices]
    points = [Vector((-point.y, point.x, point.z)) for point in points]
    minimum = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
    maximum = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
    origin = (minimum + maximum) / 2
    origin.z = minimum.z
    points = [(point - origin) * (LENGTH / (maximum.y - minimum.y)) for point in points]

    # Front wheels already exist as two disconnected parts when positions on
    # their UV chart seams are treated as the same vertex. Rear wheels share
    # vertices with the underbody and need a radial cut within the black trim.
    keys = [tuple(round(float(axis), 5) for axis in point) for point in points]
    neighbors = {key: set() for key in keys}
    for face in data.polygons:
        corners = {keys[index] for index in face.vertices}
        for key in corners:
            neighbors[key].update(corners)
    pending = set(neighbors)
    front_parts = []
    while pending:
        stack = [pending.pop()]
        part = set(stack)
        while stack:
            adjacent = neighbors[stack.pop()] & pending
            part.update(adjacent)
            pending.difference_update(adjacent)
            stack.extend(adjacent)
        if 200 < len(part) < 400 and all(y > .95 and z < .72 and abs(x) > .58 for x, y, z in part):
            front_parts.append(part)
    assert len(front_parts) == 2, "Unexpected AE86 front wheel islands"
    front_wheels = front_parts[0] | front_parts[1]

    def wheel_face(face):
        if all(keys[index] in front_wheels for index in face.vertices):
            return True
        vertices = [points[index] for index in face.vertices]
        rear, _ = AXLES["R"]
        return all(abs(point.x) > .548 and math.hypot(point.y + rear, point.z - .343) < .366
                   for point in vertices)

    faces = [face for face in data.polygons if face.area > 1e-13 and not wheel_face(face)]
    removed = len(data.polygons) - len(faces)
    assert 2900 < removed < 3100, f"Unexpected AE86 wheel cut: {removed}"
    used = sorted({index for face in faces for index in face.vertices})
    remap = {index: new_index for new_index, index in enumerate(used)}
    body = mesh("chassis", None, [points[index] for index in used],
                [tuple(remap[index] for index in face.vertices) for face in faces], data.materials[0], True)
    new_uv = body.data.uv_layers.new(name=data.uv_layers.active.name)
    for before, after in zip(faces, body.data.polygons):
        for old_loop, new_loop in zip(before.loop_indices, after.loop_indices):
            new_uv.data[new_loop].uv = source_uv[old_loop].uv
    bpy.data.objects.remove(source, do_unlink=True)
    print(f"AE86: retained {len(faces)} chassis triangles, removed {removed} baked/wheel triangles")


def primitive(data, node_name):
    json_size, = struct.unpack_from("<I", data, 12)
    model = json.loads(data[20:20 + json_size])
    matched = next(obj for obj in model["nodes"] if obj["name"] == node_name)
    (part,) = model["meshes"][matched["mesh"]]["primitives"]
    return model, part["attributes"], 28 + json_size


def layout(model, offset, index, stride):
    item = model["accessors"][index]
    view = model["bufferViews"][item["bufferView"]]
    assert item["componentType"] == 5126 and view.get("byteStride", stride) == stride
    return offset + view.get("byteOffset", 0) + item.get("byteOffset", 0), item["count"]


def preserve_source_normals():
    """Restore authored normals on every surviving UV vertex."""
    src = SOURCE.read_bytes()
    baked = bytearray(OUTPUT.read_bytes())
    original, attrs, original_offset = primitive(src, SOURCE_NODE)
    rig, rig_attrs, rig_offset = primitive(baked, "chassis")
    read_uv = struct.Struct("<2f")
    io_normal = struct.Struct("<3f")

    def uv_key(data, offset):
        return tuple(round(value, 6) for value in read_uv.unpack_from(data, offset))

    uv_start, count = layout(original, original_offset, attrs["TEXCOORD_0"], 8)
    normal_start, normal_count = layout(original, original_offset, attrs["NORMAL"], 12)
    assert count == normal_count
    normals = {}
    for i in range(count):
        x, y, z = io_normal.unpack_from(src, normal_start + i * 12)
        normals[uv_key(src, uv_start + i * 8)] = (z, y, -x)
    assert len(normals) == count, "AE86 UVs no longer identify unique source vertices"

    uv_start, count = layout(rig, rig_offset, rig_attrs["TEXCOORD_0"], 8)
    normal_start, normal_count = layout(rig, rig_offset, rig_attrs["NORMAL"], 12)
    assert count == normal_count
    for i in range(count):
        normal = normals[uv_key(baked, uv_start + i * 8)]
        io_normal.pack_into(baked, normal_start + i * 12, *normal)
    OUTPUT.write_bytes(baked)


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    chassis(next(obj for obj in bpy.context.scene.objects if obj.type == "MESH"))
    finishes = (
        material("tire_rubber", (.018, .020, .025), .02, .87),
        material("factory_graphite", (.090, .097, .109), .55, .39),
        material("machined_silver", (.44, .47, .51), .70, .29),
        material("mesh_bronze", (.49, .274, .096), .66, .32),
        material("forged_ivory", (.87, .84, .72), .12, .43),
        material("brake_steel", (.10, .113, .132), .66, .42),
        material("cast_iron", (.063, .067, .079), .29, .55),
        material("icebreaker_steel", (.16, .37, .44), .63, .30),
        material("icebreaker_copper", (.72, .29, .12), .56, .34),
    )
    liner = material("wheelhouse_liner", (.013, .015, .018), 0, .94)
    for axle, (forward, track) in AXLES.items():
        for corner, side in (("L", -1), ("R", 1)):
            name = axle + corner
            wheel(name, forward, track, side, finishes)
            if axle == "R":
                rear_wheelhouse(name, forward, side, liner)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    preserve_source_normals()


if __name__ == "__main__":
    prepare()

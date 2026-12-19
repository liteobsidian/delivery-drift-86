"""Rebuild the RX-7 FD bodywork, glazing and wheel assemblies in Blender 4.x."""
import json
import math
import struct
import sys
from collections import Counter
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rx7_body import bodywork, fair_body, lid_normal

ASSETS = Path(__file__).resolve().parents[2] / "src/assets/vehicles2"
SOURCE = ASSETS / "rx7.glb"
OUTPUT = ASSETS / "rx7-rig.glb"

LENGTH = 4.4
AXLES = {"F": (-1.28, .748, .125), "R": (1.15, .754, .132)}
AXLE_HEIGHT = .337
TIRE_RADIUS = .337


def material(name, color, metallic, roughness, two_sided=False):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    result.use_backface_culling = not two_sided
    surface = result.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*color, 1)
    surface.inputs["Metallic"].default_value = metallic
    surface.inputs["Roughness"].default_value = roughness
    return result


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


def lathe(name, parent, segments, sections, mat):
    """Build closed X-axis revolutions, optionally around offset bolt centers."""
    vertices, faces = [], []
    for profile, y_center, z_center in sections:
        start = len(vertices)
        for x, radius in profile:
            vertices.extend(
                (x, y_center + radius * math.cos(angle), z_center + radius * math.sin(angle))
                for angle in (math.tau * i / segments for i in range(segments))
            )
        # Profile paths must run clockwise as seen in the (x, radius) plane.
        for row in range(len(profile)):
            first = start + row * segments
            second = start + (row + 1) % len(profile) * segments
            for i in range(segments):
                following = (i + 1) % segments
                faces.append((first + i, first + following, second + following, second + i))
    return mesh(name, parent, vertices, faces, mat, True)


def symmetric_profile(profile, side):
    points = [(side * x, radius) for x, radius in profile]
    return points if side > 0 else points[::-1]


def spokes(name, parent, side, count, mat, mesh_pattern=False):
    vertices, faces = [], []
    for i in range(count):
        branch = -1 if i % 2 else 1
        center = (i // 2 + branch * .18) * math.tau / 7 if mesh_pattern else i * math.tau / count
        if mesh_pattern:
            corners = [(.052, center - .22), (.052, center + .22),
                       (.213, center + .13 + branch * .105), (.213, center + branch * .105)]
        else:
            corners = [
                (.052, center - .48), (.052, center + .48),
                (.115, center + .32), (.213, center + .105),
                (.213, center - .095), (.115, center - .29),
            ]
        start, size = len(vertices), len(corners)
        for depth in (.075, .114):
            vertices.extend(
                (side * (depth - (radius - .055) * .08),
                 radius * math.cos(angle), radius * math.sin(angle))
                for radius, angle in corners
            )
        quads = [(i, i + size, (i + 1) % size + size, (i + 1) % size) for i in range(size)]
        quads += [tuple(range(size)), tuple(range(2 * size - 1, size - 1, -1))]
        faces.extend(tuple(start + j for j in (face if side > 0 else face[::-1])) for face in quads)
    result = mesh(name, parent, vertices, faces, mat)
    bevel = result.modifiers.new("Rounded spoke edges", "BEVEL")
    bevel.width, bevel.segments = .004, 2


def wheel(name, forward, track, half_width, side, materials):
    tire, alloy, bronze, brake, bolts = materials
    hub = bpy.data.objects.new("hub_center_" + name, None)
    bpy.context.collection.objects.link(hub)
    hub.location = (side * track, -forward, AXLE_HEIGHT)
    profile = [
        (-half_width, .229), (-half_width - .002, .270), (-half_width + .008, .303),
        (-half_width + .032, .328), (-half_width + .049, TIRE_RADIUS),
        (half_width - .049, TIRE_RADIUS), (half_width - .032, .328),
        (half_width - .008, .303), (half_width + .002, .270), (half_width, .229),
        (half_width - .018, .219), (-half_width + .018, .219),
    ]
    lathe("tire_" + name, hub, 48, [(profile, 0, 0)], tire)
    for variant, mat, count in (("factory", alloy, 5), ("mesh", bronze, 14)):
        rim = bpy.data.objects.new(f"rim_{variant}_{name}", None)
        bpy.context.collection.objects.link(rim)
        rim.parent = hub
        rim_profile = [
            (-.106, .203), (-.102, .220), (half_width - .005, .228),
            (half_width + .002, .224), (half_width + .002, .215),
            (half_width - .005, .210), (.091, .203),
        ]
        cap_profile = [(.064, .010), (.064, .064), (.101, .064), (.118, .050), (.120, .010)]
        lathe(f"{variant}_barrel_{name}", rim, 48, [(symmetric_profile(rim_profile, side), 0, 0)], mat)
        lathe(f"{variant}_cap_{name}", rim, 36, [(symmetric_profile(cap_profile, side), 0, 0)], mat)
        spokes(f"{variant}_spokes_{name}", rim, side, count, mat, mesh_pattern=variant == "mesh")
        bolt = symmetric_profile([(.115, .002), (.115, .008), (.125, .008), (.126, .002)], side)
        lugs = [(bolt, .040 * math.cos(angle), .040 * math.sin(angle))
                for angle in (math.tau * i / 5 for i in range(5))]
        lathe(f"{variant}_lugs_{name}", rim, 6, lugs, bolts)
    rotor = symmetric_profile([(.050, .065), (.050, .182), (.063, .182), (.063, .065)], side)
    lathe("brake_rotor_" + name, hub, 40, [(rotor, 0, 0)], brake)


def wheelhouse(name, forward, side, mat):
    """Cover the baked cabin and underside exposed behind the new steerable wheel."""
    front_axle = name.startswith("F")
    segments = 48 if front_axle else 24
    columns = ((.47, 111), (.69, 108), (.86, 100)) if front_axle else ((.47, 111), (.86, 111))
    points = []
    for column, (x, sweep) in enumerate(columns):
        for i in range(segments + 1):
            offset = 2 * i / segments - 1
            angle = math.radians(sweep * offset)
            # The outer front edges turn inward under the rocker and bumper.
            factor = max(0.0, (abs(offset) - .72) / .28)
            inset = .095 * factor ** 2 if front_axle and column == 2 else 0
            points.append((side * (x - inset), -forward + .373 * math.sin(angle),
                           AXLE_HEIGHT + .373 * math.cos(angle)))
    stride = segments + 1
    faces = [tuple(range(stride))]  # Inner wall facing the center of the wheel.
    for column in range(len(columns) - 1):
        start = column * stride
        faces.extend((i, i + stride, i + stride + 1, i + 1) for i in range(start, start + segments))
    mesh("wheelhouse_" + name, None, points, faces, mat, True)


def align(point):
    # Blender coordinates for the source's +90-degree game-space yaw.
    return Vector((-point.y, point.x, point.z))


def fair_front_arches(points, faces):
    """Fair the exposed painted cut and recess the hidden front wheel well walls."""
    # The source duplicates positions at UV seams. Treat these corners as one
    # geometric vertex without welding their atlas charts in the exported mesh.
    keys = [tuple(round(float(axis), 5) for axis in point) for point in points]
    edges = Counter()
    for face in faces:
        corners = [keys[index] for index in face.vertices]
        edges.update(tuple(sorted((a, b))) for a, b in zip(corners, corners[1:] + corners[:1]))
    boundary = {key for edge, count in edges.items() if count == 1 for key in edge}
    forward, _, _ = AXLES["F"]
    for point, key in zip(points, keys):
        along, height = point.y + forward, point.z - AXLE_HEIGHT
        radius = math.hypot(along, height)
        if .39 < abs(point.x) < .57 and abs(along) < .395 and point.z < .43:
            # The unpainted wall under the liner sat inside the tire's swept
            # volume at full lock. This does not move the exterior fender.
            point.x = math.copysign(min(abs(point.x), .475), point.x)
        if key not in boundary or abs(point.x) < .805 or not .326 < radius < .406:
            continue
        theta = abs(math.atan2(along, height))
        blend = min(1.0, max(0.0, (1.63 - theta) / .28))
        target = 1 / math.hypot(math.sin(theta) / .373, math.cos(theta) / .357)
        correction = max(-.016, min(.018, target - radius)) * blend
        point.y += along / radius * correction
        point.z += height / radius * correction


def chassis(source):
    data = source.data
    source_uv = data.uv_layers.active.data
    atlas = data.materials[0]
    atlas.name = "rx7_atlas"
    image = next(node.image for node in atlas.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image.name.startswith("Color_"))
    pixels = list(image.pixels)
    width, height = image.size
    points = [align(source.matrix_world @ vertex.co) for vertex in data.vertices]
    minimum = Vector(tuple(min(p[axis] for p in points) for axis in range(3)))
    maximum = Vector(tuple(max(p[axis] for p in points) for axis in range(3)))
    origin = (minimum + maximum) / 2
    origin.z = minimum.z
    scale = LENGTH / (maximum.y - minimum.y)
    points = [(point - origin) * scale for point in points]

    def wheel_face(face):
        vertices = [points[index] for index in face.vertices]
        if abs(sum(point.x for point in vertices) / len(vertices)) <= .52:
            return False
        if not any(all((point.y + z) ** 2 + (point.z - .336) ** 2 < .369 ** 2
                       for point in vertices) for z, _, _ in AXLES.values()):
            return False
        u = sum(source_uv[index].uv.x for index in face.loop_indices) / len(vertices)
        v = sum(source_uv[index].uv.y for index in face.loop_indices) / len(vertices)
        offset = (min(height - 1, max(0, int(v * height))) * width +
                  min(width - 1, max(0, int(u * width)))) * 4
        r, g, b = pixels[offset:offset + 3]
        # The color atlas starts as sRGB; Blender exposes these byte-backed samples directly.
        return not (r > max(g, b) * 1.48 and r - g > 35 / 255)

    removed = [face.index for face in data.polygons if wheel_face(face)]
    assert 3000 < len(removed) < 3500, f"Unexpected wheel removal: {len(removed)}"
    removed = set(removed)
    faces = [face for face in data.polygons if face.index not in removed and face.area > 1e-13]
    fair_front_arches(points, faces)
    fair_body(points)
    used = sorted({index for face in faces for index in face.vertices})
    remap = {index: new_index for new_index, index in enumerate(used)}
    result = mesh("chassis", None, [points[index] for index in used],
                  [tuple(remap[index] for index in face.vertices) for face in faces], atlas, True)
    new_uv = result.data.uv_layers.new(name=data.uv_layers.active.name)
    for before, after in zip(faces, result.data.polygons):
        for old_loop, new_loop in zip(before.loop_indices, after.loop_indices):
            new_uv.data[new_loop].uv = source_uv[old_loop].uv
    bpy.data.objects.remove(source, do_unlink=True)
    print(f"Removed {len(removed)} baked wheel polygons and retained {len(faces)} chassis polygons")
    return result


def read_primitive(data, node_name):
    json_size, = struct.unpack_from("<I", data, 12)
    model = json.loads(data[20:20 + json_size])
    node = next(node for node in model["nodes"] if node["name"] == node_name)
    primitive, = model["meshes"][node["mesh"]]["primitives"]
    return model, primitive["attributes"], 28 + json_size


def accessor_layout(model, binary_offset, index, stride):
    accessor = model["accessors"][index]
    view = model["bufferViews"][accessor["bufferView"]]
    offset = binary_offset + view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    assert accessor["componentType"] == 5126 and view.get("byteStride", stride) == stride
    return offset, accessor["count"]


def preserve_source_normals():
    """Restore authored normals after Blender rebuilt its smooth fans around the wheel cuts."""
    original = SOURCE.read_bytes()
    baked = bytearray(OUTPUT.read_bytes())
    original_node = "node_7ca79b04-f1b5-47c7-bfca-9f011e2b53d7"
    source, source_attrs, source_offset = read_primitive(original, original_node)
    rig, rig_attrs, rig_offset = read_primitive(baked, "chassis")
    unpack_uv = struct.Struct("<2f")
    pack_normal = struct.Struct("<3f")

    def uv_key(data, offset):
        # Blender complements V on import and export, introducing a sub-pixel rounding error.
        return tuple(round(value, 6) for value in unpack_uv.unpack_from(data, offset))

    uv_start, count = accessor_layout(source, source_offset, source_attrs["TEXCOORD_0"], 8)
    normal_start, normal_count = accessor_layout(source, source_offset, source_attrs["NORMAL"], 12)
    assert count == normal_count
    normals = {}
    for index in range(count):
        x, y, z = pack_normal.unpack_from(original, normal_start + index * 12)
        normals[uv_key(original, uv_start + index * 8)] = (z, y, -x)
    assert len(normals) == count, "Source UV coordinates no longer identify unique normals"

    uv_start, count = accessor_layout(rig, rig_offset, rig_attrs["TEXCOORD_0"], 8)
    normal_start, normal_count = accessor_layout(rig, rig_offset, rig_attrs["NORMAL"], 12)
    assert count == normal_count
    positions, _ = accessor_layout(rig, rig_offset, rig_attrs["POSITION"], 12)
    for index in range(count):
        normal = normals[uv_key(baked, uv_start + index * 8)]
        normal = lid_normal(pack_normal.unpack_from(baked, positions + 12 * index), normal)
        pack_normal.pack_into(baked, normal_start + index * 12, *normal)
    OUTPUT.write_bytes(baked)


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    source = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    bodywork(chassis(source), mesh, material)
    materials = (
        material("tire_rubber", (.014, .016, .020), .02, .86),
        material("rim_alloy", (.47, .50, .55), .61, .34),
        material("rim_bronze", (.43, .22, .074), .59, .29),
        material("brake_steel", (.10, .111, .123), .62, .53),
        material("lug_steel", (.073, .082, .098), .68, .32),
    )
    liner = material("wheelhouse_liner", (.013, .015, .018), 0, .94, two_sided=True)
    for axle, (forward, track, half_width) in AXLES.items():
        for corner, side in (("L", -1), ("R", 1)):
            name = axle + corner
            wheel(name, forward, track, half_width, side, materials)
            wheelhouse(name, forward, side, liner)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    preserve_source_normals()


if __name__ == "__main__":
    prepare()

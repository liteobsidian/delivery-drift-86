"""Fit Silvia glass, trim and wheels while preserving the original chassis atlas and normals.

Run from the project with Blender 4.x:
    blender -b -t 1 --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-silvia.py
"""

import json
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from s15_r34_trim import fit_exterior

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "src/assets/vehicles2"
SOURCE = ASSETS / "silvia.glb"
OUTPUT = ASSETS / "silvia-rig.glb"
LENGTH = 4.45
AXLES = {"F": -1.237, "R": 1.202}
TRACK = .796
TIRE_RADIUS = .355
TIRE_HALF_WIDTH = .134


def material(name, color, metallic, roughness):
    result = bpy.data.materials.new(name)
    result.diffuse_color = (*color, 1)
    result.use_nodes = True
    shader = result.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return result


def mesh(name, parent, vertices, faces, mat, smooth_faces=0, bevel=0, bevel_from=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.materials.append(mat)
    for face in data.polygons[:smooth_faces]:
        face.use_smooth = True
    # Mirrored profiles and beveled solids must export with outward normals.
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    result = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(result)
    result.parent = parent
    if bevel:
        modifier = result.modifiers.new("Machined edges", "BEVEL")
        modifier.width = bevel
        modifier.segments = 2
        if bevel_from:
            # The lathed lip and fasteners already have modeled edge profiles.
            # Bevel only the spoke edges to keep the runtime wheel mesh light.
            modifier.limit_method = "WEIGHT"
            weights = data.attributes.new("bevel_weight_edge", "FLOAT", "EDGE")
            for edge in data.edges:
                if all(index >= bevel_from for index in edge.vertices):
                    weights.data[edge.index].value = 1
        bpy.context.view_layer.objects.active = result
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    return result


def lathe(name, parent, profile, mat, center=(0, 0), segments=40):
    angles = [math.tau * i / segments for i in range(segments)]
    cy, cz = center
    vertices = [(x, cy + radius * math.cos(angle), cz + radius * math.sin(angle))
                for x, radius in profile for angle in angles]
    faces = []
    for row in range(len(profile)):
        next_row = (row + 1) % len(profile)
        for i in range(segments):
            n = (i + 1) % segments
            faces.append((row * segments + i, row * segments + n,
                          next_row * segments + n, next_row * segments + i))
    return mesh(name, parent, vertices, faces, mat, smooth_faces=len(faces))


def rim(name, hub, side, outer, mat, aftermarket=False):
    """Build the lip, center, and spoke faces as a single selectable wheel mesh."""
    segments = 40
    vertices = []
    faces = []

    def revolved(profile, center=(0, 0), resolution=segments):
        start = len(vertices)
        cy, cz = center
        for depth, radius in profile:
            for index in range(resolution):
                angle = math.tau * index / resolution
                vertices.append((side * depth, cy + radius * math.cos(angle), cz + radius * math.sin(angle)))
        for row in range(len(profile)):
            after = (row + 1) % len(profile)
            for index in range(resolution):
                next_index = (index + 1) % resolution
                faces.append(tuple(start + r * resolution + i for r, i in
                                   ((row, index), (row, next_index), (after, next_index), (after, index))))

    revolved([(outer - .055, .274), (outer - .006, .274), (outer, .267), (outer - .004, .257),
              (outer - .018, .254), (outer - .049, .257)])
    revolved([(outer - .065, .002), (outer - .015, .002), (outer - .016, .057),
              (outer - .031, .077), (outer - .065, .079)])
    for index in range(5):
        angle = math.tau * index / 5 + .13
        hub_bolt = (.047 * math.cos(angle), .047 * math.sin(angle))
        revolved([(outer - .018, .002), (outer - .009, .002), (outer - .009, .009),
                  (outer - .018, .009)], hub_bolt, resolution=8)

    spoke_start = len(vertices)
    lathe_face_count = len(faces)
    spoke_count = 20 if aftermarket else 5
    for index in range(spoke_count):
        angle = math.tau * index / spoke_count
        twist = (.17 if index % 2 else -.17) if aftermarket else .04
        half_width = .067 if aftermarket else .16
        corners = [
            (.065, angle - half_width * 1.4, outer - .039),
            (.065, angle + half_width * 1.4, outer - .039),
            (.168, angle + twist * .56 + half_width * .67, outer - .027),
            (.26, angle + twist + half_width * .55, outer - .016),
            (.26, angle + twist - half_width * .55, outer - .016),
            (.168, angle + twist * .56 - half_width * .67, outer - .027),
        ]
        start = len(vertices)
        count = len(corners)
        for thickness in (.0, .020):
            vertices.extend((side * (depth - thickness), radius * math.cos(a), radius * math.sin(a))
                            for radius, a, depth in corners)
        faces.extend([tuple(start + index for index in range(count)),
                      tuple(start + count + index for index in reversed(range(count)))])
        for index in range(count):
            after = (index + 1) % count
            faces.append((start + index, start + after, start + count + after, start + count + index))
    return mesh(name, hub, vertices, faces, mat, smooth_faces=lathe_face_count,
                bevel=.0025, bevel_from=spoke_start)


def carrier_node(name, parent=None):
    empty = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(empty)
    empty.parent = parent
    return empty


def wheel(name, forward, side, rubber, aluminum, bronze, steel, caliper):
    carrier = carrier_node("wheel_carrier_" + name)
    carrier.location = (side * TRACK, -forward, TIRE_RADIUS)
    hub = carrier_node("hub_center_" + name, carrier)
    width = TIRE_HALF_WIDTH
    lathe("tire_" + name, hub, [
        (-width, .271), (-width, .310), (-width + .012, .337), (-width + .034, .352),
        (-width + .056, TIRE_RADIUS), (width - .056, TIRE_RADIUS), (width - .034, .352),
        (width - .012, .337), (width, .310), (width, .272), (width - .019, .262),
        (-width + .019, .262),
    ], rubber)
    lathe("wheel_barrel_" + name, hub,
          [(-.115, .265), (.106, .265), (.123, .271), (.122, .276), (-.114, .277)], steel)
    lathe("brake_disc_" + name, hub,
          [(side * .055, .052), (side * .079, .052), (side * .079, .193), (side * .055, .193)], steel)
    rim("rim_factory_" + name, hub, side, .129, aluminum)
    rim("rim_mesh_" + name, hub, side, .129, bronze, aftermarket=True)

    # A fixed caliper turns with the axle carrier but never spins with the wheel.
    profile = [(.176, 2.71), (.217, 2.8), (.224, 2.98), (.224, 3.19),
               (.216, 3.35), (.177, 3.44), (.163, 3.29), (.163, 2.89)]
    vertices = [(side * depth, radius * math.cos(angle), radius * math.sin(angle))
                for depth in (.047, .092) for radius, angle in profile]
    n = len(profile)
    faces = [tuple(range(n)), tuple(reversed(range(n, 2*n)))]
    for index in range(n):
        after = (index + 1) % n
        faces.append((index, after, n + after, n + index))
    mesh("brake_caliper_" + name, carrier, vertices, faces, caliper, bevel=.004)
    return carrier


def rear_wheel(front, corner, axle):
    # The rear assembly has the same parts as the front. Share the baked meshes.
    rear = carrier_node("wheel_carrier_" + corner)
    rear.location = (front.location.x, -axle, front.location.z)

    def clone_children(source, destination):
        for part in source.children:
            clone = part.copy()
            clone.name = part.name[:-2] + corner
            bpy.context.collection.objects.link(clone)
            clone.parent = destination
            if clone.name.startswith("brake_caliper_"):
                clone.rotation_euler.x = math.pi
            clone_children(part, clone)

    clone_children(front, rear)


def wheel_liner(name, forward, side, finish):
    """Keep the original wheel arch shape and hide the open sightline through the rim."""
    front = name.startswith("F")
    sections = ((.468 if front else .55, 109), (.71, 105), (.888 if front else .90, 99))
    radius = .404 if front else .397
    floor = .148 if front else .190
    segments = 48
    points = []
    for column, (depth, sweep) in enumerate(sections):
        for i in range(segments + 1):
            fraction = 2 * i / segments - 1
            angle = math.radians(sweep * fraction)
            roll = .087 * max(0, (abs(fraction) - .74) / .26) ** 2 if column == 2 else 0
            points.append((side * (depth - roll), -forward + radius * math.sin(angle),
                           TIRE_RADIUS + radius * math.cos(angle)))
    stride = segments + 1
    base = len(points)
    points.extend((side * sections[0][0], -forward + offset, floor) for offset in (.24, -.24))
    faces = [(*range(stride), base, base + 1)]
    for column in range(len(sections) - 1):
        start = column * stride
        faces.extend((i, i + stride, i + stride + 1, i + 1) for i in range(start, start + segments))
    mesh("wheelhouse_" + name, None, points, faces, finish, smooth_faces=len(faces))


def recess_front_walls(positions):
    """Compress the inboard panels toward the car centre with a fading shoulder."""
    for point in positions:
        x, y, z = point
        distance = abs(y + AXLES["F"])
        depth = abs(x)
        if not .28 < depth < .74 or distance >= .74 or z >= .92:
            continue
        reach = min(1.0, (.74 - distance) / .24)
        reach *= min(1.0, (.92 - z) / .22)
        reach *= min(1.0, (.74 - depth) / .13)
        point.x -= math.copysign((depth - .28) * .49 * reach, x)


def rebuild_chassis(source):
    data = source.data
    world = source.matrix_world.copy()
    positions = [world @ v.co for v in data.vertices]
    ground = min(v.z for v in positions)
    scale = LENGTH / (max(v.x for v in positions) - min(v.x for v in positions))
    # Blender coordinates use +Z up and +Y forward; +90° is the old game yaw.
    rotation = Matrix.Rotation(math.pi / 2, 3, "Z")
    positions = [(rotation @ point - Vector((0, 0, ground))) * scale for point in positions]
    normal_matrix = rotation @ world.to_3x3().inverted().transposed()
    data.calc_normals_split()
    uv_layer = data.uv_layers.active
    atlas = data.materials[0]
    atlas.name = "silvia_atlas"
    image = next(node.image for node in atlas.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image.name.startswith("Color_"))
    pixels = list(image.pixels)
    width, height = image.size

    def is_paint(polygon):
        # UV sample at the face center: marked deep blue even in fender shade.
        u = sum(uv_layer.data[i].uv.x for i in polygon.loop_indices) / polygon.loop_total
        v = sum(uv_layer.data[i].uv.y for i in polygon.loop_indices) / polygon.loop_total
        offset = (min(height - 1, max(0, int(v * height))) * width +
                  min(width - 1, max(0, int(u * width)))) * 4
        r, g, b = pixels[offset:offset + 3]
        return b > max(r, g) * 1.44 and b - max(r, g) > .054

    def is_wheel(polygon):
        corners = [positions[i] for i in polygon.vertices]
        x = sum(p.x for p in corners) / polygon.loop_total
        if abs(x) < .598 or is_paint(polygon):
            return False
        return any(all((p.z - TIRE_RADIUS) ** 2 + (p.y + axle) ** 2 <= .393 ** 2
                       for p in corners) for axle in AXLES.values())

    kept = [face for face in data.polygons if face.area > 1e-12 and not is_wheel(face)]
    removed = len(data.polygons) - len(kept)
    assert 1800 < removed < 4400, f"Unexpected removed face count: {removed}"
    recess_front_walls(positions)
    retained_vertices = sorted({index for face in kept for index in face.vertices})
    index_map = {source_index: index for index, source_index in enumerate(retained_vertices)}
    result = bpy.data.meshes.new("silvia_chassis")
    result.from_pydata([positions[i] for i in retained_vertices], [],
                       [tuple(index_map[i] for i in face.vertices) for face in kept])
    result.materials.append(atlas)
    uv = result.uv_layers.new(name=uv_layer.name)
    normals = []
    for face, old in zip(result.polygons, kept):
        face.use_smooth = old.use_smooth
        for target, original in zip(face.loop_indices, old.loop_indices):
            uv.data[target].uv = uv_layer.data[original].uv
            normals.append((normal_matrix @ data.loops[original].normal).normalized())
    result.normals_split_custom_set(normals)
    result.use_auto_smooth = True
    result.update()
    body = bpy.data.objects.new("chassis", result)
    bpy.context.collection.objects.link(body)
    bpy.data.objects.remove(source, do_unlink=True)
    print(f"Silvia removed {removed} factory-wheel and degenerate triangles")


def canonicalize_rim_zeroes():
    """Blender may export either sign of zero on mirrored bronze spokes."""
    data = bytearray(OUTPUT.read_bytes())
    json_size, = struct.unpack_from("<I", data, 12)
    gltf = json.loads(data[20:20 + json_size])
    accessors = {
        gltf["meshes"][node["mesh"]]["primitives"][0]["attributes"]["NORMAL"]
        for node in gltf["nodes"] if node["name"] in ("rim_mesh_FL", "rim_mesh_FR")
    }
    for index in accessors:
        normals = gltf["accessors"][index]
        view = gltf["bufferViews"][normals["bufferView"]]
        stride = 12
        assert normals["type"] == "VEC3" and normals["componentType"] == 5126
        assert view.get("byteStride", stride) == stride
        start = 28 + json_size + view.get("byteOffset", 0) + normals.get("byteOffset", 0)
        for offset in range(start, start + normals["count"] * stride, 4):
            if struct.unpack_from("<I", data, offset)[0] == 0x80000000:
                data[offset + 3] = 0
    OUTPUT.write_bytes(data)


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    source = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    rebuild_chassis(source)
    fit_exterior(bpy.data.objects["chassis"], skyline=False)
    rubber = material("silvia_tire", (.023, .024, .027), .0, .84)
    aluminum = material("silvia_factory_alloy", (.46, .49, .53), .64, .29)
    bronze = material("silvia_bronze_alloy", (.43, .23, .102), .64, .32)
    steel = material("silvia_brake_steel", (.13, .14, .16), .60, .46)
    caliper = material("silvia_caliper_red", (.53, .028, .021), .34, .41)
    liner = material("silvia_wheelhouse_liner", (.013, .015, .018), 0, .94)
    for corner, side in (("L", -1), ("R", 1)):
        front = wheel("F" + corner, AXLES["F"], side, rubber, aluminum, bronze, steel, caliper)
        rear_wheel(front, "R" + corner, AXLES["R"])
        for axle, forward in AXLES.items():
            wheel_liner(axle + corner, forward, side, liner)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    canonicalize_rim_zeroes()


if __name__ == "__main__":
    prepare()

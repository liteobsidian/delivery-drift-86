"""Fit Skyline glass, trim and wheel assemblies and refine the painted body in Blender 4.x."""
import json
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import material, mesh, wheel
from s15_r34_trim import fit_exterior

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "src/assets/vehicles2"
SOURCE = ASSETS / "r34.glb"
OUTPUT = ASSETS / "r34-rig.glb"
# Centres measured from the source model in the game's final metre frame.
AXLES = {"F": -1.280, "R": 1.316}
AXLE_HEIGHT = 0.352
TIRE_RADIUS = 0.352


def recess_walls(body):
    """Make room behind all four wheels without moving the outer fender skin."""
    for vertex in body.vertices:
        x, y, z = vertex.co
        depth = abs(x)
        forward = abs(y + AXLES["F"])
        if .32 < depth < .755 and forward < .80 and z < .84:
            reach = ramp(-forward, -.80, -.49) * ramp(-z, -.84, -.61)
            reach *= ramp(-depth, -.755, -.61)
            vertex.co.x -= math.copysign((depth - .32) * reach * .67, x)
        radius = math.hypot(y + AXLES["R"], z - AXLE_HEIGHT)
        if .494 < depth < .755 and radius < .61 and z > .30:
            reach = ramp(-radius, -.61, -.43) * ramp(-depth, -.755, -.714)
            reach *= ramp(z, .30, .46)
            vertex.co.x -= math.copysign((depth - .494) * reach * .54, x)


def wheel_liner(name, forward, side, finish):
    """Shade the arch and block the sightline through the new open rim."""
    front = name.startswith("F")
    radius = .399 if front else .393
    columns = ((.448, 109), (.69, 106), (.858 if front else .882, 100))
    segments = 48
    points = []
    for column, (depth, sweep) in enumerate(columns):
        for i in range(segments + 1):
            fraction = 2 * i / segments - 1
            angle = math.radians(sweep * fraction)
            inset = .09 * max(0, (abs(fraction) - .76) / .24) ** 2 if column == 2 else 0
            points.append((side * (depth - inset), -forward + radius * math.sin(angle),
                           AXLE_HEIGHT + radius * math.cos(angle)))
    stride = segments + 1
    back = len(points)
    points.extend((side * columns[0][0], -forward + offset, .174) for offset in (.24, -.24))
    faces = [(*range(stride), back, back + 1)]
    for column in range(len(columns) - 1):
        start = column * stride
        faces.extend((i, i + stride, i + stride + 1, i + 1) for i in range(start, start + segments))
    mesh("wheelhouse_" + name, None, points, faces, finish, True)


def glb_layout(data, node_name=None):
    json_size, = struct.unpack_from("<I", data, 12)
    model = json.loads(data[20:20 + json_size])
    (node,) = [node for node in model["nodes"] if "mesh" in node and
               (node_name is None or node["name"] == node_name)]
    primitive, = model["meshes"][node["mesh"]]["primitives"]

    def attribute(attr, stride):
        accessor = model["accessors"][primitive["attributes"][attr]]
        view = model["bufferViews"][accessor["bufferView"]]
        assert accessor["componentType"] == 5126 and view.get("byteStride", stride) == stride
        return 28 + json_size + view.get("byteOffset", 0) + accessor.get("byteOffset", 0), accessor["count"]

    normal, count = attribute("NORMAL", 12)
    uv, uv_count = attribute("TEXCOORD_0", 8)
    assert count == uv_count
    return normal, uv, count


def uv_key(u, v):
    # Blender complements V at the glTF boundary.
    return round(u, 6), round(v, 6)


def source_normals():
    source = SOURCE.read_bytes()
    normal_offset, uv_offset, count = glb_layout(source)
    normals = {}
    for i in range(count):
        x, y, z = struct.unpack_from("<3f", source, normal_offset + i * 12)
        key = uv_key(*struct.unpack_from("<2f", source, uv_offset + i * 8))
        # 180-degree heading change expressed in Blender's Z-up frame.
        normals[key] = Vector((-x, z, y))
    assert len(normals) == count, "Atlas UVs no longer identify unique body vertices"
    return normals


def write_normals(normals):
    """Keep authored hard edges after rebuilding the chassis mesh."""
    data = bytearray(OUTPUT.read_bytes())
    normal_offset, uv_offset, count = glb_layout(data, "chassis")
    for i in range(count):
        key = uv_key(*struct.unpack_from("<2f", data, uv_offset + i * 8))
        x, y, z = normals[key]
        struct.pack_into("<3f", data, normal_offset + i * 12, x, z, -y)
    OUTPUT.write_bytes(data)


def ramp(value, start, end):
    return min(1.0, max(0.0, (value - start) / (end - start)))


def ease(value, start, end):
    t = ramp(value, start, end)
    return t * t * (3 - 2 * t)


def side_panel_offset(point):
    """Shape the outer shoulder and the straight horizontal stamping in the door."""
    x, y, z = point
    front = ease(y, .10, .78) * (1 - ease(y, 1.55, 1.95))
    rear = ease(-y, .43, .95) * (1 - ease(-y, 1.88, 2.19))
    door = .40 * ease(y, -.97, -.47) * (1 - ease(y, .18, .77))
    height = .871 - .046 * ease(y, .41, 1.73) + .020 * ease(-y, .63, 1.95)
    band = z - height
    crease = ease(band, -.074, -.009) * (1 - ease(band, .008, .076))
    flank = ease(band, -.144, -.077) * (1 - ease(band, -.077, -.017))
    coverage = ease(abs(x), .755, .865) * ease(z, .747, .797)
    shoulder = (.023 * crease - .011 * flank) * coverage * max(front, rear, door)

    doorskin = ease(y, -.87, -.48) * (1 - ease(y, .54, .91)) * ease(abs(x), .815, .868)
    lower_panel = ease(z, .37, .49) * (1 - ease(z, .61, .74))
    stamping = ease(z, .438, .527) * (1 - ease(z, .550, .647))
    flatter = .46 * (.901 - abs(x)) * lower_panel
    profile = shoulder + doorskin * (flatter + .011 * stamping)
    return profile if x > 0 else -profile


def side_panel_normal(point, normal, fraction):
    # Transport the imported normal by the inverse transpose of the local
    # displacement gradient so the shaped ridge catches a grazing highlight.
    step = .001
    derivatives = []
    for axis in range(3):
        ahead, behind = point.copy(), point.copy()
        ahead[axis] += step
        behind[axis] -= step
        derivatives.append((side_panel_offset(ahead) - side_panel_offset(behind)) * fraction / (2 * step))
    dx, dy, dz = derivatives
    side = normal.x / (1 + dx)
    return Vector((side, normal.y - side * dy, normal.z - side * dz)).normalized()


def panel_weight(point):
    x, y, z = point
    nose = ramp(y, 1.66, 1.91) * ramp(z, .27, .39) * ramp(-z, -.75, -.61)
    tail = ramp(-y, 1.80, 2.00) * ramp(z, .24, .34) * ramp(-z, -.66, -.50)
    radius = min(math.hypot(y + axle, z - AXLE_HEIGHT) for axle in AXLES.values())
    arch = ramp(abs(x), .742, .866) * ramp(radius, .328, .37)
    arch *= ramp(-radius, -.52, -.432) * ramp(z, .29, .43)
    return max(nose, tail, arch)


def clear_outer_arch(point):
    """Fair low pockets in the painted lip toward the measured arch ellipse."""
    x, y, z = point
    if abs(x) <= .755 or not .28 < z < .78:
        return point
    axle, forward = min(AXLES.items(), key=lambda entry: abs(y + entry[1]))
    along, rise = y + forward, z - AXLE_HEIGHT
    radius = math.hypot(along, rise)
    if not .33 < radius < .41:
        return point
    horizontal, crown = (.393, .369) if axle == "F" else (.388, .365)
    target = radius / math.hypot(along / horizontal, rise / crown)
    correction = min(.020, max(0, target - radius)) * ramp(abs(x), .755, .845)
    correction *= ramp(z, .28, .36)
    return point + Vector((0, along, rise)) * (correction / radius)


def fair_panels(body, rgb, normals):
    """Reduce small dents along the local painted surface while keeping seams and trim."""
    points, groups, group_for = [], {}, []
    for vertex in body.vertices:
        key = tuple(round(float(axis), 5) for axis in vertex.co)
        if key not in groups:
            groups[key] = len(points)
            points.append(vertex.co.copy())
        group_for.append(groups[key])
    corners = [set() for _ in points]
    paint = [True for _ in points]
    adjacent = [set() for _ in points]
    for face in body.polygons:
        face_groups = set()
        for loop_index in face.loop_indices:
            loop = body.loops[loop_index]
            group = group_for[loop.vertex_index]
            u, v = body.uv_layers.active.data[loop_index].uv
            corners[group].add(uv_key(u, 1 - v))
            paint[group] &= is_blue(*rgb(u, v))
            face_groups.add(group)
        for group in face_groups:
            adjacent[group].update(face_groups - {group})

    directions, weights = [], []
    for group, point in enumerate(points):
        # A position can be split into several UV islands without a physical crease.
        samples = sorted(corners[group])
        axis = sum((normals[key] for key in samples), Vector()) / max(1, len(samples))
        paint[group] &= bool(samples)
        weights.append(panel_weight(point) * ramp(axis.length, .973, .997) if paint[group] else 0)
        directions.append(axis.normalized())

    # Use neighbors on the same painted skin, with similar normals and within
    # one small body section. Moving only along the normal avoids tangential
    # shrinkage across unevenly sized triangles.
    near = []
    for i, neighbors in enumerate(adjacent):
        links = []
        if weights[i] > .001:
            for j in sorted(neighbors):
                distance = (points[i] - points[j]).length
                if paint[j] and directions[i].dot(directions[j]) > .93 and distance < .17:
                    links.append((j, 1 / max(.034, distance)))
        near.append(links)
    smoothed = points.copy()
    for _ in range(3):
        previous = smoothed.copy()
        for i, links in enumerate(near):
            if len(links) < 3:
                continue
            delta = sum(((previous[j] - previous[i]) * scale for j, scale in links), Vector())
            delta /= sum(scale for _, scale in links)
            normal = directions[i]
            offset = previous[i] - points[i] + normal * (normal.dot(delta) * weights[i] * .85)
            smoothed[i] = points[i] + offset * min(1, .011 / max(1e-8, offset.length))
    offsets = [(clear_outer_arch(point) if paint[i] else point) - points[i]
               for i, point in enumerate(smoothed)]
    side_offsets = [side_panel_offset(point) if paint[i] else 0 for i, point in enumerate(points)]
    side_fractions = [1.0 for _ in points]
    for i, displacement in enumerate(side_offsets):
        offsets[i].x += displacement
    # Keep narrow baked triangles where the fitted surface would flip a face.
    for _ in range(4):
        limited = set()
        for face in body.polygons:
            ids = [group_for[i] for i in face.vertices]
            if not any(offsets[i].length_squared for i in ids):
                continue
            a, b, c = [body.vertices[i].co for i in face.vertices]
            reference = (b - a).cross(c - a)
            moved = [point + offsets[i] for point, i in zip((a, b, c), ids)]
            current = (moved[1] - moved[0]).cross(moved[2] - moved[0])
            if current.dot(reference) < .20 * reference.length_squared:
                limited.update(ids)
        if not limited:
            break
        for group in limited:
            offsets[group] *= .5
            weights[group] *= .5
            side_fractions[group] *= .5
    for vertex, group in zip(body.vertices, group_for):
        vertex.co += offsets[group]
    for i, links in enumerate(near):
        aligned = [directions[j] for j, _ in links if directions[i].dot(directions[j]) > .95]
        if len(aligned) >= 3 and weights[i] > .01:
            tangent = sum([directions[i], *aligned], Vector()).normalized()
            for key in corners[i]:
                normals[key] = normals[key].lerp(tangent, .65 * weights[i]).normalized()
        if abs(side_offsets[i]) > .0001:
            # The broad door polygons interpolate across the stamping. Keep
            # their authored normals dominant to avoid jagged light bands.
            amount = side_fractions[i] * (.45 + .55 * ease(points[i].z, .74, .80))
            for key in corners[i]:
                normals[key] = side_panel_normal(points[i], normals[key], amount)


def is_blue(r, g, b):
    return b > max(r, g) * 1.48 and b - max(r, g) > .07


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

    def rgb(u, v):
        off = (min(height - 1, max(0, int(v * height))) * width +
               min(width - 1, max(0, int(u * width)))) * 4
        return pixels[off:off + 3]

    def blue_face(face, uv):
        u = sum(loop[uv].uv.x for loop in face.loops) / len(face.loops)
        v = sum(loop[uv].uv.y for loop in face.loops) / len(face.loops)
        return is_blue(*rgb(u, v))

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
    recess_walls(chassis.data)
    normals = source_normals()
    fair_panels(chassis.data, rgb, normals)
    fit_exterior(chassis, skyline=True)
    tire = material("tire_rubber", (.021, .023, .030), .04, .83)
    aluminum = material("rim_alloy", (.32, .36, .44), .63, .28)
    bronze = material("rim_bronze", (.55, .28, .088), .67, .28)
    brake = material("brake_steel", (.107, .119, .143), .67, .46)
    liner = material("wheelhouse_liner", (.013, .015, .018), 0, .94)
    for axle, z in AXLES.items():
        for corner, side in (("L", -1), ("R", 1)):
            name = axle + corner
            wheel(name, z, side, tire, aluminum, bronze, brake)
            wheel_liner(name, z, side, liner)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    write_normals(normals)
    print(f"Removed {removed_count} baked wheel polygons and {len(rejected)} degenerate faces")


prepare()

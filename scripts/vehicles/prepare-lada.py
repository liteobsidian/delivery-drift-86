"""Build the LADA 2107 wrap-ready GLB and the Neva Rally texture atlas.

Run from the checkout with Blender 4.0 or later:
    blender -b --factory-startup --python scripts/vehicles/prepare-lada.py

The atlas follows glTF's top-left image origin. Left side and top have the
nose on the left, right side has the nose on the right, and the front and
rear squares are upright when viewed from outside. The bottom is unlettered.
The bodypaint primitive gets new vertices/indices for UV seams. The original
wheel nodes and materials are retained, with clearance at the painted lips,
arch trim and adjoining undertray.
"""

import json
import math
import struct
import tempfile
import zlib
from pathlib import Path

import bpy
import numpy as np


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/assets/vehicles2/vaz2107turbo.glb"
MODEL = ROOT / "src/assets/vehicles2/vaz2107-rig.glb"
WRAP = ROOT / "src/assets/vehicle-liveries/lada-neva-rally.webp"
WIDTH, HEIGHT = 1536, 1280
PANELS = {
    "left": (42, 62, 988, 278), "front": (1092, 62, 402, 278),
    "right": (42, 432, 988, 278), "rear": (1092, 432, 402, 278),
    "top": (42, 802, 988, 400), "bottom": (1092, 802, 402, 400),
}
FORMATS = {5123: "H", 5125: "I", 5126: "f"}
COMPONENTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}


def load_glb(path):
    raw = path.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", raw)
    assert (magic, version, length) == (b"glTF", 2, len(raw))
    json_size, json_type = struct.unpack_from("<I4s", raw, 12)
    bin_size, bin_type = struct.unpack_from("<I4s", raw, 20 + json_size)
    assert (json_type, bin_type) == (b"JSON", b"BIN\0")
    return json.loads(raw[20:20 + json_size]), bytearray(raw[28 + json_size:28 + json_size + bin_size])


def read_accessor(gltf, binary, index):
    accessor = gltf["accessors"][index]
    view = gltf["bufferViews"][accessor["bufferView"]]
    codec = struct.Struct("<" + FORMATS[accessor["componentType"]] * COMPONENTS[accessor["type"]])
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    stride = view.get("byteStride", codec.size)
    return [codec.unpack_from(binary, start + i * stride) for i in range(accessor["count"])]


def append_accessor(gltf, binary, values, component_type, kind, target):
    binary.extend(b"\0" * (-len(binary) % 4))
    offset = len(binary)
    codec = struct.Struct("<" + FORMATS[component_type] * COMPONENTS[kind])
    binary.extend(b"".join(codec.pack(*value) for value in values))
    views = gltf["bufferViews"]
    views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(binary) - offset, "target": target})
    accessors = gltf["accessors"]
    entry = {"bufferView": len(views) - 1, "componentType": component_type, "count": len(values), "type": kind}
    if kind == "VEC3" and target == 34962:
        entry.update(min=list(map(min, zip(*values))), max=list(map(max, zip(*values))))
    accessors.append(entry)
    return len(accessors) - 1



def smoothstep(start, end, values):
    band = np.clip((values - start) / (end - start), 0, 1)
    return band ** 2 * (3 - 2 * band)


def fair_wheel_openings(positions):
    # The factory wheel has a 294 mm radius and its front pivot steers by
    # ±0.45 radians. Keep the low-poly arch bands and fair their inner edge.
    adjusted = positions.copy()
    x, y, z = positions.T
    width = np.abs(x)
    length = z + 1.468
    height = y - .294
    opening = np.hypot(length / .332, height / .317)
    move = np.zeros(len(x))
    active = (.44 < opening) & (opening < 1.016)
    move[active] = .94 * (1.016 - opening[active]) / opening[active]
    move *= smoothstep(.44, .600, opening)
    move *= smoothstep(.550, .710, width) * smoothstep(.181, .231, y)
    adjusted[:, 1] += height * move
    adjusted[:, 2] += length * move

    # At full lock the inner front tread also reaches the flat undertray.
    # Taper the relief back into the outer lip and original sill.
    inner = 1 - smoothstep(.633, .704, width)
    inner *= 1 - smoothstep(.401, .529, np.abs(length))
    inner *= 1 - smoothstep(.577, .710, y)
    adjusted[:, 0] -= np.sign(x) * np.maximum(0, width - .507) * .94 * inner
    return adjusted


def split_at_plane(vertices, plane, limit):
    """Split one convex polygon into the two half-spaces of a cut plane."""
    values = [np.dot(vertex[1][:3], plane) - limit for vertex in vertices]
    inside, outside = [], []
    for index, vertex in enumerate(vertices):
        previous = vertices[index - 1]
        previous_distance, distance = values[index - 1], values[index]
        if (previous_distance < 0 < distance) or (distance < 0 < previous_distance):
            crossing = previous_distance / (previous_distance - distance)
            corner = (None, previous[1] + crossing * (vertex[1] - previous[1]))
            inside.append(corner)
            outside.append(corner)
        if distance <= 0:
            inside.append(vertex)
        if distance >= 0:
            outside.append(vertex)
    return inside, outside



def outside_volume(polygon, planes):
    """Return original or trimmed pieces outside a convex wheel volume."""
    inside = polygon
    retained = []
    for plane, limit in planes:
        inside, outside = split_at_plane(inside, plane, limit)
        if len(inside) < 3:
            return [polygon]
        if len(outside) >= 3:
            retained.append(outside)
    return retained


def cut_rear_wheelhouses(positions, normals, faces, uvs=None):
    """Remove only the body inside the two static rear tire envelopes."""
    attributes = [positions, normals]
    if uvs is not None:
        attributes.append(uvs)
    packed = np.concatenate(attributes, axis=1)
    vertices = list(packed)
    triangles = []
    height, axle, radius, inner = .294, .945, .306, .653
    # The rear tire has a 294 mm radius and its inner edge is at x=667 mm.
    # A circumscribed 16-sided cut leaves clearance at its rounded tread.
    sections = []
    for i in range(16):
        angle = math.tau * i / 16
        vertical, lengthwise = math.cos(angle), math.sin(angle)
        sections.append(((0, vertical, lengthwise), radius + height * vertical + axle * lengthwise))

    for face in faces:
        points = packed[face, :3]
        low, high = points.min(axis=0), points.max(axis=0)
        if (low[1] >= height + radius or high[1] <= height - radius
                or low[2] >= axle + radius or high[2] <= axle - radius):
            triangles.append(tuple(face))
            continue
        polygons = [[(int(index), packed[index]) for index in face]]
        for side, edge in ((-1, -low[0]), (1, high[0])):
            if edge > inner:
                planes = (((-side, 0, 0), -inner), *sections)
                polygons = [part for polygon in polygons for part in outside_volume(polygon, planes)]

        for polygon in polygons:
            indices = []
            for index, corner in polygon:
                if index is None:
                    corner = corner.copy()
                    corner[3:6] /= np.linalg.norm(corner[3:6])
                    index = len(vertices)
                    vertices.append(corner)
                indices.append(index)
            triangles.extend((indices[0], indices[i], indices[i + 1])
                             for i in range(1, len(indices) - 1))

    return np.asarray(vertices), np.asarray(triangles)



def add_uvs():
    gltf, binary = load_glb(SOURCE)
    paint = next(index for index, material in enumerate(gltf["materials"]) if material.get("name") == "bodypaint")
    candidates = [p for mesh in gltf["meshes"] for p in mesh["primitives"] if p.get("material") == paint]
    assert len(candidates) == 1, "Expected one LADA bodypaint primitive"
    primitive = candidates[0]
    attributes = primitive["attributes"]
    assert set(attributes) == {"POSITION", "NORMAL"}
    positions = np.array(read_accessor(gltf, binary, attributes["POSITION"]))
    faired_positions = fair_wheel_openings(positions)
    normals = np.array(read_accessor(gltf, binary, attributes["NORMAL"]))
    indices = np.array(read_accessor(gltf, binary, primitive["indices"]))[:, 0].reshape(-1, 3)
    points = positions[indices]
    face_normals = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
    # Smooth vertex normals make the chart assignment more stable along fine
    # bevels; retain the triangle normal for hard panel-facing decisions.
    authored_normals = normals[indices].mean(axis=1)
    length = np.linalg.norm(face_normals, axis=1)
    face_normals = np.where((length > 1e-8)[:, None], face_normals / np.maximum(length[:, None], 1e-8), authored_normals)
    direction = face_normals * 0.74 + authored_normals * 0.26
    dominant = np.argmax(abs(direction) * np.array([1.0, 1.06, 1.0]), axis=1)
    bounds = positions.min(axis=0), positions.max(axis=0)

    def chart_uv(index, chart):
        x, y, z = (positions[index] - bounds[0]) / (bounds[1] - bounds[0])
        horizontal, vertical = {
            "left": (z, 1 - y), "right": (1 - z, 1 - y),
            "top": (z, 1 - x), "bottom": (z, x),
            "front": (1 - x, 1 - y), "rear": (x, 1 - y),
        }[chart]
        left, top, width, height = PANELS[chart]
        return (left + horizontal * width) / WIDTH, (top + vertical * height) / HEIGHT

    vertex_ids = {}
    new_positions, new_normals, uvs, new_indices = [], [], [], []
    chart_names = (("left", "right"), ("bottom", "top"), ("front", "rear"))
    for row, face in enumerate(indices):
        axis = dominant[row]
        chart = chart_names[axis][int(direction[row, axis] > 0)]
        for index in face:
            key = (index, chart)
            if key not in vertex_ids:
                vertex_ids[key] = len(uvs)
                new_positions.append(faired_positions[index])
                new_normals.append(normals[index])
                uvs.append(chart_uv(index, chart))
            new_indices.append((vertex_ids[key],))

    vertices, faces = cut_rear_wheelhouses(
        new_positions, new_normals, np.asarray(new_indices).reshape(-1, 3), uvs)
    attributes["POSITION"] = append_accessor(gltf, binary, vertices[:, :3], 5126, "VEC3", 34962)
    attributes["NORMAL"] = append_accessor(gltf, binary, vertices[:, 3:6], 5126, "VEC3", 34962)
    attributes["TEXCOORD_0"] = append_accessor(gltf, binary, vertices[:, 6:], 5126, "VEC2", 34962)
    component = 5123 if len(vertices) <= 65535 else 5125
    primitive["indices"] = append_accessor(
        gltf, binary, faces.reshape(-1, 1), component, "SCALAR", 34963)
    for mesh in gltf["meshes"]:
        for part in mesh["primitives"]:
            material = gltf["materials"][part["material"]]["name"]
            if material not in ("WHEEL_ARCHES", "BLACK_PLASTIC_and_bottom"):
                continue
            original = np.array(read_accessor(gltf, binary, part["attributes"]["POSITION"]))
            adjusted = fair_wheel_openings(original)
            part_normals = np.array(read_accessor(gltf, binary, part["attributes"]["NORMAL"]))
            part_faces = np.array(read_accessor(gltf, binary, part["indices"])).reshape(-1, 3)
            vertices, faces = cut_rear_wheelhouses(adjusted, part_normals, part_faces)
            part["attributes"]["POSITION"] = append_accessor(
                gltf, binary, vertices[:, :3], 5126, "VEC3", 34962)
            if len(vertices) != len(original) or not np.array_equal(faces, part_faces):
                part["attributes"]["NORMAL"] = append_accessor(
                    gltf, binary, vertices[:, 3:6], 5126, "VEC3", 34962)
                component = 5123 if len(vertices) <= 65535 else 5125
                part["indices"] = append_accessor(
                    gltf, binary, faces.reshape(-1, 1), component, "SCALAR", 34963)
    binary.extend(b"\0" * (-len(binary) % 4))
    gltf["buffers"][0]["byteLength"] = len(binary)
    metadata = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    metadata += b" " * (-len(metadata) % 4)
    MODEL.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(metadata) + len(binary))
                      + struct.pack("<I4s", len(metadata), b"JSON") + metadata
                      + struct.pack("<I4s", len(binary), b"BIN\0") + binary)
    print(f"{MODEL.name}: {len(indices):,} paint triangles, {len(positions):,} → {len(uvs):,} paint vertices")


NAVY = (17, 33, 64)
MIDNIGHT = (11, 25, 50)
COBALT = (31, 65, 118)
TEAL = (16, 167, 170)
ICE = (109, 243, 240)
AMBER = (255, 164, 40)
SUN = (255, 207, 79)
WHITE = (244, 246, 232)
SUPERSAMPLE = 2
FONT = {
    "0": "0e11131519110e", "7": "1f010204080808", "A": "0e11111f111111",
    "B": "1e11111e11111e", "C": "0f10101010100f", "D": "1e11111111111e",
    "E": "1f10101e10101f", "G": "0f10101711110f", "H": "1111111f111111",
    "I": "1f04040404041f", "K": "11121418141211", "L": "1010101010101f",
    "M": "111b1515111111", "N": "11191915131311", "O": "0e11111111110e",
    "R": "1e11111e141211", "T": "1f040404040404", "U": "1111111111110e",
    "V": "11111111110a04", "Y": "11110a04040404", " ": "00000000000000",
}


def draw_atlas():
    canvas = np.empty((HEIGHT * SUPERSAMPLE, WIDTH * SUPERSAMPLE, 3), dtype=np.uint8)
    canvas[:] = NAVY

    def polygon(points, color):
        x_min = max(0, math.floor(min(x for x, _ in points) * SUPERSAMPLE))
        y_min = max(0, math.floor(min(y for _, y in points) * SUPERSAMPLE))
        x_max = min(canvas.shape[1], math.ceil(max(x for x, _ in points) * SUPERSAMPLE))
        y_max = min(canvas.shape[0], math.ceil(max(y for _, y in points) * SUPERSAMPLE))
        x = (np.arange(x_min, x_max)[None, :] + 0.5) / SUPERSAMPLE
        y = (np.arange(y_min, y_max)[:, None] + 0.5) / SUPERSAMPLE
        mask = np.zeros((y_max - y_min, x_max - x_min), dtype=bool)
        for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]):
            if y1 != y2:
                mask ^= ((y1 > y) != (y2 > y)) & (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)
        canvas[y_min:y_max, x_min:x_max][mask] = color

    def panel_poly(panel, fractions, color):
        x, y, w, h = PANELS[panel]
        polygon([(x + u * w, y + v * h) for u, v in fractions], color)

    def label(panel, u, v, value, scale, color, skew=0.0):
        x, y, width, height = PANELS[panel]
        x, y = x + u * width, y + v * height
        for letter in value:
            for row, pattern in enumerate(bytes.fromhex(FONT[letter])):
                for col in range(5):
                    if pattern & (1 << (4 - col)):
                        dx, dy = x + col * scale, y + row * scale
                        s = (7 - row) * skew
                        polygon([(dx + s, dy), (dx + scale + s, dy),
                                 (dx + scale + s - skew, dy + scale), (dx + s - skew, dy + scale)], color)
            x += 6 * scale

    for panel in ("left", "right"):
        # A low rocker band, two large body sweeps, a door plate and a contrasting pinstripe.
        if panel == "left":
            polarize = lambda vertices: vertices
            plate_at = .336
        else:
            polarize = lambda vertices: [(1 - u, v) for u, v in vertices]
            plate_at = .475
        panel_poly(panel, polarize([(0, .73), (.25, .79), (.61, .8), (.85, .54), (1, .53), (1, 1.04), (0, 1.04)]), MIDNIGHT)
        panel_poly(panel, polarize([(0, .57), (.28, .55), (.51, .62), (.635, .39), (.86, .32), (1, .43),
                                     (1, .63), (.87, .55), (.65, .71), (.5, .82), (.26, .72), (0, .72)]), COBALT)
        panel_poly(panel, polarize([(0, .62), (.33, .62), (.55, .7), (.63, .49), (.88, .43), (1, .5),
                                     (1, .545), (.88, .5), (.66, .57), (.57, .81), (.32, .67), (0, .663)]), TEAL)
        panel_poly(panel, polarize([(.05, .69), (.33, .65), (.54, .69), (.65, .41), (.87, .36), (1, .435),
                                     (1, .465), (.88, .41), (.668, .480), (.55, .744), (.33, .696), (.05, .727)]), AMBER)
        panel_poly(panel, [(plate_at, .392), (plate_at + .190, .392), (plate_at + .168, .701),
                           (plate_at - .020, .701)], MIDNIGHT)
        panel_poly(panel, [(plate_at + .007, .414), (plate_at + .176, .414), (plate_at + .157, .68),
                           (plate_at - .012, .68)], WHITE)
        def digit(points, color=NAVY):
            panel_poly(panel, [(plate_at + u, v) for u, v in points], color)

        digit([(.030,.497),(.042,.478),(.071,.478),(.080,.500),(.064,.612),(.052,.628),(.024,.628),(.015,.608)])
        digit([(.043,.509),(.063,.509),(.050,.598),(.031,.598)], WHITE)
        digit([(.093,.478),(.145,.478),(.141,.508),(.097,.628),(.079,.628),(.124,.508),(.089,.508)])
        for i in range(3):
            notch = .31 + .019 * i
            panel_poly(panel, polarize([(notch, .745), (notch + .01, .745), (notch, .795), (notch - .01, .795)]), SUN)

    # Center details avoid the edge bevels shared with upright panels.
    panel_poly("top", [(.015, .30), (.33, .29), (.43, .23), (.87, .26), (.98, .39), (.98, .6),
                       (.86, .73), (.43, .77), (.34, .71), (.015, .69)], COBALT)
    panel_poly("top", [(.025, .38), (.35, .39), (.42, .32), (.83, .30), (.97, .44), (.97, .56),
                       (.83, .7), (.42, .67), (.35, .61), (.025, .62)], TEAL)
    panel_poly("top", [(.026, .429), (.34, .426), (.54, .345), (.85, .38), (.968, .462), (.968, .54),
                       (.85, .62), (.54, .655), (.34, .575), (.026, .57)], AMBER)
    panel_poly("top", [(.08, .463), (.34, .463), (.55, .375), (.85, .415), (.968, .487), (.968, .514),
                       (.85, .58), (.55, .625), (.34, .536), (.08, .537)], MIDNIGHT)
    panel_poly("top", [(.444, .337), (.626, .337), (.613, .625), (.431, .625)], MIDNIGHT)
    panel_poly("top", [(.458, .36), (.612, .36), (.599, .601), (.446, .601)], WHITE)
    label("top", .480, .392, "07", 9.0, NAVY, .9)
    label("top", .072, .482, "NEVA RALLY", 2.0, WHITE, .25)
    label("top", .774, .478, "TURBO", 2.5, ICE, .28)

    for panel in ("front", "rear"):
        panel_poly(panel, [(.06, .62), (.37, .55), (.65, .55), (.94, .62), (.94, .8),
                          (.63, .73), (.37, .73), (.06, .8)], COBALT)
        panel_poly(panel, [(.09, .64), (.39, .59), (.61, .59), (.91, .64), (.91, .685),
                          (.61, .63), (.39, .63), (.09, .685)], AMBER)
    label("rear", .355, .449, "NEVA RALLY", 2.1, WHITE, .22)
    label("front", .433, .445, "NEVA", 2.3, WHITE, .22)

    pixels = canvas.reshape(HEIGHT, SUPERSAMPLE, WIDTH, SUPERSAMPLE, 3).mean(axis=(1, 3)).astype(np.uint8)
    return pixels


def write_webp(pixels):
    def png_chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    png = (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">IIBBBBB", WIDTH, HEIGHT, 8, 2, 0, 0, 0))
           + png_chunk(b"IDAT", zlib.compress(b"".join(b"\0" + row.tobytes() for row in pixels)))
           + png_chunk(b"IEND", b""))
    WRAP.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        raster = Path(work) / "rally.png"
        raster.write_bytes(png)
        image = bpy.data.images.load(str(raster), check_existing=False)
        assert tuple(image.size) == (WIDTH, HEIGHT)
        scene = bpy.context.scene
        scene.view_settings.view_transform = "Standard"
        scene.render.image_settings.file_format = "WEBP"
        scene.render.image_settings.quality = 94
        image.save_render(str(WRAP), scene=scene)
    print(f"{WRAP.name}: {WIDTH}×{HEIGHT} sRGB rally artwork")


if __name__ == "__main__":
    add_uvs()
    write_webp(draw_atlas())

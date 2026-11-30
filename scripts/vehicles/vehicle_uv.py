"""UV0 extraction, rasterization, and chart padding for vehicle art."""

import io
import json
import struct

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def load_source(path, *, rig=False):
    raw = path.read_bytes()
    magic, version, byte_length, json_length, kind = struct.unpack_from("<5I", raw)
    if (magic, version, byte_length, kind) != (0x46546C67, 2, len(raw), 0x4E4F534A):
        raise ValueError("Invalid glTF 2.0 vehicle source")
    gltf = json.loads(raw[20:20 + json_length])
    binary = memoryview(raw)[28 + json_length:]

    def accessor(index, dtype, columns):
        item = gltf["accessors"][index]
        view = gltf["bufferViews"][item["bufferView"]]
        if "byteStride" in view:
            raise ValueError("Interleaved source geometry requires a new audit")
        offset = view.get("byteOffset", 0) + item.get("byteOffset", 0)
        return np.frombuffer(binary, dtype=dtype, count=item["count"] * columns, offset=offset).reshape(-1, columns)

    if rig:
        node = next(node for node in gltf["nodes"] if node["name"] == "chassis")
        if node.keys() & {"matrix", "translation", "rotation", "scale"}:
            raise ValueError(f"{path.name}: apply chassis transforms before exporting")
        mesh = gltf["meshes"][node["mesh"]]
    else:
        (mesh,) = gltf["meshes"]
    (primitive,) = mesh["primitives"]
    attributes = primitive["attributes"]
    index = primitive["indices"]
    component = gltf["accessors"][index]["componentType"]
    faces = accessor(index, {5123: "<u2", 5125: "<u4"}[component], 1).reshape(-1, 3)
    position = accessor(attributes["POSITION"], "<f4", 3)
    normal = accessor(attributes["NORMAL"], "<f4", 3)
    if not rig:
        # Convert the audited +90° sources into +Y up and -Z forward.
        position = position[:, [2, 1, 0]] * [1, 1, -1]
        normal = normal[:, [2, 1, 0]] * [1, 1, -1]
    uv = accessor(attributes["TEXCOORD_0"], "<f4", 2)
    material = gltf["materials"][primitive["material"]]["pbrMetallicRoughness"]
    image = gltf["images"][gltf["textures"][material["baseColorTexture"]["index"]]["source"]]
    image_view = gltf["bufferViews"][image["bufferView"]]
    offset = image_view.get("byteOffset", 0)
    factory = Image.open(io.BytesIO(binary[offset:offset + image_view["byteLength"]])).convert("RGB")
    return faces, position, normal, uv, factory


def rasterize_uv(faces, position, normal, uv, width, height):
    positions = np.zeros((height, width, 3), dtype=np.float32)
    normals = np.zeros_like(positions)
    valid = np.zeros((height, width), dtype=bool)
    pixels = uv * [width, height] - .5
    for face in faces:
        points = pixels[face]
        lo = np.maximum(0, np.ceil(points.min(axis=0)).astype(int))
        hi = np.minimum([width - 1, height - 1], np.floor(points.max(axis=0)).astype(int))
        if (hi < lo).any():
            continue
        a, b = points[1:] - points[0]
        determinant = a[0] * b[1] - a[1] * b[0]
        if abs(determinant) < 1e-10:
            continue
        y, x = np.mgrid[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        dx, dy = x - points[0, 0], y - points[0, 1]
        u = (dx * b[1] - dy * b[0]) / determinant
        v = (a[0] * dy - a[1] * dx) / determinant
        inside = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6)
        weights = np.stack((1 - u - v, u, v), axis=-1)[inside]
        y, x = y[inside], x[inside]
        positions[y, x] = weights @ position[face]
        normals[y, x] = weights @ normal[face]
        valid[y, x] = True
    return positions, normals, valid


def edge_padding(valid, pixels=7):
    """Find an occupied texel for unused seam padding without touching any valid texel."""
    height, width = valid.shape
    atlas_indices = np.arange(height * width, dtype=np.int32).reshape(valid.shape)
    previous = np.where(valid, atlas_indices, -1)
    offsets = [(0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)]
    for _ in range(pixels):
        padded = previous.copy()
        for dy, dx in offsets:
            y0, x0 = max(0, dy), max(0, dx)
            y1, x1 = min(height, height + dy), min(width, width + dx)
            target = padded[y0:y1, x0:x1]
            source = previous[y0 - dy:y1 - dy, x0 - dx:x1 - dx]
            np.copyto(target, source, where=(target < 0) & (source >= 0))
        previous = padded
    return previous


def canvas_draw(size):
    image = Image.new("RGBA", size)
    draw = ImageDraw.Draw(image)
    w, h = size

    def point(x, y):
        return round(x * w), round(y * h)

    def polygon(color, points):
        draw.polygon([point(*p) for p in points], fill=color)

    def ellipse(color, x0, y0, x1, y1):
        draw.ellipse([point(x0, y0), point(x1, y1)], fill=color)

    def label(value, x, y, color, size):
        draw.text(point(x, y), value, fill=color, font=ImageFont.truetype(FONT, size), anchor="mm")

    return image, polygon, ellipse, label


def pad_chart_edges(positions, normals, valid, margin=6):
    """Extend samples around UV islands so mipmaps/filtering do not show triangle cracks."""
    for _ in range(margin):
        current = valid.copy()
        for dy, dx in ((0, -1), (0, 1), (-1, 0), (1, 0)):
            from_y, to_y = (slice(1, None), slice(None, -1)) if dy < 0 else (
                (slice(None, -1), slice(1, None)) if dy > 0 else (slice(None), slice(None)))
            from_x, to_x = (slice(1, None), slice(None, -1)) if dx < 0 else (
                (slice(None, -1), slice(1, None)) if dx > 0 else (slice(None), slice(None)))
            source, target = (from_y, from_x), (to_y, to_x)
            fill = current[source] & ~valid[target]
            positions[target][fill] = positions[source][fill]
            normals[target][fill] = normals[source][fill]
            valid[target][fill] = True

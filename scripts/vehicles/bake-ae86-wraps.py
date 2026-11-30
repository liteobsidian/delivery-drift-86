"""Bake the three AE86 reward wraps into the factory model's UV0.

Run with Python 3, NumPy, Pillow (WebP enabled), and DejaVu Sans installed:
    python3 scripts/vehicles/bake-ae86-wraps.py

The model stays untouched. The paint mask is linear grayscale and the decals
use sRGB RGB and straight alpha. Both follow the glTF UV0 top-left convention.
Write display previews for Blender with the optional --preview-atlases path.
"""

import argparse
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


PROJECT = Path(__file__).resolve().parents[2]
MODEL = PROJECT / "src/assets/vehicles2/ae86.glb"
OUTPUT = PROJECT / "src/assets/vehicle-liveries"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SIDE_SIZE = (1440, 480)
TOP_SIZE = (1440, 690)
STYLES = {
    "amber-port": ("#f3a648", "#812f20", "#f15b37", "#ffe2a0", "PORT RUN", "86"),
    "pier-neon": ("#45d3c7", "#11394e", "#107b90", "#e4ffb1", "PIER NEON", "24"),
    "midnight-pearl": ("#b48cff", "#1c1944", "#593691", "#ffdef6", "MIDNIGHT", "07"),
}


def load_source():
    raw = MODEL.read_bytes()
    magic, version, byte_length, json_length, kind = struct.unpack_from("<5I", raw)
    if (magic, version, byte_length, kind) != (0x46546C67, 2, len(raw), 0x4E4F534A):
        raise ValueError("Invalid audited AE86 GLB")
    gltf = json.loads(raw[20:20 + json_length])
    binary = memoryview(raw)[28 + json_length:]

    def accessor(index, dtype, columns):
        item = gltf["accessors"][index]
        view = gltf["bufferViews"][item["bufferView"]]
        if "byteStride" in view:
            raise ValueError("Interleaved source geometry requires a new audit")
        offset = view.get("byteOffset", 0) + item.get("byteOffset", 0)
        return np.frombuffer(binary, dtype=dtype, count=item["count"] * columns, offset=offset).reshape(-1, columns)

    (mesh,) = gltf["meshes"]
    (primitive,) = mesh["primitives"]
    attributes = primitive["attributes"]
    index = primitive["indices"]
    component = gltf["accessors"][index]["componentType"]
    faces = accessor(index, {5123: "<u2", 5125: "<u4"}[component], 1).reshape(-1, 3)
    # Match the game's +90° yaw. Chassis coordinates are +Y up, -Z forward.
    position = accessor(attributes["POSITION"], "<f4", 3)[:, [2, 1, 0]] * [1, 1, -1]
    normal = accessor(attributes["NORMAL"], "<f4", 3)[:, [2, 1, 0]] * [1, 1, -1]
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


def factory_paint(factory, position, normal, valid):
    rgb = np.asarray(factory, dtype=np.float32) / 255
    low, high = rgb.min(axis=2), rgb.max(axis=2)
    near_white = np.clip((low - .72) / .12, 0, 1) * np.clip((.19 - (high - low)) / .07, 0, 1)
    _, y, z = position.transpose(2, 0, 1)
    _, up, along = normal.transpose(2, 0, 1)
    # Exclude lower panda cladding, near-vertical lamp fascias and cabin glass.
    # Creamy stock paint is much brighter than the black hood, wheels, and trim.
    body_height = np.clip((y + .045) / .021, 0, 1)
    fascia = np.clip((.481 - abs(z)) / .040, 0, 1)
    fascia = np.maximum(fascia, np.clip((up - .35) / .25, 0, 1) * (y > .015))
    cabin = (y > .042) & (y < .138) & (z > -.22) & (z < .28)
    window = cabin & (up < .43) & (abs(along) > .27) & (low < .85)
    return near_white * body_height * fascia * ~window * valid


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


def side_art(style, right):
    image, draw_polygon, draw_ellipse, label = canvas_draw(SIDE_SIZE)
    _, ink, accent, light, title, number = STYLES[style]

    def panel(color, points):
        draw_polygon(color, [(1 - x if right else x, y) for x, y in points])

    def oval(color, x0, y0, x1, y1):
        draw_ellipse(color, 1 - x1 if right else x0, y0, 1 - x0 if right else x1, y1)

    def text(value, x, y, color, size):
        label(value, 1 - x if right else x, y, color, size)

    if style == "amber-port":
        panel(ink, [(.41,.44),(.66,.38),(.80,.41),(.97,.51),(.97,.64),(.65,.67),(.29,.64)])
        oval(accent, .66, .35, .85, .65)
        panel(light, [(.67,.437),(.845,.437),(.846,.455),(.66,.455)])
        panel(ink, [(.62,.532),(.89,.528),(.92,.56),(.65,.56)])
        panel(light, [(.095,.58),(.25,.55),(.39,.454),(.46,.456),(.36,.536),(.24,.576),(.08,.607)])
        panel(light, [(.378,.394),(.514,.391),(.501,.514),(.365,.514)])
        text(number, .438, .46, ink, 54)
        text(title, .735, .493, light, 20)
    elif style == "pier-neon":
        panel(ink, [(.10,.52),(.32,.43),(.79,.431),(.94,.49),(.94,.595),(.74,.568),(.34,.61),(.10,.61)])
        panel(accent, [(.11,.54),(.29,.46),(.37,.46),(.37,.485),(.23,.532),(.11,.568)])
        for col in range(7):
            for row in range(2):
                x, y = .620 + col * .032, .471 + row * .047
                if (col + row) % 2 == 0:
                    panel(light, [(x,y),(x+.032,y),(x+.032,y+.047),(x,y+.047)])
        panel(light, [(.387,.397),(.544,.397),(.544,.526),(.387,.526)])
        panel(ink, [(.394,.410),(.536,.410),(.536,.514),(.394,.514)])
        text(number, .465, .463, light, 54)
        text(title, .714, .437, light, 20)
    else:
        panel(ink, [(.05,.46),(.25,.414),(.44,.442),(.68,.393),(.96,.462),(.94,.60),(.80,.57),(.57,.64),(.34,.558),(.105,.606)])
        panel(accent, [(.08,.483),(.19,.449),(.28,.467),(.43,.58),(.31,.563),(.195,.491),(.075,.552)])
        panel(light, [(.384,.46),(.468,.378),(.552,.46),(.468,.545)])
        panel(ink, [(.399,.46),(.468,.395),(.536,.46),(.468,.527)])
        text(number, .466, .462, light, 51)
        for x,y,spread in [(.65,.44,.014),(.79,.495,.019),(.855,.447,.011),(.727,.465,.008)]:
            panel(light, [(x-spread,y),(x-.003,y-.005),(x,y-.025),(x+.003,y-.005),
                          (x+spread,y),(x+.003,y+.005),(x,y+.025),(x-.003,y+.005)])
        text(title, .733, .499, light, 21)
    return np.asarray(image)


def top_art(style):
    image, panel, oval, label = canvas_draw(TOP_SIZE)
    _, ink, accent, light, title, number = STYLES[style]
    if style == "amber-port":
        panel(ink, [(.41,.17),(.65,.12),(.72,.40),(.67,.78),(.48,.82),(.411,.64)])
        oval(accent, .44,.23,.665,.75)
        panel(light, [(.472,.35),(.631,.35),(.631,.39),(.463,.39)])
        panel(ink, [(.434,.555),(.671,.555),(.658,.612),(.445,.612)])
        label(number,.546,.471,light,106)
        label(title,.548,.585,light,23)
        panel(accent, [(.810,.35),(.88,.325),(.96,.47),(.96,.61),(.866,.607)])
    elif style == "pier-neon":
        panel(ink, [(.42,.18),(.69,.18),(.69,.82),(.42,.82)])
        for col in range(4):
            for row in range(4):
                x, y = .448+.056*col, .27+.104*row
                if (col + row) % 2 == 0:
                    panel(accent, [(x,y),(x+.056,y),(x+.056,y+.104),(x,y+.104)])
        panel(light, [(.484,.358),(.618,.358),(.618,.643),(.484,.643)])
        label(number,.551,.5,ink,96)
        label(title,.557,.751,light,24)
        panel(ink, [(.812,.30),(.945,.3),(.945,.695),(.812,.695)])
        panel(light, [(.831,.405),(.926,.405),(.926,.495),(.891,.495),(.891,.596),(.863,.596),(.863,.495),(.831,.495)])
    else:
        panel(ink, [(.405,.50),(.548,.12),(.714,.50),(.547,.87)])
        oval(light,.475,.31,.617,.66)
        oval(ink,.515,.257,.635,.613)
        for x,y in [(.548,.20),(.58,.42),(.64,.48),(.505,.68)]:
            panel(accent, [(x-.017,y),(x-.003,y-.009),(x,y-.026),(x+.003,y-.009),
                           (x+.017,y),(x+.003,y+.009),(x,y+.026),(x-.003,y+.009)])
        label(title,.546,.737,light,23)
        panel(ink, [(.826,.5),(.884,.32),(.943,.5),(.884,.68)])
        label(number,.884,.5,light,40)
    return np.asarray(image)


def bake_wrap(style, position, normal, mask):
    x, y, z = position.transpose(2, 0, 1)
    nx, ny, _ = normal.transpose(2, 0, 1)
    length = np.clip(z + .5, 0, 1)
    height = np.clip(.5 - y / .349671, 0, 1)
    cross = np.clip(.5 - x / .484289, 0, 1)
    w, h = SIDE_SIZE
    side_left = side_art(style, False)[(height * (h - 1)).astype(int), (length * (w - 1)).astype(int)]
    side_right = side_art(style, True)[(height * (h - 1)).astype(int), ((1 - length) * (w - 1)).astype(int)]
    side = np.where((nx > 0)[..., None], side_right, side_left)
    w, h = TOP_SIZE
    top = top_art(style)[(cross * (h - 1)).astype(int), (length * (w - 1)).astype(int)]
    side_alpha = side[..., 3] * np.clip((abs(nx) - .42) / .29, 0, 1)
    top_alpha = top[..., 3] * np.clip((ny - .43) / .26, 0, 1)
    result = np.where((top_alpha > side_alpha)[..., None], top, side)
    result[..., 3] = np.round(np.maximum(top_alpha, side_alpha) * mask).astype(np.uint8)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    parser.add_argument("--preview-atlases", type=Path, help="write flattened textures for Blender inspection")
    args = parser.parse_args()
    faces, positions, normals, uv, factory = load_source()
    position, normal, valid = rasterize_uv(faces, positions, normals, uv, *factory.size)
    mask = factory_paint(factory, position, normal, valid)
    indices = edge_padding(valid)
    padded = (indices >= 0) & ~valid
    mask_u8 = np.round(mask * 255).astype(np.uint8)
    mask_u8[padded] = mask_u8.ravel()[indices[padded]]
    args.out.mkdir(parents=True, exist_ok=True)
    saved_mask = args.out / "ae86-paint-mask.webp"
    Image.fromarray(mask_u8, "L").save(saved_mask, lossless=True, method=5)
    if args.preview_atlases:
        args.preview_atlases.mkdir(parents=True, exist_ok=True)
    for style, (color, *_) in STYLES.items():
        wrap = bake_wrap(style, position, normal, mask)
        assert np.all(wrap[..., 3][valid & (mask == 0)] == 0)
        wrap[padded] = wrap.reshape(-1, 4)[indices[padded]]
        filename = args.out / f"ae86-{style}.webp"
        Image.fromarray(wrap, "RGBA").save(filename, lossless=True, method=5)
        print(f"{filename.name}: {filename.stat().st_size:,} bytes")
        if args.preview_atlases:
            # Flatten a display preview. The runtime keeps the mask/live tint and decal separate.
            body = Image.new("RGB", factory.size, color)
            preview = Image.composite(body, factory, Image.fromarray(mask_u8, "L")).convert("RGBA")
            preview.alpha_composite(Image.fromarray(wrap, "RGBA"))
            preview.save(args.preview_atlases / f"{style}.png")
    print(f"{saved_mask.name}: {np.count_nonzero(mask):,} painted and {padded.sum():,} padded UV texels")


if __name__ == "__main__":
    main()

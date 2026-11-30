"""Bake original designs into the Skyline's existing, preserved glTF UV0."""
import argparse
import io
import json
import re
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
MODEL = PROJECT / "src/assets/vehicles2/r34.glb"
ART = PROJECT / "src/assets/vehicle-liveries"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SIDE_W, SIDE_H, TOP = 1024, 512, 800


def source_data():
    raw = MODEL.read_bytes()
    magic, version, _length, json_size, kind = struct.unpack_from("<5I", raw)
    if (magic, version, kind) != (0x46546C67, 2, 0x4E4F534A):
        raise ValueError("Expected the audited uncompressed Skyline GLB")
    gltf = json.loads(raw[20:20 + json_size])
    binary = memoryview(raw)[28 + json_size:]

    def accessor(index, dtype, columns):
        definition = gltf["accessors"][index]
        view = gltf["bufferViews"][definition["bufferView"]]
        offset = view.get("byteOffset", 0) + definition.get("byteOffset", 0)
        if "byteStride" in view:
            raise ValueError("Interleaved source geometry requires a new audit")
        return np.frombuffer(binary, dtype=dtype, count=definition["count"] * columns, offset=offset).reshape(-1, columns)

    primitive = gltf["meshes"][0]["primitives"][0]
    attributes = primitive["attributes"]
    index = primitive["indices"]
    component = gltf["accessors"][index]["componentType"]
    faces = accessor(index, {5123: "<u2", 5125: "<u4"}[component], 1).reshape(-1, 3)
    position = accessor(attributes["POSITION"], "<f4", 3) * [-1, 1, -1]
    normal = accessor(attributes["NORMAL"], "<f4", 3) * [-1, 1, -1]
    uv = accessor(attributes["TEXCOORD_0"], "<f4", 2)
    image = gltf["images"][gltf["textures"][gltf["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]]
    view = gltf["bufferViews"][image["bufferView"]]
    offset = view.get("byteOffset", 0)
    factory = Image.open(io.BytesIO(binary[offset:offset + view["byteLength"]])).convert("RGB")
    return faces, position, normal, uv, factory


def uv_projection(faces, position, normal, uv, width, height):
    # Rasterize once for the full batch. Coordinates are authored in local car metres
    # then mapped to the atlas. The browser only samples UVs and never projects art.
    positions = np.zeros((height, width, 3), dtype=np.float32)
    normals = np.zeros_like(positions)
    valid = np.zeros((height, width), dtype=bool)
    pixels = uv * [width, height] - .5
    for face in faces:
        points = pixels[face]
        mn = np.maximum(0, np.ceil(points.min(axis=0)).astype(int))
        mx = np.minimum([width - 1, height - 1], np.floor(points.max(axis=0)).astype(int))
        if (mx < mn).any():
            continue
        a, b = points[1:] - points[0]
        determinant = a[0] * b[1] - a[1] * b[0]
        if abs(determinant) < 1e-10:
            continue
        y, x = np.mgrid[mn[1]:mx[1]+1, mn[0]:mx[0]+1]
        qx, qy = x - points[0, 0], y - points[0, 1]
        u = (qx * b[1] - qy * b[0]) / determinant
        v = (a[0] * qy - a[1] * qx) / determinant
        inside = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6)
        weights = np.stack((1 - u - v, u, v), axis=-1)[inside]
        yp, xp = y[inside], x[inside]
        positions[yp, xp] = weights @ position[face]
        normals[yp, xp] = weights @ normal[face]
        valid[yp, xp] = True
    return positions, normals, valid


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


def polygons(draw, sz, examples):
    w, h = sz
    for fill, vertices in examples:
        draw.polygon([(round(x * w), round(y * h)) for x, y in vertices], fill=fill)


def side_art(style, right):
    side = Image.new("RGBA", (SIDE_W, SIDE_H))
    d = ImageDraw.Draw(side)
    main, light, edge = (style[key] for key in ("primary", "secondary", "accent"))
    # Project coordinates from nose to tail; mirror graphics position, then re-typeset labels.
    blocks = [
        (main, [(.12,.77),(.28,.65),(.49,.69),(.64,.47),(.85,.39),(.96,.50),(.94,.77),(.70,.77),(.48,.90),(.12,.94)]),
        (light, [(.17,.79),(.34,.72),(.49,.74),(.70,.51),(.90,.47),(.91,.53),(.71,.64),(.49,.84),(.17,.89)]),
        (edge, [(.18,.84),(.49,.79),(.72,.58),(.90,.51),(.91,.53),(.71,.62),(.49,.83),(.18,.87)]),
        (edge, [(.64,.45),(.83,.37),(.84,.39),(.64,.48)]),
        (main, [(.355,.39),(.57,.389),(.56,.64),(.355,.64)]),
        ("#f0f3f5", [(.365,.402),(.553,.402),(.545,.626),(.365,.626)]),
    ]
    if style["layout"] == "grid":
        blocks = [
            (main, [(.10,.65),(.30,.65),(.36,.44),(.56,.44),(.64,.62),(.86,.62),(.98,.74),(.98,.87),(.58,.87),(.50,.70),(.35,.70),(.29,.82),(.10,.82)]),
            (light, [(.10,.68),(.29,.68),(.36,.47),(.55,.47),(.62,.66),(.86,.66),(.95,.75),(.92,.77),(.85,.70),(.60,.70),(.53,.51),(.38,.51),(.31,.73),(.10,.73)]),
            (edge, [(.67,.60),(.72,.60),(.75,.72),(.70,.72)]),
            (edge, [(.75,.60),(.80,.60),(.83,.72),(.78,.72)]),
            (edge, [(.83,.60),(.88,.60),(.91,.72),(.86,.72)]),
            (main, [(.386,.383),(.517,.383),(.549,.44),(.549,.587),(.517,.635),(.386,.635),(.353,.587),(.353,.44)]),
            ("#e5e9f0", [(.392,.405),(.510,.405),(.537,.452),(.537,.575),(.511,.612),(.392,.612),(.365,.575),(.365,.452)]),
        ]
    if right:
        blocks = [(color, [(1 - x, y) for x, y in polygon]) for color, polygon in blocks]
    polygons(d, side.size, blocks)
    badge = .54 if right else .455
    number_font = ImageFont.truetype(FONT, 85)
    word_font = ImageFont.truetype(FONT, 25)
    d.text((badge * SIDE_W, .535 * SIDE_H), style["number"], fill="#171c30", font=number_font, anchor="mm")
    d.text((badge * SIDE_W, .446 * SIDE_H), style["name"], fill="#171c30",
           font=word_font, anchor="mm")
    return np.asarray(side)


def top_art(style):
    top = Image.new("RGBA", (TOP, TOP))
    d = ImageDraw.Draw(top)
    main, light, edge = (style[key] for key in ("primary", "secondary", "accent"))
    blocks = [
        (main, [(.215,.018),(.51,.037),(.83,.236),(.79,.292),(.54,.235),(.25,.098)]),
        (light, [(.23,.044),(.50,.066),(.79,.239),(.65,.221),(.42,.135)]),
        (edge, [(.25,.088),(.43,.142),(.69,.251),(.66,.256),(.42,.155),(.25,.097)]),
        (main, [(.31,.43),(.52,.46),(.70,.66),(.69,.71),(.57,.70),(.35,.52)]),
        (light, [(.33,.46),(.48,.5),(.69,.678),(.65,.692),(.40,.54)]),
        (edge, [(.31,.52),(.53,.69),(.52,.71),(.31,.55)]),
        (main, [(.29,.83),(.46,.81),(.77,.94),(.75,.966),(.5,.91)]),
        (edge, [(.30,.85),(.47,.834),(.73,.952),(.66,.95),(.46,.857)]),
    ]
    if style["layout"] == "grid":
        blocks = [
            (main, [(.29,.036),(.71,.036),(.73,.19),(.50,.315),(.27,.19)]),
            (light, [(.33,.06),(.67,.06),(.69,.17),(.50,.276),(.31,.17)]),
            (main, [(.36,.093),(.64,.093),(.65,.142),(.50,.22),(.35,.142)]),
            (edge, [(.41,.104),(.60,.104),(.62,.131),(.50,.188),(.39,.131)]),
            (main, [(.26,.46),(.74,.46),(.63,.65),(.50,.72),(.37,.65)]),
            (light, [(.34,.485),(.66,.485),(.60,.60),(.50,.65),(.40,.60)]),
            (main, [(.28,.85),(.44,.91),(.56,.91),(.72,.85),(.72,.90),(.56,.955),(.44,.955),(.28,.90)]),
        ]
    polygons(d, top.size, blocks)
    if style["layout"] == "grid":
        d.text((TOP * .5, TOP * .529), style["number"], fill=style["lettering"],
               font=ImageFont.truetype(FONT, 92), anchor="mm")
    return np.asarray(top)


def bake_wrap(style, position, normal, usable, mask):
    length = np.clip(position[..., 2] + .5, 0, 1)
    height = np.clip(.5 - position[..., 1] / .31083, 0, 1)
    cross = np.clip(.5 + position[..., 0] / .442867, 0, 1)
    side_y = (height * (SIDE_H-1)).astype(int)
    left = side_art(style, False)[side_y, (length * (SIDE_W-1)).astype(int)]
    right = side_art(style, True)[side_y, ((1-length) * (SIDE_W-1)).astype(int)]
    side = np.where((normal[...,0] > 0)[...,None], right, left)
    top = top_art(style)[(length * (TOP-1)).astype(int), (cross * (TOP-1)).astype(int)]
    # Allow artwork on curved front/rear panels, with a soft transition at the plane joins.
    side_weight = np.clip((abs(normal[...,0]) - .31) / .31, 0, 1)
    top_weight = np.clip((normal[...,1] - .36) / .34, 0, 1)
    side_alpha = side[...,3] * side_weight
    top_alpha = top[...,3] * top_weight
    chosen = np.where((top_alpha > side_alpha)[...,None], top, side)
    output = chosen.copy()
    output[...,3] = np.round(np.maximum(top_alpha, side_alpha) * mask * usable).astype(np.uint8)
    return Image.fromarray(output, "RGBA")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--styles", type=Path, default=HERE / "skyline-liveries.json")
    parser.add_argument("--out", type=Path, default=ART)
    args = parser.parse_args()
    styles = json.loads(args.styles.read_text())
    ids = set()
    for style in styles:
        identifier = style["id"]
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,30}", identifier) or identifier in ids:
            raise ValueError(f"Invalid or duplicate livery ID: {identifier}")
        ids.add(identifier)
        style.setdefault("layout", "sweep")
        if style["layout"] not in {"sweep", "grid"}:
            raise ValueError(f"Unknown layout for {identifier}: {style['layout']}")
        if not re.fullmatch(r"[A-Z0-9 ]{1,14}", style["name"]) or not re.fullmatch(r"[0-9]{1,3}", style["number"]):
            raise ValueError(f"Invalid lettering for {identifier}")
        if any(not re.fullmatch(r"#[a-fA-F0-9]{6}", style[key]) for key in ("primary", "secondary", "accent", "lettering")):
            raise ValueError(f"Invalid color for {identifier}")
    faces, source_positions, source_normals, uv, factory = source_data()
    w, h = factory.size
    w, h = 2 * w, 2 * h
    factory = factory.resize((w, h), Image.Resampling.BILINEAR)
    position, normal, valid = uv_projection(faces, source_positions, source_normals, uv, w, h)
    mapped = valid.sum()
    pad_chart_edges(position, normal, valid, margin=10)
    channels = np.asarray(factory, dtype=np.float32) / 255
    red, green, blue = channels.transpose(2, 0, 1)
    level = np.maximum(red, green)
    # This rule is specific to the audited blue source, never applied to arbitrary cars.
    paint = np.clip((blue - level * 1.33 - .055) / .12, 0, 1)
    # The orange splitter sits at the bottom of the nose, well below the headlamps.
    lip = (position[..., 2] < -.35) & (position[..., 1] < -.105) & valid
    lip = np.clip((red - green * 1.25 - .055) / .16, 0, 1) * lip
    paint = np.maximum(paint, lip)
    args.out.mkdir(parents=True, exist_ok=True)
    mask = Image.fromarray(np.round(paint * 255).astype(np.uint8), "L")
    mask.save(args.out / "skyline-paint-mask.webp", lossless=True, method=5)
    for style in styles:
        out = args.out / f"skyline-{style['id']}.webp"
        baked = bake_wrap(style, position, normal, valid, paint)
        splitter = Image.new("RGBA", (w, h), "#202734")
        splitter.putalpha(Image.fromarray(np.round(lip * 255).astype(np.uint8), "L"))
        baked = Image.alpha_composite(baked, splitter)
        baked.save(out, lossless=True, method=4)
        print(f"{out.name} {out.stat().st_size:,} bytes")
    print(f"{mapped:,} mapped UV0 texels plus chart padding, {len(styles)} wraps")


if __name__ == "__main__":
    main()

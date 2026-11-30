"""Bake the three AE86 reward wraps into the factory model's UV0.

Run with Python 3, NumPy, Pillow (WebP enabled), and DejaVu Sans installed:
    python3 scripts/vehicles/bake-ae86-wraps.py

The model stays untouched. The paint mask is linear grayscale and the decals
use sRGB RGB and straight alpha. Both follow the glTF UV0 top-left convention.
Write display previews for Blender with the optional --preview-atlases path.
"""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from vehicle_uv import canvas_draw, edge_padding, load_source, rasterize_uv


PROJECT = Path(__file__).resolve().parents[2]
MODEL = PROJECT / "src/assets/vehicles2/ae86.glb"
OUTPUT = PROJECT / "src/assets/vehicle-liveries"
SIDE_SIZE = (1440, 480)
TOP_SIZE = (1440, 690)
STYLES = {
    "amber-port": ("#f3a648", "#812f20", "#f15b37", "#ffe2a0", "PORT RUN", "86"),
    "pier-neon": ("#45d3c7", "#11394e", "#107b90", "#e4ffb1", "PIER NEON", "24"),
    "midnight-pearl": ("#b48cff", "#1c1944", "#593691", "#ffdef6", "MIDNIGHT", "07"),
}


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
    faces, positions, normals, uv, factory = load_source(MODEL)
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

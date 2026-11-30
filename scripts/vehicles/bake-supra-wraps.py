"""Bake the Supra's paint mask and Apex Signal design into the chassis UV0.

Requires NumPy, Pillow with WebP support, and DejaVu Sans. Run after prepare-supra.py:
    python3 scripts/vehicles/bake-supra-wraps.py
"""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
MODEL = PROJECT / "src/assets/vehicles2/supra-rig.glb"
OUTPUT = PROJECT / "src/assets/vehicle-liveries"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
TINT = "#176b83"
INK, MINT, BONE, GOLD = "#112131", "#95f4d1", "#ebf5ed", "#ffd16a"
ATLAS_SIZE = (2048, 2048)
BADGES = [(440.7, 471.7, 5.1, 8.6), (862.1, 527.5, 4.1, 3.8)]
SIDE_SIZE = (1440, 448)
TOP_SIZE = (1440, 680)

def paint_mask(factory, position, normal, valid):
    r, g, b = np.asarray(factory, dtype=np.float32).transpose(2, 0, 1) / 255
    _, height, length = position.transpose(2, 0, 1)
    _, up, _ = normal.transpose(2, 0, 1)
    # The orange body is chromatically separate from blue glass and white lamps.
    # Require both hue and brightness to preserve the black splitter, grille,
    # wheel cavities, badges and the red/amber rear lighting.
    warm = np.clip((r - .37) / .19, 0, 1) * np.clip((g - b - .087) / .074, 0, 1)
    orange = warm * np.clip((r - g - .077) / .097, 0, 1)
    floor = np.clip((height - .065) / .065, 0, 1)
    wing = (length > 1.48) & (height > 1.10)
    underside = (height < .17) & (up < -.92)
    body = floor * ~(wing | underside) * valid
    # The source texture antialiases paint against dark window seals and
    # bumper trim. Tint warm samples near that paint instead of leaving an
    # orange outline. Blue/gray glazing and red lamp pixels fail the hue gate.
    core = orange * body
    near_paint = (np.asarray(Image.fromarray((core * 255).astype(np.uint8), "L")
                             .filter(ImageFilter.MaxFilter(9)), dtype=np.float32) / 255)
    edge = (np.clip((r - .17) / .16, 0, 1) * np.clip((r - g - .025) / .07, 0, 1)
            * np.clip((g - b - .005) / .057, 0, 1))
    coverage = np.maximum(core, edge * near_paint * body)
    # Metallic front and rear badges were baked into the orange texture.
    # Locations are measured in the original 1024 px atlas.
    row, col = np.ogrid[:factory.height, :factory.width]
    for x, y, rx, ry in BADGES:
        distance = np.hypot((col * 1024 / factory.width - x) / rx, (row * 1024 / factory.height - y) / ry)
        coverage *= np.clip((distance - .85) / .23, 0, 1)
    return coverage


def canvas(size, mirror=False):
    image = Image.new("RGBA", size)
    draw = ImageDraw.Draw(image)
    width, height = size

    def point(x, y):
        return round((1 - x if mirror else x) * width), round(y * height)

    def panel(color, vertices):
        draw.polygon([point(*p) for p in vertices], fill=color)

    def path(color, vertices, width):
        draw.line([point(*p) for p in vertices], fill=color, width=width, joint="curve")

    def label(value, x, y, color, size):
        draw.text(point(x, y), value, fill=color, font=ImageFont.truetype(FONT, size), anchor="mm")

    return image, panel, path, label


def side_art(mirror):
    image, panel, path, label = canvas(SIDE_SIZE, mirror)
    # A segmented track trace rises from the front sill onto the rear quarter.
    panel(INK, [(.05,.70),(.31,.67),(.39,.61),(.58,.61),(.69,.46),(.89,.46),
                (.956,.51),(.956,.59),(.75,.609),(.64,.73),(.32,.79),(.06,.77)])
    panel(MINT, [(.084,.733),(.316,.708),(.394,.649),(.599,.651),(.713,.494),(.886,.494),
                 (.929,.537),(.764,.542),(.64,.702),(.434,.718),(.336,.756),(.084,.762)])
    panel(INK, [(.57,.641),(.648,.534),(.638,.568),(.588,.658)])
    panel(GOLD, [(.711,.480),(.768,.479),(.744,.516),(.679,.549)])
    panel(GOLD, [(.782,.471),(.839,.471),(.816,.499),(.76,.499)])
    path(BONE, [(.566,.607),(.609,.607),(.698,.474),(.775,.474)], 4)
    panel(INK, [(.333,.444),(.503,.444),(.533,.500),(.527,.637),
                (.489,.686),(.329,.686),(.304,.645),(.305,.489)])
    panel(BONE, [(.335,.463),(.499,.463),(.522,.506),(.516,.629),
                 (.485,.667),(.333,.667),(.314,.637),(.316,.497)])
    label("54", .417, .550, INK, 68)
    label("APEX SIGNAL", .417, .626, INK, 17)
    return np.asarray(image)


def top_art():
    image, panel, path, label = canvas(TOP_SIZE)
    # Hood graphics repeat the side trace, with a triangular tracking symbol.
    panel(INK, [(.043,.29),(.173,.21),(.268,.37),(.281,.62),(.195,.75),
                (.055,.67),(.096,.49)])
    panel(MINT, [(.049,.31),(.173,.231),(.253,.362),(.261,.42),(.181,.285),
                 (.109,.323),(.107,.377)])
    panel(MINT, [(.064,.645),(.193,.714),(.261,.617),(.275,.555),(.276,.622),
                 (.195,.747),(.055,.668)])
    path(GOLD, [(.125,.480),(.211,.388),(.201,.574),(.125,.480)], 14)
    path(BONE, [(.175,.465),(.191,.48),(.176,.496)], 8)

    # Roof and hatch repeat the split bars at a reduced scale.
    panel(INK, [(.453,.217),(.553,.18),(.599,.61),(.532,.793),(.448,.633)])
    panel(MINT, [(.454,.24),(.478,.234),(.509,.745),(.482,.699)])
    panel(GOLD, [(.53,.24),(.56,.235),(.575,.40),(.545,.442)])
    panel(BONE, [(.527,.483),(.579,.451),(.586,.568),(.554,.663),(.535,.618)])
    label("54", .557, .554, INK, 34)
    panel(INK, [(.823,.211),(.879,.208),(.928,.717),(.859,.71)])
    path(MINT, [(.845,.249),(.874,.43),(.883,.66)], 17)
    path(GOLD, [(.897,.445),(.911,.614)], 9)
    return np.asarray(image)


def project_art(position, normal, mask):
    x, y, z = position.transpose(2, 0, 1)
    nx, ny, _ = normal.transpose(2, 0, 1)
    length = np.clip((z + 2.25) / 4.5, 0, 1)
    height = np.clip(1 - y / 1.423, 0, 1)
    cross = np.clip(.5 - x / 2.203, 0, 1)
    w, h = SIDE_SIZE
    side_y = (height * (h - 1)).astype(int)
    left = side_art(False)[side_y, (length * (w - 1)).astype(int)]
    right = side_art(True)[side_y, ((1 - length) * (w - 1)).astype(int)]
    side = np.where((nx > 0)[..., None], right, left)
    w, h = TOP_SIZE
    top = top_art()[(cross * (h - 1)).astype(int), (length * (w - 1)).astype(int)]
    side_alpha = side[..., 3] * np.clip((abs(nx) - .40) / .27, 0, 1)
    top_alpha = top[..., 3] * np.clip((ny - .48) / .22, 0, 1)
    result = np.where((top_alpha > side_alpha)[..., None], top, side)
    # The runtime shader applies mask coverage to the decal once.
    result[..., 3] = np.round(np.maximum(top_alpha, side_alpha) * (mask > 0)).astype(np.uint8)
    return result


def save_preview(factory, mask, wrap, folder):
    folder.mkdir(parents=True, exist_ok=True)
    mask_image = Image.fromarray(mask, "L")
    for title, color in (("tint", "#531d7e"), ("apex-signal", TINT)):
        painted = Image.composite(Image.new("RGB", factory.size, color), factory, mask_image).convert("RGBA")
        if title == "apex-signal":
            graphic = Image.fromarray(wrap, "RGBA")
            graphic.putalpha(Image.fromarray(np.round(wrap[..., 3] * (mask / 255)).astype(np.uint8), "L"))
            painted.alpha_composite(graphic)
        painted.save(folder / (title + ".png"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    parser.add_argument("--preview-atlases", type=Path, help="write flattened textures for Blender inspection")
    args = parser.parse_args()
    faces, positions, normals, uv, factory = load_source(MODEL, rig=True)
    factory = factory.resize(ATLAS_SIZE, Image.Resampling.BILINEAR)
    position, normal, valid = rasterize_uv(faces, positions, normals, uv, *factory.size)
    mask = np.round(paint_mask(factory, position, normal, valid) * 255).astype(np.uint8)
    wrap = project_art(position, normal, mask)
    assert np.all(wrap[..., 3][mask == 0] == 0)
    painted = np.count_nonzero(mask)
    indices = edge_padding(valid, pixels=12)
    padded = (indices >= 0) & ~valid
    mask[padded] = mask.ravel()[indices[padded]]
    wrap[padded] = wrap.reshape(-1, 4)[indices[padded]]
    args.out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(mask, "L").save(args.out / "supra-paint-mask.webp", lossless=True, method=5)
    Image.fromarray(wrap, "RGBA").save(args.out / "supra-apex-signal.webp", lossless=True, method=5)
    if args.preview_atlases:
        save_preview(factory, mask, wrap, args.preview_atlases)
    print(f"Supra UV0: {painted:,} paint texels and {np.count_nonzero(wrap[..., 3]):,} decal texels")


if __name__ == "__main__":
    main()

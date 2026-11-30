"""Bake the RX-7 FD mask and Solar Sprint graphics into the chassis UV0."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from vehicle_uv import load_source, pad_chart_edges, rasterize_uv

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[1]
MODEL = PROJECT / "src/assets/vehicles2/rx7-rig.glb"
ART = PROJECT / "src/assets/vehicle-liveries"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

INK = "#26344b"
CREAM = "#f4edd4"
SUN = "#ffc945"
CORAL = "#fa795e"
SIDE_SIZE = (1440, 480)
TOP_SIZE = (660, 1440)
REAR_SIZE = (660, 480)


def draw_art(size, polygons):
    result = Image.new("RGBA", size)
    draw = ImageDraw.Draw(result)
    width, height = size
    for fill, vertices in polygons:
        draw.polygon([(round(x * width), round(y * height)) for x, y in vertices], fill=fill)
    return result, draw


def side_art(right):
    polygons = [
        (CORAL, [(.10, .845), (.299, .813), (.609, .722), (.726, .610), (.851, .535),
                 (.917, .541), (.813, .634), (.749, .691), (.661, .840), (.312, .865), (.12, .886)]),
        (SUN, [(.115, .838), (.312, .786), (.617, .678), (.743, .565), (.902, .479),
               (.948, .480), (.837, .554), (.751, .627), (.636, .771), (.285, .853), (.145, .867)]),
        (CREAM, [(.687, .628), (.766, .558), (.882, .493), (.869, .499), (.767, .569), (.721, .619)]),
        (CORAL, [(.891, .568), (.943, .539), (.943, .557), (.898, .588)]),
        (CORAL, [(.907, .601), (.949, .575), (.947, .593), (.914, .615)]),
        (INK, [(.438, .486), (.554, .486), (.582, .518), (.582, .698), (.429, .698), (.429, .512)]),
        (CREAM, [(.443, .503), (.550, .503), (.572, .527), (.572, .678), (.439, .678), (.439, .521)]),
    ]
    if right:
        polygons = [(color, [(1 - x, y) for x, y in polygon]) for color, polygon in polygons]
    result, draw = draw_art(SIDE_SIZE, polygons)
    center = .505 if not right else .495
    draw.text((center * SIDE_SIZE[0], .553 * SIDE_SIZE[1]), "SOLAR SPRINT", fill=INK,
              font=ImageFont.truetype(FONT, 15), anchor="mm")
    draw.text((center * SIDE_SIZE[0], .615 * SIDE_SIZE[1]), "07", fill=INK,
              font=ImageFont.truetype(FONT, 48), anchor="mm")
    return np.asarray(result)


def top_art():
    polygons = [
        # The paired wedges leave the pop-up lamp seams and badge exposed.
        (CORAL, [(.231, .081), (.354, .081), (.549, .314), (.408, .314)]),
        (SUN, [(.284, .088), (.456, .088), (.633, .313), (.466, .313)]),
        (CREAM, [(.455, .099), (.471, .099), (.636, .303), (.618, .303)]),
        (SUN, [(.664, .123), (.688, .123), (.793, .260), (.769, .260)]),
        (CORAL, [(.713, .135), (.726, .135), (.816, .253), (.803, .253)]),
        # The repeated roof and deck marks cut in the same direction.
        (CORAL, [(.211, .514), (.377, .514), (.548, .658), (.389, .658)]),
        (SUN, [(.268, .514), (.459, .514), (.632, .658), (.453, .658)]),
        (CREAM, [(.461, .525), (.479, .525), (.632, .645), (.613, .645)]),
        (CORAL, [(.258, .805), (.405, .805), (.496, .869), (.348, .869)]),
        (SUN, [(.318, .806), (.472, .806), (.561, .869), (.410, .869)]),
        (CREAM, [(.475, .809), (.492, .809), (.565, .865), (.547, .865)]),
    ]
    result, _ = draw_art(TOP_SIZE, polygons)
    return np.asarray(result)


def rear_art():
    polygons = [
        (CORAL, [(.13, .751), (.381, .751), (.341, .775), (.125, .775)]),
        (SUN, [(.12, .78), (.336, .78), (.296, .803), (.113, .803)]),
        (SUN, [(.66, .78), (.879, .78), (.886, .803), (.621, .803)]),
        (CORAL, [(.665, .751), (.864, .751), (.877, .775), (.627, .775)]),
    ]
    result, _ = draw_art(REAR_SIZE, polygons)
    return np.asarray(result)


def sample(art, x, y):
    height, width = art.shape[:2]
    xp = np.round(np.clip(x, 0, 1) * (width - 1)).astype(int)
    yp = np.round(np.clip(y, 0, 1) * (height - 1)).astype(int)
    return art[yp, xp]


def bake_wrap(position, normal, mask):
    length = .5 + position[..., 2] / 4.4
    height = 1 - position[..., 1] / 1.26
    cross = .5 + position[..., 0] / 1.98
    left = sample(side_art(False), length, height)
    right = sample(side_art(True), 1 - length, height)
    side = np.where((position[..., 0] > 0)[..., None], right, left)
    top = sample(top_art(), cross, length)
    rear = sample(rear_art(), cross, height)

    output = side.copy()
    alpha = side[..., 3] * np.clip((abs(normal[..., 0]) - .34) / .31, 0, 1)
    for panel, weight in ((top, (normal[..., 1] - .36) / .40), (rear, (normal[..., 2] - .39) / .31)):
        panel_alpha = panel[..., 3] * np.clip(weight, 0, 1)
        selected = panel_alpha > alpha
        output[selected] = panel[selected]
        alpha[selected] = panel_alpha[selected]
    output[..., 3] = np.round(alpha * (mask > 0)).astype(np.uint8)
    return Image.fromarray(output, "RGBA")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ART)
    args = parser.parse_args()
    faces, positions, normals, uv, factory = load_source(MODEL, rig=True)
    width, height = (2 * dimension for dimension in factory.size)
    position, normal, valid = rasterize_uv(faces, positions, normals, uv, width, height)
    mapped = np.count_nonzero(valid)
    pad_chart_edges(position, normal, valid, margin=10)

    red, green, blue = np.asarray(factory.resize((width, height), Image.Resampling.BILINEAR),
                                  dtype=np.float32).transpose(2, 0, 1)
    # This atlas uses warm scarlet for the body. Amber markers have much more green,
    # even where their darker contours run directly against the adjoining fender.
    vivid_red = red - 1.49 * np.maximum(green, blue)
    mask = np.clip((vivid_red - 14) / 37, 0, 1) * valid
    # The darkest body trim is carried by the source image, including the pop-up lamp
    # surrounds, splitter, window edges and spoiler endplates.
    args.out.mkdir(parents=True, exist_ok=True)
    mask_image = Image.fromarray(np.round(mask * 255).astype(np.uint8), "L")
    wrap = bake_wrap(position, normal, mask)
    mask_image.save(args.out / "rx7-paint-mask.webp", lossless=True, method=5)
    wrap.save(args.out / "rx7-solar-sprint.webp", lossless=True, method=5)
    print(f"{mapped:,} mapped RX-7 UV0 texels, one paint mask and one multi-panel livery")


if __name__ == "__main__":
    main()

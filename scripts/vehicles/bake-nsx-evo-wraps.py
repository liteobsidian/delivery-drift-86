"""Bake the Vector Six and Stage 19 liveries into the factory UV0 atlases."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

from vehicle_uv import canvas_draw, edge_padding, load_source, rasterize_uv

PROJECT = Path(__file__).resolve().parents[2]
MODEL_DIR = PROJECT / "src/assets/vehicles2"
OUTPUT = PROJECT / "src/assets/vehicle-liveries"
SIDE_SIZE = (1440, 480)
TOP_SIZE = (1260, 680)
DESIGNS = {"nsx": "vector-six", "evo": "stage-19"}


def paint_mask(model, factory, position, valid):
    r, g, b = np.asarray(factory, dtype=np.float32).transpose(2, 0, 1) / 255
    x, y, z = position.transpose(2, 0, 1)
    if model == "nsx":
        low, high = np.minimum(np.minimum(r, g), b), np.maximum(np.maximum(r, g), b)
        # In this white source the neutral body is much brighter than the black
        # glazing, roof hardware, bronze rim inserts, and charcoal splitter.
        paint = np.clip((low - .48) / .21, 0, 1) * np.clip((.18 - high + low) / .08, 0, 1)
    else:
        paint = np.clip((r - .43) / .18, 0, 1)
        paint *= np.clip((g - r * .48) / .17, 0, 1)
        paint *= np.clip((g - b - .045) / .22, 0, 1)
        # Keep coverage on the shaded yellow edging, away from redder turn lamps.
        edge = np.clip((g - r * .58) / .13, 0, 1) * np.clip((g - b - .028) / .11, 0, 1)
        paint = np.maximum(paint, edge * np.clip((r - .32) / .23, 0, 1))
    # Restrict the lower side projection and protect gold/white wheel regions.
    length, track, radius, front, rear = (
        (4.4, .733, .346, -1.267, 1.204) if model == "nsx" else
        (4.5, .719, .345, -1.288, 1.287)
    )
    axle_distance = np.minimum(abs(z * length - front), abs(z * length - rear))
    height = (y + abs(y[valid].min())) * length
    wheel_area = (abs(x) * length > track - .16) & (np.hypot(axle_distance, height - radius) < radius * .91)
    return paint * valid * ~wheel_area


def side_art(model, right):
    image, poly, ellipse, text = canvas_draw(SIDE_SIZE)

    def shape(color, points):
        poly(color, [(1 - x if right else x, y) for x, y in points])

    if model == "nsx":
        shape("#181e31", [(.08,.84),(.33,.74),(.50,.75),(.59,.51),(.77,.53),(.91,.70),(.88,.82),(.72,.65),(.64,.64),(.58,.88),(.30,.87)])
        shape("#df402c", [(.09,.82),(.33,.72),(.50,.73),(.592,.49),(.77,.51),(.90,.68),(.88,.73),(.75,.57),(.62,.56),(.51,.81),(.31,.80)])
        shape("#f0a051", [(.16,.794),(.33,.735),(.49,.745),(.48,.77),(.33,.76),(.16,.818)])
        shape("#df402c", [(.705,.72),(.73,.725),(.753,.78),(.728,.775)])
        shape("#df402c", [(.745,.737),(.77,.742),(.793,.797),(.768,.793)])
        shape("#181e31", [(.391,.459),(.527,.459),(.545,.682),(.372,.682)])
        shape("#f4f0e2", [(.400,.475),(.518,.475),(.533,.666),(.384,.666)])
        x = .55 if right else .45
        text("VECTOR SIX", x, .515, "#181e31", 21)
        text("06", x, .602, "#181e31", 45)
    else:
        shape("#162734", [(.05,.775),(.28,.692),(.52,.693),(.67,.46),(.91,.414),(.96,.54),(.88,.63),(.69,.66),(.58,.84),(.30,.86),(.08,.91)])
        shape("#e5b34a", [(.07,.782),(.32,.709),(.53,.72),(.681,.475),(.896,.427),(.92,.463),(.697,.535),(.556,.773),(.312,.77),(.07,.830)])
        shape("#f3e8c1", [(.68,.492),(.914,.445),(.922,.461),(.688,.518)])
        for i in range(5):
            x = .678 + .033 * i
            shape("#f3e8c1", [(x,.585),(x+.017,.581),(x+.030,.628),(x+.013,.634)])
        x = .522 if right else .478
        ellipse("#162734", x-.070,.477,x+.070,.773)
        ellipse("#f3e8c1", x-.061,.490,x+.061,.755)
        text("STAGE", x, .552, "#162734", 28)
        text("19", x, .653, "#162734", 55)
    return np.asarray(image)


def top_art(model):
    image, poly, ellipse, text = canvas_draw(TOP_SIZE)
    if model == "nsx":
        for lo, hi in ((.035,.307),(.443,.665),(.794,.967)):
            poly("#181e31", [(.09,lo),(.63,lo+.015),(.80,hi-.07),(.72,hi),(.56,hi-.07),(.09,hi-.093)])
            poly("#df402c", [(.12,lo+.01),(.65,lo+.028),(.76,hi-.07),(.71,hi-.038),(.59,hi-.094),(.12,hi-.115)])
            poly("#f0a051", [(.13,lo+.027),(.59,lo+.041),(.62,lo+.065),(.13,lo+.049)])
        text("06", .46, .504, "#f4f0e2", 53)
    else:
        for lo, hi in ((.045,.310),(.412,.720),(.848,.963)):
            poly("#162734", [(.2,lo),(.51,lo+.02),(.78,hi-.04),(.76,hi),(.53,hi-.02),(.22,lo+.075)])
            poly("#e5b34a", [(.22,lo+.017),(.52,lo+.034),(.748,hi-.052),(.69,hi-.035),(.52,hi-.103),(.22,lo+.040)])
        ellipse("#162734", .38,.49,.63,.663)
        ellipse("#f3e8c1", .399,.503,.609,.652)
        text("19", .504, .577, "#162734", 62)
    return np.asarray(image)


def bake_wrap(model, position, normal, mask):
    length = np.clip(position[..., 2] + .5, 0, 1)
    size_y = .275 if model == "nsx" else .332
    size_x = .44 if model == "nsx" else .43
    height = np.clip(.5 - position[..., 1] / size_y, 0, 1)
    cross = np.clip(.5 + position[..., 0] / size_x, 0, 1)
    w, h = SIDE_SIZE
    side_y = (height * (h - 1)).astype(int)
    left = side_art(model, False)[side_y, (length * (w - 1)).astype(int)]
    right = side_art(model, True)[side_y, ((1 - length) * (w - 1)).astype(int)]
    side = np.where((normal[...,0] > 0)[...,None], right, left)
    w, h = TOP_SIZE
    top = top_art(model)[(length * (h - 1)).astype(int), (cross * (w - 1)).astype(int)]
    side_alpha = side[...,3] * np.clip((abs(normal[...,0]) - .34) / .38, 0, 1)
    top_alpha = top[...,3] * np.clip((normal[...,1] - .36) / .35, 0, 1)
    result = np.where((top_alpha > side_alpha)[...,None], top, side)
    result[...,3] = np.round(np.maximum(top_alpha, side_alpha) * mask).astype(np.uint8)
    return result


def build(model, output):
    faces, xyz, normals, uv, factory = load_source(MODEL_DIR / f"{model}.glb")
    size = 2048
    factory = factory.resize((size, size), Image.Resampling.BILINEAR)
    position, normal, valid = rasterize_uv(faces, xyz, normals, uv, size, size)
    mask = paint_mask(model, factory, position, valid)
    rgba = bake_wrap(model, position, normal, mask)
    pad = edge_padding(valid, 9)
    indices = pad.clip(min=0)
    padded_mask = np.where(pad >= 0, mask.ravel()[indices], 0)
    padded_rgba = rgba.reshape(-1, 4)[indices]
    padded_rgba[pad < 0] = 0
    Image.fromarray(np.round(padded_mask * 255).astype(np.uint8)).save(
        output / f"{model}-paint-mask.webp", lossless=True, method=5)
    Image.fromarray(padded_rgba).save(output / f"{model}-{DESIGNS[model]}.webp", lossless=True, method=4)
    print(f"{model}: {valid.sum():,} mapped UV0 texels, {(mask > .5).sum():,} painted")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("models", nargs="*", choices=tuple(DESIGNS))
    cli.add_argument("--out", type=Path, default=OUTPUT)
    args = cli.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for car in args.models or DESIGNS:
        build(car, args.out)

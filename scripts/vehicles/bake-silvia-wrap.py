"""Bake the Silvia S15 paint mask and Night Relay artwork into factory UV0.

Run with Python 3, NumPy, Pillow (with WebP) and DejaVu Sans installed:
    python3 scripts/vehicles/bake-silvia-wrap.py
"""

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from vehicle_uv import edge_padding, load_source, rasterize_uv

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/assets/vehicles2/silvia.glb"
OUTPUT = ROOT / "src/assets/vehicle-liveries"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

INK = "#152e42"
PETROL = "#254557"
TEAL = "#268b8b"
MIST = "#bfdfd3"
IVORY = "#ecead6"
GOLD = "#e9ba49"
RED = "#b73a43"


def factory_paint(factory, position, valid):
    red, green, blue = (np.asarray(factory, dtype=np.float32) / 255).transpose(2, 0, 1)
    x, y, z = position.transpose(2, 0, 1)
    # The original S15 has cobalt paint, charcoal glass/trim, neutral optics,
    # silver spoiler foil and red lights. Reject blue bleeding under the chassis.
    saturation = np.clip((blue - np.maximum(red, green) * 1.21 - .048) / .145, 0, 1)
    bottom = np.clip((y + .140) / .020, 0, 1)
    underside = (abs(x) < .117) & (abs(z) < .40) & (y < -.081)
    return saturation * bottom * ~underside * valid


class Canvas:
    def __init__(self, size, mirror=False):
        self.image = Image.new("RGBA", size)
        self.draw = ImageDraw.Draw(self.image)
        self.width, self.height = size
        self.mirror = mirror

    def point(self, x, y):
        return round((1 - x if self.mirror else x) * self.width), round(y * self.height)

    def shape(self, color, points):
        self.draw.polygon([self.point(x, y) for x, y in points], fill=color)

    def text(self, word, x, y, color, size):
        self.draw.text(self.point(x, y), word, fill=color, font=ImageFont.truetype(FONT, size), anchor="mm")

    def sample(self, u, v):
        return np.asarray(self.image)[np.clip(v * (self.height - 1), 0, self.height - 1).astype(int),
                                      np.clip(u * (self.width - 1), 0, self.width - 1).astype(int)]


def side_panel(right):
    side = Canvas((1600, 500), mirror=right)
    # A rising analog signal over the rocker follows the door and rear arch.
    side.shape(INK, [(.087,.682),(.239,.593),(.360,.633),(.650,.588),(.805,.455),
                     (.986,.470),(.994,.878),(.817,.867),(.685,.794),(.479,.857),
                     (.230,.835),(.095,.894)])
    side.shape(TEAL, [(.102,.734),(.249,.634),(.360,.678),(.665,.634),(.801,.501),
                      (.977,.514),(.980,.724),(.814,.713),(.691,.769),(.490,.821),
                      (.230,.786),(.098,.862)])
    side.shape(MIST, [(.092,.793),(.230,.690),(.369,.727),(.656,.691),(.804,.561),
                      (.938,.576),(.937,.600),(.806,.587),(.663,.714),(.370,.750),(.230,.715),(.090,.811)])
    side.shape(GOLD, [(.118,.804),(.237,.714),(.369,.750),(.656,.714),(.804,.587),
                      (.972,.593),(.970,.606),(.806,.602),(.661,.729),(.366,.764),(.238,.732),(.117,.824)])
    for index in range(4):
        x = .748 + index * .032
        y = .520 - index * .014
        side.shape(IVORY, [(x,y), (x+.014,y-.003), (x+.033,y+.057), (x+.019,y+.060)])
    side.shape(INK, [(.367,.543),(.542,.533),(.568,.582),(.552,.752),(.385,.764),(.360,.717)])
    side.shape(IVORY, [(.377,.554),(.535,.544),(.557,.584),(.543,.738),(.392,.749),(.370,.710)])
    side.text("15", .462, .646, INK, 77)
    side.text("NIGHT RELAY", .462, .721, PETROL, 13)
    side.text("RELAY", .654, .587, IVORY, 23)
    return side


def upper_panel():
    top = Canvas((1100, 1500))
    # Offset hood tabs and paired rails repeat across hood, roof and deck lid.
    top.shape(INK, [(.079,.020),(.613,.023),(.815,.124),(.745,.336),(.286,.337),(.092,.255)])
    top.shape(TEAL, [(.091,.027),(.595,.031),(.763,.121),(.705,.315),(.279,.316),(.108,.247)])
    top.shape(IVORY, [(.138,.034),(.529,.034),(.690,.131),(.645,.286),(.276,.290),(.153,.228)])
    top.shape(INK, [(.165,.049),(.344,.051),(.557,.144),(.523,.263),(.473,.263),(.509,.157),(.164,.079)])
    top.shape(GOLD, [(.162,.091),(.449,.165),(.417,.264),(.389,.264),(.423,.175),(.159,.102)])
    top.shape(MIST, [(.760,.137),(.788,.136),(.728,.324),(.699,.324)])
    top.text("15", .322, .188, PETROL, 83)
    top.shape(INK, [(.212,.454),(.675,.448),(.822,.567),(.786,.702),(.246,.704),(.184,.601)])
    top.shape(TEAL, [(.211,.468),(.610,.462),(.752,.571),(.727,.696),(.248,.699),(.198,.601)])
    top.shape(MIST, [(.237,.479),(.559,.475),(.666,.555),(.647,.579),(.515,.503),(.232,.503)])
    top.shape(GOLD, [(.214,.517),(.476,.515),(.622,.602),(.606,.623),(.451,.538),(.216,.538)])
    top.text("NIGHT", .438, .583, IVORY, 49)
    top.text("RELAY", .441, .623, IVORY, 49)
    top.shape(INK, [(.122,.843),(.669,.818),(.860,.883),(.828,.980),(.150,.994)])
    top.shape(TEAL, [(.156,.850),(.660,.828),(.795,.884),(.771,.979),(.179,.983)])
    top.shape(IVORY, [(.177,.868),(.635,.844),(.749,.886),(.725,.906),(.601,.863),(.174,.892)])
    top.shape(GOLD, [(.698,.864),(.726,.858),(.783,.893),(.772,.923),(.747,.932),(.753,.900)])
    return top


def rear_panel():
    rear = Canvas((970, 440))
    rear.shape(INK, [(.050,.635),(.215,.559),(.760,.576),(.952,.643),(.931,.797),(.089,.798)])
    rear.shape(TEAL, [(.076,.655),(.232,.593),(.759,.612),(.918,.660),(.911,.758),(.110,.760)])
    rear.shape(MIST, [(.107,.710),(.258,.634),(.747,.647),(.884,.701),(.855,.710),
                      (.737,.670),(.274,.656),(.119,.731)])
    rear.shape(GOLD, [(.110,.736),(.271,.661),(.392,.665),(.392,.679),(.283,.677),(.119,.752)])
    rear.shape(GOLD, [(.888,.722),(.732,.677),(.612,.677),(.612,.689),(.721,.690),(.874,.733)])
    rear.text("15", .500, .725, IVORY, 45)
    return rear


def bake_art(position, normal, mask):
    x, y, z = position.transpose(2, 0, 1)
    nx, ny, nz = normal.transpose(2, 0, 1)
    length = z + .5
    height = .5 - y / .312
    width = .5 + x / .44214
    left = side_panel(False).sample(length, height)
    right = side_panel(True).sample(1 - length, height)
    side = np.where((nx > 0)[..., None], right, left)
    top = upper_panel().sample(width, length)
    rear = rear_panel().sample(1 - width, height)
    result = np.zeros_like(side)
    opacity = np.zeros_like(mask)
    for decal, coverage in [
        (side, np.clip((abs(nx) - .38) / .26, 0, 1)),
        (top, np.clip((ny - .39) / .30, 0, 1)),
        (rear, np.clip((nz - .51) / .24, 0, 1) * (z > .401)),
    ]:
        alpha = (decal[..., 3] / 255) * coverage
        result = np.where((alpha > opacity)[..., None], decal, result)
        opacity = np.maximum(alpha, opacity)
    result[..., 3] = np.round(opacity * (mask > 0) * 255).astype(np.uint8)
    return result


def linear(color):
    return np.where(color <= .04045, color / 12.92, ((color + .055) / 1.055) ** 2.4)


def srgb(color):
    return np.where(color <= .0031308, color * 12.92, 1.055 * color ** (1 / 2.4) - .055)


def flatten_preview(factory, mask, decal, color):
    # Match the game's shader in linear space for the optional Blender previews.
    base = linear(np.asarray(factory, dtype=np.float32) / 255)
    tint = linear(np.array(Image.new("RGB", (1, 1), color).getpixel((0, 0))) / 255)
    shade = .78 + .46 * base.max(axis=2)
    blended = base * (1 - mask[..., None]) + tint * (mask * shade)[..., None]
    if decal is not None:
        alpha = (decal[..., 3] / 255 * mask)[..., None]
        blended = blended * (1 - alpha) + linear(decal[..., :3] / 255) * alpha
    return Image.fromarray(np.round(np.clip(srgb(blended), 0, 1) * 255).astype(np.uint8), "RGB")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    parser.add_argument("--preview-atlases", type=Path, help="write flattened base color textures for Blender inspection")
    args = parser.parse_args()
    faces, positions, normals, uv, factory = load_source(SOURCE)
    factory = factory.resize(tuple(dimension * 2 for dimension in factory.size), Image.Resampling.BILINEAR)
    positions, normals, valid = rasterize_uv(faces, positions, normals, uv, *factory.size)
    mask = factory_paint(factory, positions, valid)
    decal = bake_art(positions, normals, mask)
    indices = edge_padding(valid, 8)
    padded = (indices >= 0) & ~valid
    mask[padded] = mask.ravel()[indices[padded]]
    decal[padded] = decal.reshape(-1, 4)[indices[padded]]
    args.out.mkdir(parents=True, exist_ok=True)
    mask_image = Image.fromarray(np.round(mask * 255).astype(np.uint8), "L")
    mask_image.save(args.out / "silvia-paint-mask.webp", lossless=True, method=5)
    Image.fromarray(decal, "RGBA").save(args.out / "silvia-night-relay.webp", lossless=True, method=5)
    if args.preview_atlases:
        args.preview_atlases.mkdir(parents=True, exist_ok=True)
        flatten_preview(factory, mask, None, RED).save(args.preview_atlases / "red.png")
        flatten_preview(factory, mask, decal, PETROL).save(args.preview_atlases / "night-relay.png")
        mask_image.save(args.preview_atlases / "mask.png")
    print(f"Silvia: {np.count_nonzero(mask[valid]):,} painted UV0 texels, "
          f"{np.count_nonzero(decal[..., 3][valid]):,} with Night Relay graphics")


if __name__ == "__main__":
    main()

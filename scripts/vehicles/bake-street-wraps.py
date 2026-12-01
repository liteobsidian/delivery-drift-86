"""Bake the Street Pack into the existing chassis UV0, using the calibrated paint masks."""
import argparse
from pathlib import Path
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from vehicle_uv import edge_padding, load_source, rasterize_uv

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "src/assets/vehicle-liveries"
MODELS = ROOT / "src/assets/vehicles2"
SIZE = (1440, 640)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
ITALIC = "/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
DESIGNS = {
    "six-seven": ("supra", "ae86"), "wolf": ("nsx",), "lightning": ("rx7",),
    "gift-run": ("evo",), "ice-party": ("r34",), "nefor": ("rx7",),
    "street-graffiti": ("r34",), "cheremsha": ("silvia",),
}


class Panel:
    def __init__(self, right):
        self.right = right
        self.image = Image.new("RGBA", SIZE)
        self.draw = ImageDraw.Draw(self.image)

    def xy(self, x, y):
        return round((1 - x if self.right else x) * SIZE[0]), round(y * SIZE[1])

    def polygon(self, color, *points):
        self.draw.polygon([self.xy(*point) for point in points], fill=color)

    def line(self, color, width, *points):
        self.draw.line([self.xy(*point) for point in points], fill=color, width=width, joint="curve")

    def oval(self, fill, x, y, rx, ry, edge=None, width=1):
        a, t = self.xy(x-rx, y-ry)
        b, d = self.xy(x+rx, y+ry)
        self.draw.ellipse((min(a,b), t, max(a,b), d), fill=fill, outline=edge, width=width)

    def text(self, word, x, y, px, fill, *, font=FONT, edge=None, stroke=0):
        self.draw.text(self.xy(x,y), word, anchor="mm", font=ImageFont.truetype(font,px),
                       fill=fill, stroke_width=stroke, stroke_fill=edge)


    def roof_text(self, word, x, y, px, fill, *, font=FONT, edge=None, stroke=0):
        face = ImageFont.truetype(font, px)
        left, top, right, bottom = face.getbbox(word, stroke_width=stroke)
        ink = Image.new("RGBA", (right-left, bottom-top))
        ImageDraw.Draw(ink).text((-left,-top), word, font=face, fill=fill,
                                 stroke_width=stroke, stroke_fill=edge)
        # Pixel dimensions of the design sheet are independent of car proportions.
        ink = ink.resize((ink.width, round(ink.height * .24)), Image.Resampling.LANCZOS)
        ink = ink.transpose(Image.Transpose.ROTATE_180)
        cx, cy = self.xy(x, y)
        self.image.alpha_composite(ink, (cx - ink.width//2, cy - ink.height//2))


def six_seven(surface, right, compact):
    p = Panel(right)
    ink, orchid, green, cream = "#181229", "#b695ff", "#d9fd41", "#f7f5eb"
    if surface == "side":
        p.polygon(orchid,(.075,.73),(.32,.68),(.42,.51),(.65,.48),(.94,.69),(.94,.92),(.12,.95))
        p.polygon(ink,(.080,.83),(.32,.75),(.435,.49),(.635,.51),(.90,.77),(.91,.93),(.12,.945))
        p.line(green,9,(.14,.86),(.36,.77),(.445,.65),(.64,.64),(.86,.85))
        p.oval(None,.505,.682,.164,.174,orchid,8)
        p.oval(None,.505,.682,.127,.144,"#5a477c",4)
        p.text("67",.47 if compact else .50,.672,171,cream,font=ITALIC,edge=ink,stroke=9)
        if not compact:
            p.text("SIX • SEVEN",.504,.833,39,green,font=MONO,edge=ink,stroke=3)
        for x,y in ((.27,.785),(.73,.754)):
            # Bent arrows nod to the alternating up/down gesture.
            p.polygon(green,(x-.03,y),(x+.028,y-.088),(x+.046,y-.024),(x+.034,y+.004),(x+.018,y-.035),(x-.014,y+.048))
    else:
        for y in (.16,.52,.86):
            p.polygon(ink,(.16,y-.102),(.79,y-.113),(.86,y+.052),(.80,y+.126),(.20,y+.110))
            p.polygon(orchid,(.18,y-.087),(.34,y-.098),(.30,y+.098),(.22,y+.097))
            p.polygon(green,(.71,y-.099),(.78,y-.100),(.84,y+.056),(.79,y+.105),(.76,y+.078))
            p.roof_text("67",.52,y,235,cream,font=ITALIC)
    return p.image


def lightning(surface, right):
    p = Panel(right)
    violet, mid, blue, white = "#1c1363", "#5b35bd", "#54deff", "#f3fbff"
    if surface == "side":
        p.polygon(violet,(.04,.80),(.29,.63),(.57,.53),(.91,.46),(.97,.67),(.80,.89),(.13,.96))
        crossed = ((.06,.87),(.28,.679),(.33,.75),(.53,.533),(.50,.681),(.68,.56),(.65,.69),(.93,.53))
        p.line(mid,67,*crossed)
        p.line(blue,24,*crossed)
        p.line(white,8,*crossed)
        branches = [
            ((.29,.70),(.31,.60),(.43,.58),(.46,.51)),
            ((.46,.70),(.42,.76),(.47,.80),(.42,.878),(.30,.918)),
            ((.68,.56),(.73,.51),(.77,.60),(.88,.54)),
            ((.65,.69),(.71,.74),(.70,.80),(.77,.89),(.85,.87)),
        ]
        for branch in branches:
            p.line(blue,14,*branch)
            p.line(white,4,*branch)
        p.text("ГРОЗА",.52,.851,55,white,font=ITALIC,edge=violet,stroke=5)
    else:
        p.polygon(violet,(.18,.03),(.79,.02),(.88,.24),(.64,.47),(.75,.73),(.63,.98),(.20,.99),(.26,.64),(.14,.43))
        main=((.57,.026),(.49,.15),(.66,.22),(.38,.41),(.56,.51),(.41,.70),(.49,.82),(.31,.96))
        p.line(mid,81,*main)
        p.line(blue,26,*main)
        p.line(white,8,*main)
        for branch in (((.49,.15),(.30,.18),(.19,.28)),((.56,.51),(.72,.58),(.79,.72)),((.41,.7),(.26,.71),(.19,.86))):
            p.line(blue,15,*branch)
            p.line(white,4,*branch)
    return p.image


def graffiti(surface, right):
    p = Panel(right)
    black, coral, white, mint, lilac = "#171324", "#ff4f79", "#fff3de", "#10e4b7", "#a58bfa"
    rng = random.Random(86)
    if surface == "side":
        p.polygon(black,(.087,.787),(.214,.708),(.394,.654),(.598,.533),(.91,.50),(.94,.88),(.71,.907),(.496,.931),(.25,.97),(.09,.94))
        p.polygon(lilac,(.10,.817),(.35,.699),(.62,.54),(.79,.608),(.97,.552),(.88,.764),(.61,.795),(.39,.931),(.11,.953))
        for _ in range(90):
            x = rng.uniform(.14,.92)
            y = rng.uniform(.55,.925)
            r = rng.uniform(.001,.009)
            p.oval(rng.choice((mint, coral, black, white)),x,y,r,r*1.6)
        for x,y in ((.313,.773),(.564,.743),(.595,.753),(.624,.745),(.667,.742),(.719,.751)):
            p.line(coral,10,(x,y),(x-.003,y+.072))
            p.oval(coral,x-.003,y+.073,.004,.012)
        for color,x,y,px in ((mint,.50,.686,147),(coral,.516,.666,147),(white,.501,.654,147)):
            p.text("ШУМ",x,y,px,color,font=ITALIC,edge=black,stroke=9)
        p.line(white,10,(.409,.52),(.371,.484),(.403,.478),(.407,.421),(.435,.473),(.478,.450),(.445,.517),(.409,.52))
    else:
        for y in (.155,.52,.87):
            p.polygon(black,(.14,y-.035),(.31,y-.118),(.78,y-.108),(.84,y+.086),(.41,y+.126),(.175,y+.104))
            for _ in range(28):
                x = rng.uniform(.16,.84)
                yy = y+rng.uniform(-.09,.09)
                r = rng.uniform(.002,.012)
                p.oval(rng.choice((coral,mint,lilac)),x,yy,r,r*.49)
            p.roof_text("ШУМ",.495,y,194,white,font=ITALIC,edge=coral,stroke=9)
    return p.image


def panel(model, design, surface, right=False):
    if design == "six-seven":
        return six_seven(surface, right, model == "ae86")
    if design == "lightning":
        return lightning(surface, right)
    if design == "street-graffiti":
        return graffiti(surface, right)
    if design in ("wolf", "cheremsha"):
        from meme_characters import draw
    else:
        from meme_seasonal import draw
    return draw(model, design, surface, right)


def sample(art, horizontal, vertical):
    pixels = np.asarray(art)
    return pixels[(vertical * (art.height - 1)).astype(int), (horizontal * (art.width - 1)).astype(int)]


def bake_model(model, designs, output):
    faces, xyz, normals, uv, _ = load_source(MODELS / ("ae86.glb" if model == "ae86" else f"{model}-rig.glb"), rig=model != "ae86")
    mask_name = "skyline" if model == "r34" else model
    with Image.open(ART / f"{mask_name}-paint-mask.webp") as saved_mask:
        mask = np.asarray(saved_mask.convert("L"), dtype=np.float32) / 255
    h, w = mask.shape
    position, normal, valid = rasterize_uv(faces, xyz, normals, uv, w, h)
    p = position[valid]
    n = normal[valid]
    coverage = mask[valid]
    box_min, box_max = xyz.min(axis=0), xyz.max(axis=0)
    x, y, z = np.clip((p - box_min) / (box_max - box_min), 0, 1).T
    padding = edge_padding(valid, 8)
    unused = (padding >= 0) & ~valid
    side_fade = np.clip((np.abs(n[:,0]) - .31) / .32, 0, 1)
    top_fade = np.clip((n[:,1] - .36) / .36, 0, 1)
    for design in designs:
        vertical = 1-y
        if model == "ae86":
            # The stock panda finish leaves a narrow band of painted metal above the cladding.
            vertical = np.clip((vertical - .436) * 1.6 + .67, 0, 1)
        left = sample(panel(model, design, "side"), z, vertical)
        right = sample(panel(model, design, "side", True), 1-z, vertical)
        side = np.where((n[:,0] < 0)[:,None], left, right)
        top = sample(panel(model, design, "top"), x, z)
        side_alpha, top_alpha = side[:,3] * side_fade, top[:,3] * top_fade
        rgba = np.where((top_alpha > side_alpha)[:,None], top, side)
        rgba[:,3] = np.round(np.maximum(top_alpha, side_alpha) * coverage).astype(np.uint8)
        atlas = np.zeros((h,w,4), dtype=np.uint8)
        atlas[valid] = rgba
        atlas[unused] = atlas.reshape(-1,4)[padding[unused]]
        file = output / f"{model}-{design}.webp"
        Image.fromarray(atlas).save(file, lossless=True, method=5)
        print(f"{model} · {design}: {np.count_nonzero(rgba[:,3]):,} decal texels, {file.stat().st_size:,} bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ART)
    parser.add_argument("--design", action="append", choices=DESIGNS, help="Bake only this design; repeat as needed")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    selected = args.design or list(DESIGNS)
    for model in dict.fromkeys(model for name in selected for model in DESIGNS[name]):
        bake_model(model, [name for name in selected if model in DESIGNS[name]], args.out)


if __name__ == "__main__":
    main()

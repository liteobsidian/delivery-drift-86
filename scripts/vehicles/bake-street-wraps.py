"""Bake the Street Pack or a manifest of authored panels into the game's livery textures."""
import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import random
import re
import runpy
from tempfile import NamedTemporaryFile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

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
MASKED_MODELS = {model for models in DESIGNS.values() for model in models}
LADA_MODEL = "vaz2107turbo"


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


def save_atlas(image, target):
    with NamedTemporaryFile(dir=target.parent, suffix=".webp", delete=False) as handle:
        temporary = Path(handle.name)
    try:
        image.save(temporary, format="WEBP", lossless=True, method=5)
        temporary.chmod(0o644)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


@dataclass(frozen=True)
class WrapProjection:
    valid: np.ndarray
    x: np.ndarray
    z: np.ndarray
    side_height: np.ndarray
    left: np.ndarray
    coverage: np.ndarray
    side_fade: np.ndarray
    top_fade: np.ndarray


def project_model(model):
    faces, xyz, normals, uv, _ = load_source(MODELS / f"{model}-rig.glb", rig=True)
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
    side_height = 1 - y
    if model == "ae86":
        # The panda cladding leaves a narrow strip of painted metal for the sides.
        side_height = np.clip((side_height - .436) * 1.6 + .67, 0, 1)
    side_fade = np.clip((np.abs(n[:,0]) - .31) / .32, 0, 1)
    top_fade = np.clip((n[:,1] - .36) / .36, 0, 1)
    return WrapProjection(valid, x, z, side_height, n[:, 0] < 0, coverage, side_fade, top_fade)


def bake_model(model, designs, output, panels_for=panel):
    # The hand-built Trueno has separate left, right and roof strips.
    # Route authored panels through its own UV projector too, so running
    # the Street Pack never overwrites the car with the legacy atlas.
    if model == "ae86":
        bake = runpy.run_path(str(Path(__file__).with_name("bake-ae86-wraps.py")))["bake"]
        for design in designs:
            def panel_image(surface, right, compact):
                return panels_for(model, design, surface, right)
            target = output / f"ae86-{design}.webp"
            bake("six-seven", panel_image).save(target, lossless=True, method=5)
            print(f"{target.name}: {target.stat().st_size:,} bytes")
        return
    projection = project_model(model)
    valid = projection.valid
    h, w = valid.shape
    padding = edge_padding(valid, 8)
    unused = (padding >= 0) & ~valid
    for design in designs:
        left = sample(panels_for(model, design, "side"), projection.z, projection.side_height)
        right = sample(panels_for(model, design, "side", True), 1 - projection.z, projection.side_height)
        side = np.where(projection.left[:, None], left, right)
        top = sample(panels_for(model, design, "top"), projection.x, projection.z)
        side_alpha, top_alpha = side[:, 3] * projection.side_fade, top[:, 3] * projection.top_fade
        rgba = np.where((top_alpha > side_alpha)[:,None], top, side)
        rgba[:,3] = np.round(np.maximum(top_alpha, side_alpha) * projection.coverage).astype(np.uint8)
        atlas = np.zeros((h,w,4), dtype=np.uint8)
        atlas[valid] = rgba
        atlas[unused] = atlas.reshape(-1,4)[padding[unused]]
        file = output / f"{model}-{design}.webp"
        save_atlas(Image.fromarray(atlas), file)
        print(f"{model} · {design}: {np.count_nonzero(rgba[:,3]):,} decal texels, {file.stat().st_size:,} bytes")


def draw_guides(model, output):
    projection = project_model(model)
    panels = (
        ("left", projection.z, projection.side_height, projection.side_fade * projection.left),
        ("right", 1 - projection.z, projection.side_height, projection.side_fade * ~projection.left),
        ("top", projection.x, projection.z, projection.top_fade),
    )
    width, height = SIZE
    for name, u, v, weight in panels:
        x = np.round(u * (width - 1)).astype(int)
        y = np.round(v * (height - 1)).astype(int)
        silhouette = np.zeros((height, width), dtype=np.uint8)
        paint = np.zeros_like(silhouette)
        np.maximum.at(silhouette, (y, x), np.round(np.sqrt(weight) * 190).astype(np.uint8))
        np.maximum.at(paint, (y, x), np.round(projection.coverage * weight * 255).astype(np.uint8))
        body = np.asarray(Image.fromarray(silhouette).filter(ImageFilter.MaxFilter(9)))
        mask = np.asarray(Image.fromarray(paint).filter(ImageFilter.MaxFilter(7)))
        canvas = np.zeros((height, width, 4), dtype=np.uint8)
        matte = mask.astype(np.float32) / 255
        canvas[:, :, :3] = [30, 41, 61] + matte[:, :, None] * [96, 178, 142]
        canvas[:, :, 3] = np.maximum(body, mask)
        Image.fromarray(canvas).save(output / f"{model}-{name}-guide.png", optimize=True)
    print(f"{model}: left, right and top guides")


def read_manifest(path):
    entries = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(entries, list) or not entries:
        raise ValueError("Manifest must be a non-empty JSON list")
    by_model = {}
    images = {}

    def load(entry, key, fallback=None):
        relative = entry.get(key, fallback)
        if not isinstance(relative, str) or not relative.strip():
            raise ValueError(f"{entry['model']}/{entry['id']}: missing {key} image path")
        source = (path.parent / relative).resolve()
        if source not in images:
            with Image.open(source) as image:
                images[source] = image.convert("RGBA")
        return images[source]

    for number, entry in enumerate(entries, start=1):
        if not isinstance(entry, dict):
            raise ValueError(f"Entry {number} must be a JSON object")
        model, design = entry.get("model"), entry.get("id")
        if not isinstance(model, str) or model not in MASKED_MODELS | {LADA_MODEL}:
            raise ValueError(f"Entry {number}: unknown model {model!r}")
        if not isinstance(design, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", design):
            raise ValueError(f"Entry {number}: id must use lowercase letters, digits and hyphens")
        group = by_model.setdefault(model, {})
        if design in group:
            raise ValueError(f"Duplicate wrap id for {model}: {design}")
        if model == LADA_MODEL:
            atlas = load(entry, "atlas")
            if atlas.size != (1536, 1280) or atlas.getchannel("A").getextrema() != (255, 255):
                raise ValueError(f"{model}/{design}: the 1536 × 1280 atlas must be opaque")
            group[design] = atlas.convert("RGB")
        else:
            group[design] = {"left": load(entry, "left"), "right": load(entry, "right", entry.get("left")),
                             "top": load(entry, "top")}
    return by_model


def bake_manifest(groups, output):
    def panels_for(model, design, surface, right=False):
        key = surface if surface == "top" else "right" if right else "left"
        return groups[model][design][key]

    for model, designs in groups.items():
        if model == LADA_MODEL:
            for design, atlas in designs.items():
                target = output / f"lada-{design}.webp"
                save_atlas(atlas, target)
                print(f"{model} · {design}: {target.stat().st_size:,} bytes")
        else:
            bake_model(model, designs, output, panels_for)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="Output directory (manifest default: a baked folder alongside it)")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--design", action="append", choices=DESIGNS, help="Bake only this built-in design; repeat as needed")
    source.add_argument("--manifest", type=Path, help="Bake a JSON list of authored panel image paths")
    source.add_argument("--guides", nargs="+", choices=sorted(MASKED_MODELS), help="Draw the requested models' drafting guides")
    args = parser.parse_args()
    output = args.out or (args.manifest.parent / "baked" if args.manifest else ART)
    if args.manifest:
        try:
            groups = read_manifest(args.manifest)
        except (OSError, ValueError) as error:
            parser.error(str(error))
        output.mkdir(parents=True, exist_ok=True)
        bake_manifest(groups, output)
        return
    if args.guides:
        output = args.out or Path("wrap-guides")
        output.mkdir(parents=True, exist_ok=True)
        for model in dict.fromkeys(args.guides):
            draw_guides(model, output)
        return
    output.mkdir(parents=True, exist_ok=True)
    selected = args.design or list(DESIGNS)
    for model in dict.fromkeys(model for name in selected for model in DESIGNS[name]):
        bake_model(model, [name for name in selected if model in DESIGNS[name]], output)


if __name__ == "__main__":
    main()

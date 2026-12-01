"""Screen-space illustration for the Wolf and Черемша wraps."""

from functools import lru_cache
from math import cos, pi, sin
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

SIZE = (1440, 640)
ASSETS = Path(__file__).with_name("character-art")
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
PAPER = "#f4dca6"
OXBLOOD = "#742327"


@lru_cache(maxsize=24)
def font(size, serif):
    face = "DejaVuSerifCondensed-Bold.ttf" if serif else "DejaVuSansCondensed-Bold.ttf"
    return ImageFont.truetype(str(FONT_DIR / face), size)


@lru_cache(maxsize=2)
def character(design):
    with Image.open(ASSETS / f"{design}.webp") as art:
        return art.convert("RGBA")


class Panel:
    def __init__(self, right):
        self.right = right
        self.image = Image.new("RGBA", SIZE)
        self.ink = ImageDraw.Draw(self.image)

    def xy(self, xy):
        x, y = xy
        return round((1 - x if self.right else x) * SIZE[0]), round(y * SIZE[1])

    def poly(self, fill, points):
        self.ink.polygon([self.xy(p) for p in points], fill=fill)

    def line(self, fill, width, points):
        self.ink.line([self.xy(p) for p in points], fill=fill, width=width, joint="curve")

    def ellipse(self, fill, x, y, rx, ry):
        endpoints = self.xy((x-rx, y-ry)), self.xy((x+rx, y+ry))
        (left, top), (right, bottom) = endpoints
        self.ink.ellipse((min(left, right), top, max(left, right), bottom), fill=fill)

    def star(self, fill, x, y, rx, ry, points=4, inset=.23):
        corners = []
        for i in range(2 * points):
            angle = i * pi / points - pi / 2
            radius = 1 if i % 2 == 0 else inset
            corners.append((x + rx * cos(angle) * radius, y + ry * sin(angle) * radius))
        self.poly(fill, corners)

    def stamp(self, art, x, y, width, height, reverse=False):
        if self.right and reverse:
            art = ImageOps.mirror(art)
        art = art.resize((width, height), Image.Resampling.LANCZOS)
        px, py = self.xy((x, y))
        self.image.alpha_composite(art, (px - width // 2, py - height // 2))

    def text(self, value, x, y, fill, size, *, stroke=None, width=None, serif=False):
        face = font(size, serif)
        outline = 3 if stroke else 0
        left, top, right, bottom = face.getbbox(value, stroke_width=outline)
        art = Image.new("RGBA", (right - left + 2, bottom - top + 2))
        ImageDraw.Draw(art).text((1-left, 1-top), value, font=face, fill=fill,
                                 stroke_width=outline, stroke_fill=stroke)
        self.stamp(art, x, y, width or art.width, art.height)


def wolf_side(p):
    p.poly("#292641", [(0,.75),(.15,.74),(.27,.57),(.49,.54),(.67,.46),(.82,.49),
                        (.88,.57),(.98,.51),(.98,.77),(.82,.87),(.58,.93),(.27,.90),(.02,.94)])
    p.poly("#4d3e74", [(.08,.84),(.33,.75),(.52,.79),(.62,.67),(.8,.71),(.94,.62),
                        (.78,.80),(.60,.82),(.52,.94),(.31,.86)])
    p.ellipse("#8c76c5", .574, .650, .105, .222)
    p.ellipse("#cbb8ea", .574, .650, .096, .205)
    p.ellipse("#b299db", .595, .700, .052, .111)
    for x, y, r in [(.29,.64,.016),(.48,.60,.011),(.74,.59,.017),(.83,.53,.013),
                    (.36,.76,.006),(.91,.67,.011),(.72,.80,.007)]:
        p.star("#f5ecff", x, y, r, r*3.0)
    p.stamp(character("wolf"), .574, .648, 218, 263, reverse=True)
    p.text("АУФ", .382, .675, "#f5efff", 110, stroke="#231b34", width=236)
    p.text("СВОЯ СТАЯ", .382, .804, "#dfcafa", 30, stroke="#231b34", width=145)
    p.line("#eee2ff", 5, [(.12,.83),(.25,.78),(.34,.86),(.49,.86)])
    p.line("#bba0f3", 7, [(.74,.82),(.86,.74),(.97,.73)])


def wolf_top(p):
    p.poly("#292641", [(.30,.015),(.70,.015),(.72,.078),(.91,.167),(.77,.305),
                        (.62,.36),(.38,.36),(.23,.305),(.09,.167),(.28,.078)])
    p.ellipse("#9e87d1", .50, .164, .277, .112)
    p.ellipse("#d7c6f4", .50, .164, .255, .102)
    p.stamp(character("wolf"), .52, .158, 672, 154)
    p.poly("#69538c", [(.14,.425),(.46,.395),(.86,.464),(.84,.590),(.51,.667),(.17,.595)])
    p.text("АУФ", .50, .512, "#f5efff", 65, stroke="#231b34", width=535)
    p.star("#f9e9ff", .17, .495, .095, .039)
    p.star("#f9e9ff", .85, .545, .086, .033)
    p.line("#ccadff", 3, [(.14,.908),(.53,.808),(.84,.869),(.62,.946),(.21,.954)])


def cheremsha_side(p):
    p.poly(OXBLOOD, [(.012,.76),(.16,.71),(.24,.56),(.37,.52),(.46,.47),(.67,.48),
                      (.86,.40),(.991,.47),(.991,.84),(.75,.83),(.59,.96),(.29,.95),(.08,.97)])
    p.poly(PAPER, [(.115,.87),(.23,.64),(.32,.61),(.344,.55),(.41,.568),(.49,.52),
                   (.563,.52),(.568,.45),(.74,.49),(.77,.45),(.938,.48),(.82,.64),
                   (.85,.72),(.72,.75),(.69,.85),(.44,.90),(.33,.86),(.28,.92)])
    p.ellipse("#bb4933", .575, .656, .086, .187)
    p.ellipse("#d85a3b", .575, .656, .075, .162)
    for x, y, r in [(.32,.671,.011),(.39,.614,.007),(.748,.628,.019),(.861,.533,.013)]:
        p.star("#9c352c", x, y, r, r*3.0, points=5, inset=.40)
    p.stamp(character("cheremsha"), .578, .624, 216, 248, reverse=True)
    p.poly("#dfac60", [(.272,.78),(.405,.743),(.703,.747),(.742,.845),(.55,.875),(.32,.867)])
    p.text("ЧЕРЕМША", .510, .813, "#251819", 76, width=435, serif=True)
    p.text("НЕ СПЕША", .795, .695, "#67282a", 26, width=105, serif=True)
    p.line("#541d22", 5, [(.29,.852),(.52,.880),(.68,.852)])
    p.line("#e8a65b", 7, [(.07,.934),(.25,.917),(.46,.952),(.59,.921),(.71,.893)])


def cheremsha_top(p):
    p.poly(OXBLOOD, [(.14,.040),(.89,.040),(.89,.188),(.80,.298),(.22,.312),(.11,.224)])
    p.poly(PAPER, [(.22,.059),(.817,.056),(.878,.145),(.747,.279),(.21,.258),(.131,.172)])
    p.ellipse("#b74931", .50, .162, .229, .101)
    p.stamp(character("cheremsha"), .526, .152, 590, 149)
    p.star("#8a3325", .245, .095, .053, .023, points=5, inset=.40)
    p.star("#8a3325", .752, .226, .048, .021, points=5, inset=.40)
    p.poly(PAPER, [(.11,.422),(.83,.421),(.92,.463),(.86,.592),(.29,.623),(.117,.570)])
    p.poly("#deb56f", [(.146,.488),(.863,.487),(.847,.583),(.21,.603)])
    p.text("ЧЕРЕМША", .509, .505, "#4c2025", 54, width=850, serif=True)
    p.text("НЕ СПЕША", .516, .581, "#4c2025", 22, width=393, serif=True)
    p.star("#c7623a", .51, .88, .22, .074, points=5, inset=.40)


def draw(model, design, surface, right=False):
    """Draw a panel in car-normalized coordinates before projection to UV."""
    if design not in {"wolf", "cheremsha"}:
        raise ValueError(f"Unknown character design: {design}")
    if surface not in {"side", "top"}:
        raise ValueError(f"Unknown projection surface: {surface}")
    panel = Panel(right and surface == "side")
    composition = {
        ("wolf", "side"): wolf_side,
        ("wolf", "top"): wolf_top,
        ("cheremsha", "side"): cheremsha_side,
        ("cheremsha", "top"): cheremsha_top,
    }
    composition[design, surface](panel)
    return panel.image

"""Original wrapping-paper, ice-rave and punk-zine vehicle panels."""
import math
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

SIZE = (1440, 640)
FONT_ROOT = "/usr/share/fonts/truetype/dejavu"


@lru_cache(maxsize=24)
def font(size, face):
    return ImageFont.truetype(f"{FONT_ROOT}/{face}.ttf", size)


class Panel:
    def __init__(self, right):
        self.image = Image.new("RGBA", SIZE)
        self.draw = ImageDraw.Draw(self.image)
        self.right = right

    def point(self, x, y):
        return round((1 - x if self.right else x) * SIZE[0]), round(y * SIZE[1])

    def poly(self, color, points):
        self.draw.polygon([self.point(*point) for point in points], fill=color)

    def path(self, color, width, points):
        self.draw.line([self.point(*point) for point in points], fill=color, width=width, joint="curve")

    def ellipse(self, color, x, y, rx, ry):
        ax, ay = self.point(x - rx, y - ry)
        bx, by = self.point(x + rx, y + ry)
        self.draw.ellipse((min(ax, bx), ay, max(ax, bx), by), fill=color)

    def text(self, value, x, y, size, color, face="DejaVuSans-Bold", outline=None):
        self.draw.text(self.point(x, y), value, font=font(size, face), anchor="mm", fill=color,
                       stroke_width=2 if outline else 0, stroke_fill=outline)

    def star(self, color, x, y, rx, ry):
        self.poly(color, [(x, y - ry), (x + .22 * rx, y - .20 * ry), (x + rx, y),
                          (x + .22 * rx, y + .20 * ry), (x, y + ry),
                          (x - .22 * rx, y + .20 * ry), (x - rx, y), (x - .22 * rx, y - .20 * ry)])


CRANBERRY = "#781329"
VERMILION = "#ed3e45"
CREAM = "#ffebca"
GOLD = "#ffee97"
DEEP_GOLD = "#f4b657"
ROSE = "#ff7874"
GIFT_INK = "#44181d"


def bow(panel, x, y, width, height):
    def points(*pairs):
        return [(x + a * width, y + b * height) for a, b in pairs]

    panel.poly(GIFT_INK, points((-.19,.06),(.17,.05),(.48,.72),(.13,.60),(.03,.91),
                                (-.10,.59),(-.39,.79),(-.56,.74)))
    panel.poly(DEEP_GOLD, points((-.16,.06),(-.02,.16),(-.15,.59),(-.46,.69),(-.33,.42)))
    panel.poly(DEEP_GOLD, points((.03,.15),(.18,.05),(.45,.66),(.20,.56),(.11,.76)))
    panel.poly(GIFT_INK, points((-.02,-.26),(-.31,-.59),(-.75,-.78),(-.98,-.66),(-1,-.28),
                                (-.82,-.08),(-.41,.03),(-.13,-.04)))
    panel.poly(GIFT_INK, points((.01,-.26),(.31,-.63),(.76,-.77),(.95,-.65),(1,-.30),
                                (.85,-.10),(.46,.02),(.12,-.06)))
    panel.poly(VERMILION, points((-.07,-.24),(-.33,-.55),(-.77,-.72),(-.93,-.62),(-.94,-.30),
                                 (-.79,-.15),(-.45,-.03),(-.18,-.08)))
    panel.poly(VERMILION, points((.08,-.24),(.32,-.57),(.75,-.71),(.90,-.62),(.94,-.31),
                                 (.80,-.17),(.45,-.04),(.16,-.09)))
    panel.poly(ROSE, points((-.91,-.56),(-.75,-.62),(-.40,-.48),(-.23,-.27),(-.52,-.41),(-.81,-.49)))
    panel.poly(ROSE, points((.22,-.27),(.40,-.49),(.75,-.61),(.89,-.53),(.72,-.52),(.47,-.44)))
    panel.poly(CRANBERRY, points((-.83,-.33),(-.56,-.21),(-.29,-.23),(-.15,-.13),(-.47,-.11),(-.77,-.21)))
    panel.poly(CRANBERRY, points((.83,-.34),(.54,-.22),(.27,-.23),(.15,-.13),(.44,-.11),(.77,-.23)))
    panel.poly(GIFT_INK, points((-.20,-.26),(.17,-.28),(.25,-.13),(.16,.10),(-.12,.15),(-.26,-.04)))
    panel.poly(GOLD, points((-.16,-.23),(.14,-.24),(.21,-.13),(.13,.07),(-.10,.10),(-.21,-.04)))
    panel.poly(DEEP_GOLD, points((-.18,-.02),(.17,-.07),(.13,.07),(-.10,.10)))


def gift(panel, surface):
    if surface == "side":
        panel.poly(CRANBERRY, [(.105,.69),(.248,.57),(.340,.56),(.428,.48),(.627,.47),(.704,.50),
                               (.90,.47),(.95,.60),(.87,.75),(.72,.80),(.612,.88),(.330,.89),(.12,.85)])
        panel.poly(CREAM, [(.24,.70),(.35,.58),(.408,.482),(.622,.48),(.693,.57),(.82,.56),
                           (.87,.647),(.785,.728),(.662,.787),(.584,.827),(.358,.828),(.24,.788)])
        panel.poly(VERMILION, [(.01,.81),(.27,.75),(.42,.70),(.52,.67),(.681,.62),(.879,.59),
                               (.97,.54),(.99,.59),(.865,.64),(.703,.687),(.535,.724),
                               (.365,.788),(.20,.83),(.01,.87)])
        panel.path(DEEP_GOLD, 5, [(.035,.837),(.24,.798),(.432,.741),(.631,.681),(.84,.633),(.978,.566)])
        for x, y, scale in ((.27,.673,.7),(.327,.747,.6),(.37,.588,.8),(.635,.545,1.0),
                            (.665,.734,.7),(.72,.606,.6),(.80,.661,.45),(.871,.554,.7)):
            panel.star(DEEP_GOLD, x, y, .017 * scale, .032 * scale)
        bow(panel, .509, .638, .125, .132)
        panel.poly(GIFT_INK, [(.389,.747),(.613,.747),(.64,.773),(.612,.821),(.392,.821),(.374,.785)])
        panel.text("ПОДАРОК", .504, .782, 47, CREAM, "DejaVuSerif-Bold")
    elif surface == "top":
        panel.poly(VERMILION, [(.19,.035),(.34,.021),(.70,.71),(.69,.915),(.59,.955),(.53,.75)])
        panel.poly(CREAM, [(.235,.028),(.285,.024),(.65,.713),(.665,.929),(.62,.95),(.59,.75)])
        panel.path(DEEP_GOLD, 7, [(.305,.031),(.717,.80),(.715,.91)])
        panel.poly(CREAM, [(.20,.154),(.74,.079),(.82,.16),(.747,.292),(.23,.331),(.17,.265)])
        for x, y, scale in ((.235,.202,.7),(.735,.2,.9),(.272,.278,.5),(.659,.296,.55),
                            (.37,.554,.65),(.67,.591,.70),(.477,.697,.65),(.653,.88,.8)):
            panel.star(ROSE, x, y, .030 * scale, .055 * scale)
        bow(panel, .488, .222, .247, .120)
        bow(panel, .523, .579, .195, .108)
        panel.text("ДЛЯ ТЕБЯ", .527, .355, 60, CREAM, "DejaVuSerif-Bold", GIFT_INK)
    elif surface == "rear":
        panel.poly(CRANBERRY, [(.12,.6),(.86,.61),(.91,.70),(.76,.80),(.22,.80),(.09,.71)])
        bow(panel, .49, .708, .20, .11)


ICE_NAVY = "#213575"
ICE_DEEP = "#101c4b"
ICE_BLUE = "#4c8fff"
ICE_CYAN = "#7deaff"
ICE_WHITE = "#f2fbff"
ICE_VIOLET = "#b99fff"


def crystal(panel, x, y, rx, ry):
    spike = [(0,-1),(.12,-.42),(.28,-.65),(.31,-.44),(.47,-.39),(.28,-.21),
             (.53,-.17),(.92,-.34),(.75,-.056),(1,0),(.75,.056),(.92,.34),(.53,.17),
             (.28,.21),(.47,.39),(.31,.44),(.28,.65),(.12,.42),(0,1),(-.12,.42),
             (-.28,.65),(-.31,.44),(-.47,.39),(-.28,.21),(-.53,.17),
             (-.92,.34),(-.75,.056),(-1,0),(-.75,-.056),(-.92,-.34),(-.53,-.17),
             (-.28,-.21),(-.47,-.39),(-.31,-.44),(-.28,-.65),(-.12,-.42)]
    for color, scale in ((ICE_DEEP, 1.15), (ICE_BLUE, 1.08), (ICE_CYAN, 1.02), (ICE_WHITE, .92)):
        panel.poly(color, [(x + u * rx * scale, y + v * ry * scale) for u, v in spike])
    panel.star(ICE_BLUE, x, y, rx * .25, ry * .35)
    panel.ellipse(ICE_WHITE, x, y, rx * .05, ry * .09)


def firework(panel, x, y, rx, ry):
    for i, size in enumerate((.9,.76,.98,.79,.87,.66,1,.72,.93,.80,.85,.67,.9,.83)):
        angle = math.tau * i / 14
        sx, sy = math.cos(angle) * rx, math.sin(angle) * ry
        color = (ICE_WHITE, ICE_CYAN, ICE_VIOLET)[i % 3]
        panel.path(ICE_BLUE, 11, [(x + sx * .18, y + sy * .18), (x + sx * size * .82, y + sy * size * .82)])
        panel.path(color, 6, [(x + sx * .23, y + sy * .23), (x + sx * size * .81, y + sy * size * .81)])
        panel.star(color, x + sx * size, y + sy * size, .014, .022)
    panel.star(ICE_WHITE, x, y, rx * .19, ry * .26)


def ice(panel, surface):
    if surface == "side":
        panel.poly(ICE_DEEP, [(.151,.76),(.281,.615),(.351,.549),(.458,.488),(.632,.46),(.744,.52),
                              (.911,.59),(.875,.719),(.700,.837),(.331,.875),(.162,.844)])
        panel.poly(ICE_NAVY, [(.165,.783),(.289,.643),(.408,.553),(.613,.49),(.752,.55),(.882,.60),
                              (.827,.697),(.692,.813),(.34,.851),(.17,.842)])
        for x, y, scale in ((.253,.752,.51),(.754,.578,.64),(.808,.667,.48)):
            firework(panel, x, y, .078 * scale, .119 * scale)
        for x, y, scale in ((.35,.729,.65),(.391,.573,.75),(.617,.542,.72),
                            (.662,.632,.86),(.684,.745,.58),(.843,.559,.45)):
            panel.star(ICE_CYAN, x, y, .028 * scale, .055 * scale)
        crystal(panel, .504, .607, .112, .110)
        panel.poly(ICE_BLUE, [(.351,.762),(.388,.724),(.613,.724),(.659,.763),(.615,.812),(.390,.812)])
        panel.poly(ICE_DEEP, [(.362,.762),(.392,.735),(.609,.735),(.645,.763),(.605,.800),(.394,.800)])
        panel.text("ICE PARTY", .501, .769, 51, ICE_WHITE, "DejaVuSans-BoldOblique")
    elif surface == "top":
        for x, y, scale in ((.30,.158,.9),(.682,.274,.83),(.66,.533,.66),(.33,.664,.58),(.546,.890,.78)):
            firework(panel, x, y, .23 * scale, .146 * scale)
        crystal(panel, .479, .215, .275, .122)
        crystal(panel, .488, .556, .230, .097)
        for x, y, scale in ((.235,.337,1),(.761,.147,.7),(.28,.446,.66),(.711,.658,.7),(.66,.79,.48)):
            panel.star(ICE_WHITE, x, y, .045 * scale, .028 * scale)
        panel.text("ICE PARTY", .49, .697, 62, ICE_WHITE, "DejaVuSans-BoldOblique", ICE_DEEP)
    elif surface == "rear":
        crystal(panel, .49, .63, .18, .14)
        panel.star(ICE_CYAN, .20, .68, .035, .043)
        panel.star(ICE_VIOLET, .79, .68, .035, .043)


PLUM = "#27222e"
PAPER = "#e7e3cf"
ASPHALT = "#100e16"
ACID = "#d0f94a"
LAVENDER = "#b79dec"
DULL = "#655675"


def skull(panel, x, y, width, height):
    def points(*pairs):
        return [(x + a * width, y + b * height) for a, b in pairs]

    panel.poly(ASPHALT, points((-.87,-.57),(-.40,-1),(.41,-.92),(.96,-.52),(.97,.24),(.50,.50),
                               (.47,.96),(-.45,.96),(-.53,.50),(-.95,.28)))
    panel.poly(PAPER, points((-.75,-.49),(-.35,-.84),(.36,-.79),(.80,-.42),(.80,.18),(.39,.39),
                             (.36,.76),(-.34,.78),(-.39,.41),(-.77,.23)))
    panel.poly(ASPHALT, points((-.65,-.27),(-.18,-.2),(-.23,.12),(-.57,.14),(-.70,-.06)))
    panel.poly(ASPHALT, points((.64,-.25),(.17,-.18),(.23,.14),(.56,.10),(.68,-.08)))
    panel.poly(ASPHALT, points((0,.03),(.13,.31),(-.12,.31)))
    panel.path(LAVENDER, 8, points((-.26,-.73),(-.41,-.59),(-.22,-.54),(-.29,-.36)))
    for i in (-.22, 0, .22):
        panel.path(ASPHALT, 5, points((i,.57),(i,.81)))
    panel.path(ACID, 10, points((.39,-.27),(.60,-.04)))
    panel.path(ACID, 10, points((.61,-.28),(.37,-.04)))


def checker_cuff(panel, x, y, dx, dy):
    for i in range(6):
        for j in range(3):
            if (i + j) % 2:
                continue
            x0, y0 = x + i * dx - j * .19 * dx, y + j * dy - i * .12 * dy
            panel.poly(PAPER, [(x0,y0),(x0 + dx,y0 - .12 * dy),
                               (x0 + .81 * dx,y0 + .88 * dy),(x0 - .19 * dx,y0 + dy)])


def pin(panel, x, y, width, height):
    contour = [(x-width,y),(x-width*.7,y-height*.76),(x+width*.50,y-height),
               (x+width*.83,y-height*.54),(x+width*.88,y+height*.19),
               (x+width*.67,y+height*.45),(x+width*.44,y+height*.22),
               (x-width*.72,y+height*.06)]
    panel.path(ASPHALT, 19, contour)
    panel.path(LAVENDER, 11, contour)
    panel.path(PAPER, 7, [(x+width*.63,y+height*.45),(x+width*.29,y+height*.44),
                          (x-width*.77,y+height*.09)])


def punk(panel, surface):
    if surface == "side":
        panel.poly(ASPHALT, [(.12,.687),(.294,.598),(.322,.543),(.434,.561),(.484,.496),
                              (.580,.528),(.70,.479),(.718,.53),(.91,.584),(.878,.785),
                              (.73,.84),(.612,.811),(.537,.898),(.384,.854),(.32,.888),(.13,.795)])
        panel.poly(DULL, [(.147,.77),(.291,.698),(.419,.730),(.623,.585),(.847,.558),
                          (.895,.604),(.693,.662),(.572,.817),(.303,.802),(.191,.838)])
        checker_cuff(panel, .242, .733, .020, .032)
        checker_cuff(panel, .713, .616, .016, .030)
        panel.poly(LAVENDER, [(.356,.66),(.57,.609),(.638,.626),(.628,.726),(.665,.752),
                               (.498,.797),(.389,.796),(.376,.751)])
        panel.poly(ACID, [(.37,.646),(.56,.620),(.625,.635),(.616,.718),(.653,.748),
                           (.502,.772),(.395,.776),(.389,.736)])
        panel.text("НЕФОР", .472, .698, 79, ASPHALT, "DejaVuSans-BoldOblique")
        skull(panel, .631, .691, .042, .087)
        pin(panel, .46, .824, .084, .047)
        for x, y, scale in ((.316,.64,.5),(.581,.568,.8),(.763,.732,.55),(.825,.654,.50)):
            panel.star(ACID, x, y, .022*scale, .037*scale)
    elif surface == "top":
        panel.poly(ASPHALT, [(.155,.075),(.305,.057),(.430,.117),(.687,.085),(.766,.190),
                              (.683,.307),(.523,.349),(.213,.29),(.166,.233)])
        panel.poly(DULL, [(.184,.164),(.697,.088),(.742,.151),(.663,.229),(.213,.274),(.222,.219)])
        checker_cuff(panel, .215, .292, .053, .023)
        skull(panel, .488, .207, .236, .113)
        pin(panel, .489, .568, .258, .069)
        panel.poly(ACID, [(.282,.62),(.715,.621),(.695,.690),(.310,.710),(.265,.670)])
        panel.text("НЕФОР", .494, .659, 89, ASPHALT, "DejaVuSans-BoldOblique")
        checker_cuff(panel, .375, .854, .049, .021)
        panel.star(ACID, .684, .919, .058, .041)
    elif surface == "rear":
        checker_cuff(panel, .23, .64, .09, .038)
        pin(panel, .55, .773, .19, .053)


DRAWERS = {"gift-run": gift, "ice-party": ice, "nefor": punk}


def draw(model, design, surface, right=False):
    """Render a panel in the vehicle baker's side/top/rear screen coordinates."""
    panel = Panel(right and surface == "side")
    DRAWERS[design](panel, surface)
    return panel.image

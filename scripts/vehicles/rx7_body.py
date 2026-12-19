"""FD body sections. Dimensions are millimetres in (lateral, rearward, height)."""
import math

from mathutils import Vector
from mathutils.bvhtree import BVHTree


def smooth(x):
    t = min(1., max(0., x))
    return t * t * (3 - 2 * t)


def lid_weight(x, d, h):
    # The upper fender runs continuously through the closed pop-up door.
    return (smooth((x - 340) / 110) * smooth((795 - x) / 85)
            * smooth((d - 1550) / 130) * smooth((2050 - d) / 90)
            * smooth((h - 555) / 55))


def fair_body(points):
    for p in points:
        x, d, h = abs(p.x) * 1000, p.y * 1000, p.z * 1000
        # Flatten the lump at the number plate mount on the nose.
        if d > 2140 and x < 200 and 400 < h < 570:
            p.y = min(d, 2179 - .00024*x*x - .005*(h-476)**2) / 1000
        if 665 < d < 830 and 860 < h < 910 and x < 640:
            # Lower the old bright wipers behind the new frit at the cowl.
            p.z -= .028 * smooth((d-665)/80)
        if d > 1600 and h < 230:
            # Tuck the old, irregular chin up inside the new splitter.
            p.z = .205 + max(0, h-200)*.00050
            if d > 2040:
                p.y -= .042 * smooth((230 - h) / 20)
            elif x > 750:
                p.x *= 1 - .042*smooth((230 - h)/25)
        t = lid_weight(x, d, h)
        if t:
            crown = 743 - .284*(d-1750) - .00063*(d-1750)**2 - .00066*(x-549)**2
            p.z += t * (crown - h) / 1000


def lid_normal(position, normal):
    """Use the derivative of the new lid surface in game space."""
    x, h, d = (a * 1000 for a in position)
    t = lid_weight(abs(x), -d, h)
    if not t or normal[1] < .35:
        return normal
    n = Vector((.00132 * (abs(x)-549) * (1 if x > 0 else -1), 1,
                -.284 - .00126*(-d-1750)))
    return Vector(normal).lerp(n.normalized(), t).normalized()


# Linear colours are baked per vertex so the many small inserts share a draw.
SEAL = (.006, .008, .012)
BLACK = (.014, .018, .025)
CARBON = (.028, .035, .044)
ALLOY = (.48, .54, .60)
SMOKE = (.066, .082, .10)
RUBY = (.52, .006, .011)
WINE = (.14, .002, .005)
AMBER = (.96, .24, .012)


class Batch:
    def __init__(self):
        self.vertices, self.faces, self.colors = [], [], []

    def grid(self, rows, color, outward, closed=False):
        """Connect matched stations. Choose winding once per mirrored patch."""
        start = len(self.vertices)
        n = len(rows[0])
        for row in rows:
            assert len(row) == n
            self.vertices.extend(Vector(v) for v in row)
        faces = []
        for j in range(len(rows)-1):
            for i in range(n if closed else n-1):
                a = start + j*n + i
                b = start + j*n + (i+1) % n
                faces.append((a, b, b+n, a+n))
        # The Blender Y reflection reverses winding.
        if outward:
            a, b, c, _ = (self.vertices[i] for i in faces[len(faces)//2])
            if (b-a).cross(c-a).dot(Vector(outward)) > 0:
                faces = [f[::-1] for f in faces]
        self.faces.extend(faces)
        self.colors.extend([color] * len(faces))

    def export(self, make_mesh, mat):
        verts = [(x/1000, -d/1000, h/1000) for x, d, h in self.vertices]
        obj = make_mesh(mat.name, None, verts, self.faces, mat, True)
        if len(set(self.colors)) > 1:
            attr = obj.data.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
            for poly, color in zip(obj.data.polygons, self.colors):
                for i in poly.loop_indices:
                    attr.data[i].color = (*color, 1)


def samples(n):
    return [i/n for i in range(n+1)]


def glazing(glass, trim, detail):
    # Curved screen and fastback hatch. Each row gives edge width, centre
    # station, edge setback, centre height and crown across half the glass.
    for front, sections in (
        (True, [(703,-885,298,849,27), (677,-829,274,886,31),
                (650,-712,226,948,32), (622,-563,168,1013,43),
                (595,-428,124,1073,45), (568,-301,80,1124,46),
                (551,-200,46,1168,50), (535,-136,34,1184,37),
                (518,-99,32,1189,35)]),
        (False, [(497,790,0,1192,27), (512,839,0,1186,31),
                 (502,931,-4,1151,45), (506,1070,-26,1094,54),
                 (508,1220,-76,1029,63), (505,1376,-71,960,40),
                 (493,1456,-66,926,21)])):
        normal = (0, -1 if front else 1, 1)
        rows = [[(u*w, d+b*u*u, h-c*u*u) for u in [2*t-1 for t in samples(16)]]
                for w, d, b, h, c in sections]
        trim.grid(rows[:2], SEAL, normal)
        glass.grid(rows[1:-1], BLACK, normal)
        trim.grid(rows[-2:], SEAL, normal)
    for s in (-1, 1):
        # Tumblehome increases towards the roof. Split the little fixed
        # quarter light from the opening door glass with a satin upright.
        sections = [(-429,824,-365,915), (-327,828,-274,980),
                    (-190,834,-160,1047), (-83,841,-64,1105),
                    (38,847,47,1147), (150,853,153,1163),
                    (307,863,303,1169), (416,868,443,1167),
                    (470,871,544,1155), (492,873,570,1148),
                    (607,881,609,1100), (682,886,644,1030),
                    (732,889,694,936)]
        def column(d, low, rear, top):
            return [(s*(738-.46*(h-830)-.00031*(h-830)**2),
                     d+t*(rear-d), h)
                    for t in samples(5) for h in (low+(top-low)*t,)]
        cols = [column(*station) for station in sections]
        glass.grid(cols[:9], BLACK, (s,0,0))
        trim.grid(cols[8:], BLACK, (s,0,0))
        for i in (0,-1):
            edge = [col[i] for col in cols]
            trim.grid([edge, [(x+s*3,d,h+(-12 if i == 0 else 9)) for x,d,h in edge]],
                      SEAL, (s,0,0))
        # Tucked door release on the rear quarter pillar.
        def pull(u,v,r):
            height = 977+v
            return (s*(672-.57*v+r),612+u+.17*v,height)
        surround(detail, pull, oval(12,.5), [(34,39,2),(27,33,6),(23,29,8)],
                 [SEAL,SMOKE,BLACK], (s,0,0))


def bodywork(shell, make_mesh, material):
    glass, trim, detail = Batch(), Batch(), Batch()
    glazing(glass, trim, detail)
    tree = BVHTree.FromPolygons([v.co for v in shell.data.vertices],
                               [p.vertices[:] for p in shell.data.polygons])
    nose(trim, detail, tree)
    tail(trim, detail)
    glass.export(make_mesh, material("rx7_glass", (.022,.043,.066), .28, .18, True))
    trim.export(make_mesh, material("rx7_trim", (1,1,1), .15, .41, True))
    detail.export(make_mesh, material("rx7_detail", (1,1,1), .48, .23, True))


def oval(n=20, power=1):
    """Superellipse for fluted openings and lens bezels."""
    def root(v):
        return math.copysign(abs(v)**power, v)
    return [(root(math.cos(a)), root(math.sin(a)))
            for a in (math.tau*i/n for i in range(n))]


def surround(batch, project, contour, layers, colors, facing):
    """Step concentric sections from the outer seat to the face of an insert."""
    rows = [[project(u*w, v*h, relief) for u, v in contour] for w, h, relief in layers]
    for outer, inner, color in zip(rows, rows[1:], colors):
        batch.grid([outer, inner], color, facing, True)
    # Triangle fan for the reflective centres. Leave the intake mouths open.
    if len(colors) == len(rows):
        start = len(batch.vertices)
        center = project(0, 0, layers[-1][-1])
        ring = rows[-1]
        batch.vertices.extend(Vector(p) for p in [center, *ring])
        for i in range(len(ring)):
            face = (start, start+1+i, start+1+(i+1) % len(ring))
            a, b, c = (batch.vertices[j] for j in face)
            batch.faces.append(face[::-1] if (b-a).cross(c-a).dot(Vector(facing)) > 0 else face)
            batch.colors.append(colors[-1])


def nose(trim, detail, tree):
    front = (0,-1,0)
    # A thin swept blade with an upturn at each end. The corners turn
    # under the bumper well ahead of the tyre, including at full lock.
    chin = [(0,2180,0), (150,2174,0), (300,2156,0), (392,2140,0),
            (446,2123,7), (540,2100,10), (638,2060,15), (720,2021,17),
            (784,1980,13), (817,1935,9), (835,1875,6), (837,1765,5),
            (830,1668,4)]
    for s in (-1,1):
        def blade(extension, high):
            return [(s*(x+extension*max(0,(x-710)/125)),
                     -d-extension*min(1,(d-1668)/290), high+rise)
                    for x, d, rise in chin]
        trim.grid([blade(-65,238),blade(-10,225),blade(2,197),blade(4,187)], CARBON, (s,-1,1))
        trim.grid([blade(4,187),blade(3,165),blade(-4,161)], BLACK, (s,-1,0))
        trim.grid([blade(-4,161),blade(-85,168)], SEAL, (0,0,-1))
        # Close the rear edge of the splitter against the painted return.
        trim.grid([[(s*x,-d,h) for x,d,h in row] for row in [
            [(830,1668,168),(837,1765,169),(835,1875,171)],
            [(819,1668,225),(821,1765,227),(817,1875,230)],
            [(793,1668,250),(793,1765,249),(781,1875,246)]]], BLACK, (s,0,0))
        # Pop-up perimeter measured in plan on the original paint atlas.
        loop = [(441,1958),(441,1974),(450,1986),(468,1990),(512,1982),
                (559,1968),(609,1950),(650,1932),(679,1910),(698,1880),
                (711,1840),(720,1798),(724,1731),(720,1708),(707,1697),
                (677,1692),(578,1690),(496,1690),(472,1694),(462,1706),
                (457,1740),(451,1828),(446,1902)]
        def on_lid(x,d):
            loc = tree.ray_cast((s*x/1000,d/1000,1.3),(0,0,-1))[0]
            return (s*x,-d,1000*loc.z+3)
        rows = [[on_lid(578+(x-578)*k,1840+(d-1840)*k) for x,d in loop]
                for k in (1.025,.974)]
        trim.grid(rows, SEAL, (0,0,1), True)
        # Clear corner lenses with a narrow amber outboard reflector.
        def marker(u,v,r):
            x = 585+u
            return s*x, -2190+.26e-3*x*x+240*(x/1000)**6-r, 507+v+.11*u
        surround(detail, marker, oval(24,.58),
                 [(135,48,-17),(131,46,3),(121,36,7),(115,31,9),(98,25,11)],
                 [SEAL, BLACK, SMOKE, ALLOY, (.66,.76,.83)], front)
        surround(detail, lambda u,v,r: marker(99+u,v,r), oval(12,.6),
                 [(13,24,12),(10,22,14)], [WINE,AMBER], front)
        # Blade along the lower edge of the sill and its kicked rear end.
        sill = [(-865,811,185),(-788,842,179),(-515,851,180),
                (0,853,181),(445,859,183),(655,872,199),(739,863,228)]
        trim.grid([[(s*(x+dx),d,h+dh) for d,x,h in sill] for dx,dh in
                   [(-45,19),(10,4),(12,-4),(10,-17),(-53,-20)]], CARBON, (s,0,0))

    # Small enamel rotor crest on the original bonnet badge seat.
    def bonnet(u,v,r):
        x = u
        d = 2068-v*.82
        p = tree.ray_cast((x/1000,d/1000,1.3),(0,0,-1))[0]
        return x,-d,1000*p.z+r
    rotor = [(math.cos(a)*(1+.12*math.sin(3*a)),math.sin(a)*(1+.12*math.sin(3*a)))
             for a in (i*math.tau/18 for i in range(18))]
    surround(detail,bonnet,rotor,[(46,43,2),(42,39,6),(36,33,8),(15,14,9),(11,10,9)],
             [SEAL,ALLOY,BLACK,ALLOY,SEAL], (0,-1,1))
    # Ribbed central cooler and separate brake cooling ducts.
    for s in (-1,0,1):
        def duct(u,v,r):
            if s:
                x = 565+u+.15*v
                return s*x, -(2118-.00031*x*x+.48*v+r), 336+v
            x = u*(1+.00088*v)
            return x, -(2143-.00022*x*x+.30*v+r), 337+v
        w, h = (124,68) if s else (369,73)
        surround(trim, duct, oval(24,.48),
                 [(w+10,h+9,-21),(w+3,h,1),(w-5,h-6,-1),(w-18,h-14,-52)],
                 [BLACK, CARBON, SEAL, SEAL], front)
        for v in ([-25,12] if s else [-46,-27,-8,11,30,49]):
            length = w-23-abs(v)*.42
            trim.grid([[duct(length*(2*t-1),v+dh,r) for t in samples(6)]
                       for dh,r in [(-5,-41),(0,-36),(4,-41)]],
                      CARBON if s else SMOKE, front)


def tail(trim, detail):
    back = (0,1,0)

    def backlight(x,h,r=0):
        return x, 2189 - .000157*x*x - 135*(x/1000)**6 - .14*(h-757) - 34*smooth((abs(x)-692)/67)+r, h

    for s in (-1,1):
        # The black FD garnish spans the centre, curves around both corners
        # and pinches into the shoulder as it clears the outer reflectors.
        profile = [(0,699,844),(142,699,840),(239,695,837),(303,689,834),
                   (375,681,834),(438,680,835),(518,681,836),(595,683,835),
                   (649,689,831),(691,699,824),(722,717,811),(741,742,787),
                   (745,757,771)]
        def strip(t, depth):
            return [backlight(s*x, lo+(hi-lo)*t, depth) for x,lo,hi in profile]
        trim.grid([strip(0,-102), strip(0,-3), strip(.04,0)],
                  SEAL, (0,1,-1))
        detail.grid([strip(.04,0), strip(.5,1), strip(.96,0)], BLACK, back)
        trim.grid([strip(.96,0),strip(1,-4),strip(1,-116)], SEAL, (0,1,1))
        # Twin circular ruby optics within each smoked outer housing.
        for center in (430,590):
            surround(detail, lambda u,v,r: backlight(s*(center+u),757+v,r),
                     oval(24), [(76,73,2),(72,70,6),(65,64,5),(61,60,10),
                                (50,49,14),(43,42,12),(35,34,10),(25,24,13)],
                     [SEAL,SMOKE,WINE,RUBY,(.81,.022,.013),WINE,(.38,.006,.008),RUBY], back)
        for x,color in ((318,ALLOY),(693,AMBER)):
            surround(detail, lambda u,v,r: backlight(s*(x+u),744+v,r),
                     oval(12,.55), [(28,16,2),(24,12,6)], [SMOKE,color],back)

        # Wraparound reflector set into the original rear side recess.
        def reflector(u,v,r):
            return s*(801-.278*u+r),1756+u+v*.45,487+v
        surround(detail,reflector,oval(20,.44),
                 [(135,48,-42),(132,44,1),(125,38,5),(117,31,6)],
                 [SEAL, BLACK, WINE, RUBY], (s,0,0))
        # Roll the lower apron in to a finned tray, with a circular cut
        # and polished double-wall outlet on each side.
        stations = [(0,357,2140),(140,354,2138),(265,354,2127),
                    (344,365,2119),(407,378,2110),(473,382,2103),
                    (526,375,2095),(588,354,2082),(652,315,2056),
                    (716,274,1976),(767,247,1876),(795,232,1744)]
        def apron(dy, fraction):
            return [(s*x,d+dy,h+(190-h)*fraction) for x,h,d in stations]
        trim.grid([apron(-122,0),apron(9,0),apron(14,.05)],CARBON,(0,1,1))
        trim.grid([apron(14,.05),apron(1,.51),apron(-39,.93),apron(-51,1)],
                  BLACK,back)
        trim.grid([apron(-51,1),[(x,1615,193) for x,_,_ in apron(0,1)]], SEAL, (0,0,-1))
        trim.grid([[(s*x,d,h) for x,d,h in row] for row in [
            [(795,1744,232),(767,1876,247),(716,1976,274),(652,2056,315)],
            [(786,1675,265),(731,1796,283),(679,1936,302),(649,2012,346)]]], BLACK, (s,0,1))
        # Close off the outer return, keeping the tray aft of the rear tyre.
        trim.grid([[(s*795,d,h) for d,h in row] for row in [
            [(1615,193),(1693,190),(1705,193),(1745,211),(1758,230)],
            [(1615,281),(1693,270),(1705,260),(1745,253),(1758,244)]]], BLACK, (s,0,0))
        # Extend the floor and terminate it against the underside.
        trim.grid([[(s*x,d,h) for x,d,h in row] for row in [
            [(0,2089,190),(265,2076,190),(526,2044,190),(716,1925,190)],
            [(0,1820,254),(265,1820,254),(526,1820,254),(723,1792,255)]]], SEAL, (0,0,1))
        for x in (106,269,606):
            fin = [(1908,211),(2102,270),(2119,194),(2104,170),(1962,168)]
            rim = [[(s*(x+offset),d-(x/80)**2,h) for d,h in fin] for offset in (-6,6)]
            trim.grid(rim,CARBON,back,True)
            for row,offset in zip(rim,(-1,1)):
                trim.grid([[row[0], row[1]],[row[3],row[2]]],CARBON,(s*offset,0,0))
        def tip(u,v,r):
            return s*(474+u),2118+r+.12*v,275+v
        surround(detail,tip,oval(24),[(87,87,-37),(80,80,0),(71,71,13),
                 (70,70,45),(66,66,50),(59,59,50),(56,56,46),(55,55,-4)],
                 [SEAL,SEAL,SMOKE,ALLOY,(.64,.68,.73),SMOKE,BLACK,SEAL],back)

    # A rotary medallion and narrow, recessed high-level stop lamp.
    rotor = [(math.cos(a)*(1+.12*math.sin(3*a)),math.sin(a)*(1+.12*math.sin(3*a)))
             for a in (i*math.tau/18 for i in range(18))]
    surround(detail,lambda u,v,r: backlight(u,772+v,r),rotor,
             [(36,31,3),(33,29,6),(27,24,7),(13,12,8),(9,9,8)],
             [SEAL, ALLOY, BLACK, ALLOY, SEAL],back)
    surround(detail,lambda u,v,r:(u,2095-.00008*u*u+r,1023+v), oval(16,.4),
             [(181,14,-10),(179,13,2),(170,9,3)], [SEAL,WINE,RUBY],back)

    # Replace the illegible painted plate with a small recessed 086 plate.
    plate = lambda u,v,r: (u,2140+r,622+v)
    surround(trim,plate,oval(20,.27),[(211,74,-30),(204,71,0),(182,56,4)],
             [SEAL,BLACK,(.55,.60,.63)],back)
    for x,segments in ((-65,'abcefg'),(0,'abcdefg'),(65,'acdefg')):
        for name,(u,v,w,h) in zip('abcdefg',[(0,36,20,5),(21,18,5,16),(21,-18,5,16),
                                            (0,0,20,5),(0,-36,20,5),(-21,-18,5,16),(-21,18,5,16)]):
            if name in segments:
                trim.grid([[plate(x+u+i*w,v+j*h,6) for i in (-1,1)] for j in (-1,1)],BLACK,back)

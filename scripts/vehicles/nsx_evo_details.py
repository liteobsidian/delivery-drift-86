"""Evo IX and NA1 coachwork. Sections in Blender millimetres, nose +Y."""
from math import cos, sin, tau

from wheel_geometry import material, mesh

BLACK = 0x090D13
SEAL = 0x161C23
CARBON = 0x262F39
STEEL = 0x566370
ALLOY = 0xA9BAC6
BRIGHT = 0xE2F0FA
RUBY = 0x710B1B
RED = 0xD51729
AMBER = 0xEB7722


class Batch:
    """One indexed mesh per finish. Duplicate edges only between patches."""
    def __init__(self):
        self.vertices, self.faces, self.colors = [], [], []

    def grid(self, rows, color, reverse=False, closed=False):
        first = len(self.vertices)
        n = len(rows[0])
        for row in rows:
            self.vertices.extend(tuple(v * .001 for v in p) for p in row)
            self.colors.extend([color] * n)
        for k in range(first, len(self.vertices) - n, n):
            for i in range(n if closed else n - 1):
                a, b = k + i, k + (i + 1) % n
                face = (a, b, b + n, a + n)
                self.faces.append(face[::-1] if reverse else face)

    def export(self, name, tinted=False):
        mat = material(name, (1, 1, 1), .25, .21 if tinted else .36)
        tree = mat.node_tree
        vertex = tree.nodes.new("ShaderNodeVertexColor")
        vertex.layer_name = "Finish"
        tree.links.new(vertex.outputs["Color"], tree.nodes["Principled BSDF"].inputs["Base Color"])
        obj = mesh(name, None, self.vertices, self.faces, mat, smooth=True)
        layer = obj.data.color_attributes.new(name="Finish", type="BYTE_COLOR", domain="POINT")
        for item, rgb in zip(layer.data, self.colors):
            item.color_srgb = tuple(((rgb >> shift) & 255) / 255 for shift in (16, 8, 0)) + (1,)
        obj.data.update()


def span(lo, hi, count):
    return [lo + (hi - lo) * i / count for i in range(count + 1)]


class Panel:
    """Map ruled strips, bezels and rolled edges onto a curved panel."""
    def __init__(self, batch, surface, reverse=False):
        self.batch, self.surface, self.reverse = batch, surface, reverse

    def strip(self, profile, color, depth=0, rows=1, skirt=0, glass=None):
        grid = [[self.surface(x, a + (b - a) * t, depth) for x, a, b in profile]
                for t in span(0, 1, rows)]
        (glass or self.batch).grid(grid, color, self.reverse)
        if skirt:
            perimeter = (grid[0][:-1] + [r[-1] for r in grid[:-1]] +
                         grid[-1][:0:-1] + [r[0] for r in grid[:0:-1]])
            edge = [(x, a) for x, a, b in profile[:-1]]
            x, a, b = profile[-1]
            edge.extend((x, z) for z in span(a, b, rows)[:-1])
            edge.extend((x, b) for x, a, b in profile[:0:-1])
            x, a, b = profile[0]
            edge.extend((x, z) for z in span(b, a, rows)[:-1])
            inside = [self.surface(x, z, depth - skirt) for x, z in edge]
            self.batch.grid([inside, perimeter], SEAL, self.reverse, True)

    def rect(self, x, z, w, h, color, depth=0, n=1, skirt=0):
        self.strip([(u, z-h/2, z+h/2) for u in span(x-w/2, x+w/2, n)],
                   color, depth, skirt=skirt)

    def ring(self, x, z, rx, rz, sections, count=16):
        previous = None
        for radius, d, color in sections:
            line = [self.surface(x + rx * radius * cos(a), z + rz * radius * sin(a), d)
                    for a in span(0, tau, count)[:-1]]
            if previous:
                self.batch.grid([previous, line], color, self.reverse, True)
            previous = line


def end_panel(trim, front, depth, side=1):
    return Panel(trim, lambda x, z, d: (side*x, (1 if front else -1)*(depth(x, z)+d), z),
                 front == (side > 0))


def greenhouse(trim, glass, evo):
    # Longitudinal stations at the belt and roof rail. Each pane has its own
    # smooth normals, separated by the B pillar and fixed quarter light.
    if evo:
        frame = [(-1215, 996, 1065), (-1170, 978, 1143), (-1030, 974, 1295),
                 (-952, 972, 1351), (-850, 970, 1387), (-660, 966, 1400),
                 (-320, 957, 1402), (-90, 951, 1390), (100, 946, 1361),
                 (255, 942, 1306), (490, 935, 1172), (760, 928, 1001), (875, 926, 943)]
        panes = [
            [(-1188, 1008, 1058), (-1144, 998, 1135), (-1040, 995, 1253), (-970, 993, 1314)],
            [(-940, 992, 1330), (-844, 989, 1362), (-700, 986, 1374),
             (-535, 982, 1378), (-370, 978, 1378)],
            [(-237, 974, 1376), (-80, 970, 1365), (95, 965, 1336), (242, 961, 1285),
             (426, 956, 1181), (579, 952, 1085), (720, 949, 994)]]
        def width(y, z):
            t = (z - 1000) / 400
            return 735 - 109*t - 25*t*t - .000004*y*y + max(0, 975-z)*.64
    else:
        frame = [(-558, 855, 875), (-461, 851, 1114), (-430, 850, 1167),
                 (-222, 841, 1173), (-30, 833, 1173), (150, 826, 1167),
                 (315, 819, 1083), (530, 810, 969), (772, 803, 834), (806, 802, 812)]
        panes = [[(-516, 875, 901), (-449, 872, 1069), (-414, 870, 1132), (-399, 870, 1134)],
                 [(-356, 868, 1143), (-210, 861, 1147), (-32, 853, 1148),
                  (143, 845, 1142), (305, 839, 1061), (503, 832, 956), (661, 824, 868)]]
        def width(y, z):
            return 779 - .73*(z-802) - .055*y + .05*max(0, -y-300)
    for side in (-1, 1):
        window = Panel(trim, lambda y, z, d: (side*(width(y, z)+d), y, z), side < 0)
        window.strip(frame, SEAL, rows=5, skirt=80)
        for pane in panes:
            window.strip(pane, 0x1B2C3B, 5, rows=5, glass=glass)
        window.strip([(y, a, a+7) for y, a, b in frame], STEEL, 4)
    # Cambered windscreen and rear screen, narrowed at the roof.
    for rear in (False, True):
        if evo:
            base, top, w0, w1 = ((-1668, -1110, 615, 539) if rear else (1011, 308, 688, 548))
            def height(x, y):
                if rear:
                    return 1133 + .58*(y+1630) - .000169*x*x
                return 952 - .69*(y-1000) - .000055*(y-1000)**2 - .000088*x*x
        elif not rear:
            base, top, w0, w1 = 964, 230, 725, 500
            def height(x, y):
                return 875 - .475*(y-900) - .000169*x*x - .000074*(y-595)**2
        else:
            continue
        def screen(u, v, d):
            x = u * (w0+(w1-w0)*v)
            y = base + (top-base)*v + (1 if rear else -1)*(105-56*v)*u*u
            return (x, y, height(x, y)+d)
        panel = Panel(trim, screen, not rear)
        panel.strip([(u, 0, 1) for u in span(-1, 1, 14)], SEAL, 10, rows=6, skirt=37)
        panel.strip([(u, .046, .967) for u in span(-.967, .967, 14)],
                    0x1B2D3C, 15, rows=6, glass=glass)


def registration(trim, evo):
    # Recessed plate carrier, bright pressed border and three stamped digits.
    z, depth = (505, 2233) if evo else (487, 2193)
    p = end_panel(trim, False, lambda x, h: depth)
    w = 481 if evo else 422
    p.rect(0, z, w, 149, BLACK, 0, 5, skirt=68)
    p.rect(0, z, w-15, 133, STEEL, 4, 5)
    p.rect(0, z, w-23, 125, 0xDCE2DF, 6, 5)
    for x, segments in zip((-78, 0, 78), ("abcdef", "abcdefg", "acdefg")):
        for i, key in enumerate("abcdefg"):
            if key not in segments:
                continue
            dx, dz = [(0, 40), (23, 20), (23, -20), (0, -40),
                      (-23, -20), (-23, 20), (0, 0)][i]
            p.rect(x+dx, z+dz, 48 if not dx else 12, 12 if not dx else 37, SEAL, 9)
    for side in (-1, 1):
        p.rect(side*(w/2-37), z+32, 12, 10, STEEL, 9)
        p.rect(side*(w/2-55), z-29, 42, 9, RED if evo else 0x245493, 9)


def lower_valance(trim, evo):
    # Ramped lower return with a rolled upper lip and tapered vertical strakes.
    if evo:
        profile = [(0, 233, 407), (170, 234, 407), (334, 242, 408),
                   (415, 262, 427), (548, 265, 427), (634, 280, 390), (687, 316, 366)]
        def depth(x, z):
            return 2254 - .000211*x*x - max(0, 400-z)*.41 - .71*max(0, abs(x)-570)
    else:
        profile = [(0, 211, 401), (221, 212, 401), (255, 216, 441), (339, 223, 442),
                   (428, 239, 440), (550, 246, 440), (689, 256, 434), (784, 290, 420),
                   (816, 336, 396)]
        def depth(x, z):
            return 2196 - .000074*x*x - max(0, 436-z)*.31 - .55*max(0, abs(x)-745)
    contour = [(-x, a, b) for x, a, b in profile[:0:-1]] + profile
    p = end_panel(trim, False, depth)
    p.strip(contour, CARBON, rows=4, skirt=158)
    p.strip([(x, b-16, b) for x, a, b in contour], BLACK, 6)
    p.strip([(x, a, a+24) for x, a, b in contour], BLACK, 11, skirt=14)
    p.strip([(x, a+23, a+28) for x, a, b in contour], STEEL, 12)
    z = 329 if evo else 342
    for side in (-1, 1):
        pod = end_panel(trim, False, depth, side)
        start, end = (385, 582) if evo else (407, 692)
        pod.strip([(start, z-30, z+30), (start+32, z-68, z+66),
                   (end-34, z-68, z+66), (end, z-33, z+30)], BLACK, 12, rows=2)
        for x in ([484] if evo else [499, 604]):
            # Outer sleeve, rolled polished lip, inner bevel and dark bore.
            d = depth(x, z) + (55 if evo else 58)
            pipe = end_panel(trim, False, lambda x, z: d, side)
            pipe.ring(x, z, 68 if evo else 49, 62 if evo else 45, [
                (1, -130, None), (1, -13, STEEL), (1, -4, ALLOY),
                (.955, 0, BRIGHT), (.826, 0, ALLOY), (.79, -8, STEEL),
                (.77, -32, BLACK), (.01, -33, BLACK)])
        for x in (136, 318):
            # Two-sided fin with a light-catching edge.
            bottom = (204 if evo else 187) + (x-136)*.09
            base = depth(x, bottom)
            section = [(base-260, bottom+23), (base+8, bottom),
                       (base+65, bottom+122), (base-260, bottom+152)]
            a, b, c, f = [(side*x, -y, h) for y, h in section]
            other = [(side*(x+14), -y, h) for y, h in section]
            trim.grid([[a, b], [f, c]], BLACK, side < 0)
            trim.grid([other[:2], other[3:1:-1]], SEAL, side > 0)
            trim.grid([[a, b, c, f], other], CARBON, side < 0, True)
    p.rect(0, z-9, 168, 52, BLACK, 10, 4)
    p.rect(0, z-9, 151, 34, RUBY, 14, 4)
    p.rect(0, z-6, 134, 12, RED, 17, 4)


def evo_rear(trim):
    # The upper deck has a distinct step above the licence recess.
    trunk = end_panel(trim, False, lambda x, z: 2174 - .00016*x*x)
    trunk.rect(0, 997, 233, 34, RUBY, 0, 4, skirt=28)
    trunk.rect(0, 997, 201, 15, RED, 4, 4)
    trunk.rect(0, 876, 618, 12, CARBON, 3, 8, skirt=26)
    for side in (-1, 1):
        # The outer edge of the lamp turns sharply around the quarter panel.
        def depth(x, z):
            return 2186 - .000155*x*x - .24*(z-835) - .84*max(0, x-660) - 1.2*max(0, x-711)
        p = end_panel(trim, False, depth, side)
        p.strip([(493, 831, 843), (531, 829, 969), (556, 828, 982),
                 (638, 827, 972), (662, 826, 959), (710, 825, 925),
                 (741, 824, 901), (783, 827, 867)], SEAL, rows=3, skirt=68)
        p.strip([(511, 842, 852), (544, 839, 954), (567, 838, 969),
                 (630, 837, 960), (660, 837, 945), (710, 836, 910),
                 (737, 836, 890), (769, 838, 863)], RUBY, 6, rows=3)
        p.strip([(523, 849, 866), (547, 850, 925), (572, 851, 923),
                 (576, 852, 870)], ALLOY, 10)
        p.ring(634, 897, 54, 54, [(1, 8, None), (.94, 12, ALLOY),
                                   (.86, 13, RUBY), (.70, 16, RED), (.06, 17, 0xA60716)])
        p.strip([(693, 850, 893), (711, 849, 885), (741, 848, 861)], RED, 11)
        p.rect(626, 844, 127, 6, RED, 9, 3)


def nsx_rear(trim):
    # Continuous smoked ribbon with twin red chambers and clear reverse strips.
    def depth(x, z):
        return 2134 - .000067*x*x - .103*(z-675) - .58*max(0, abs(x)-776)
    p = end_panel(trim, False, depth)
    profile = [(0, 644, 823), (176, 644, 823), (357, 644, 823), (514, 644, 823),
               (674, 645, 822), (776, 646, 813), (803, 646, 782), (838, 653, 694)]
    p.strip([(-x, a, b) for x, a, b in profile[:0:-1]]+profile, BLACK, rows=3, skirt=70)
    p.rect(0, 734, 714, 142, 0x401527, 3, 8)
    p.rect(0, 732, 670, 75, 0x241C27, 6, 8)
    for side in (-1, 1):
        lens = end_panel(trim, False, depth, side)
        lens.rect(395, 734, 68, 139, STEEL, 5)
        for h in (685, 717, 749, 781):
            lens.rect(395, h, 65, 26, ALLOY, 8)
        lens.strip([(436, 660, 810), (585, 660, 810), (713, 660, 809),
                    (776, 661, 803), (795, 661, 778), (824, 665, 700)], RUBY, 5, rows=2)
        for i in range(3):
            z = 676 + i*47
            lens.strip([(450, z, z+29), (581, z, z+29), (716, z, z+29),
                        (771, z+1, z+28), (813-17*i, z+3, z+18)], RED, 10)
            lens.rect(603, z+23, 290, 4, 0xFF6061, 13, 4)
        lens.rect(199, 736, 270, 7, RUBY, 9, 4)
    # Centre badge in the full-width panel.
    p.rect(0, 735, 82, 61, ALLOY, 10)
    p.rect(0, 735, 72, 51, RUBY, 14)
    for x in (-19, 19):
        p.rect(x, 735, 8, 41, BRIGHT, 17)
    p.rect(0, 735, 36, 8, BRIGHT, 17)


def evo_front(trim):
    # Intercooler behind the bumper bridge. The outer ducts have their own
    # angled vanes, set further back than the central fins.
    core = end_panel(trim, True, lambda x, z: 2150 - .00032*x*x)
    core.rect(0, 382, 638, 172, BLACK, 0, 8)
    for z in range(312, 458, 20):
        core.rect(0, z, 572, 11, STEEL, 6, 6)
        core.rect(0, z+5, 572, 3, ALLOY, 7, 6)
    for side in (-1, 1):
        core.rect(side*281, 382, 25, 151, CARBON, 9)
        core.rect(side*191, 382, 12, 151, SEAL, 9)
        duct = end_panel(trim, True, lambda x, z: 2167 - .31*x, side)
        duct.strip([(414, 307, 453), (655, 304, 455), (751, 327, 426)], BLACK)
        for z in (338, 386, 434):
            duct.strip([(420, z-6, z+4), (563, z-10, z+1), (722, z-14, z-5)],
                       CARBON, 16, skirt=24)
        grille = end_panel(trim, True, lambda x, z: 2156 - .15*x, side)
        grille.strip([(19, 713, 738), (76, 596, 739), (245, 601, 741),
                      (306, 650, 742), (388, 724, 743)], BLACK, rows=2)
        for i in range(4):
            grille.rect(177, 617+31*i, 165+36*i, 6, CARBON, 8, 3)
        slot = end_panel(trim, True, lambda x, z: 2251 - .00047*x*x, side)
        slot.rect(164, 523, 239, 31, BLACK, 0, 5, skirt=50)
        slot.rect(164, 527, 220, 4, STEEL, 4, 5)

        def depth(x, z):
            return 2066 - .5*(x-505) - .00065*(x-505)**2 - .33*(z-666) - 1.15*max(0, x-739)
        lamp = end_panel(trim, True, depth, side)
        lamp.strip([(374, 589, 609), (449, 590, 735), (484, 590, 750),
                    (605, 590, 753), (716, 587, 757), (744, 583, 746),
                    (789, 581, 723), (807, 580, 635)], SEAL, rows=3, skirt=52)
        lamp.strip([(395, 601, 612), (458, 602, 726), (483, 602, 739),
                    (614, 601, 742), (715, 598, 746), (740, 596, 733),
                    (780, 593, 711), (796, 591, 631)], STEEL, 4, rows=2)
        for x, z, r in [(505, 666, 55), (640, 684, 62)]:
            lamp.ring(x, z, r, r*.88, [(1, 6, None), (.86, 11, BLACK),
                (.77, 14, BRIGHT), (.64, 13, ALLOY), (.48, 14, STEEL),
                (.33, 17, 0xABCADC), (.03, 19, BRIGHT)])
        lamp.strip([(688, 603, 616), (725, 603, 646), (739, 603, 659), (761, 602, 672),
                    (788, 599, 627)], AMBER, 15)
        lamp.strip([(420, 603, 608), (555, 604, 613), (671, 603, 614)], ALLOY, 9)
    # Three rhombi set into the centre post of the split grille.
    badge = end_panel(trim, True, lambda x, z: 2195 - .32*(z-640))
    badge.strip([(-18, 691, 692), (0, 661, 720), (18, 691, 692)], RED, 8, skirt=28)
    for s in (-1, 1):
        badge.strip([(s*2, 659, 660), (s*19, 630, 660),
                     (s*36, 630, 660), (s*53, 630, 631)][::s], RED, 9, skirt=29)
    hood = Panel(trim, lambda x, y, d: (x, y, 1239 - .193*y - .00006*x*x + d))
    hood.strip([(x, 1365, 1786-.0009*x*x) for x in span(-310, 310, 8)], BLACK, skirt=62)
    for y in (1427, 1510, 1593, 1676):
        hood.rect(0, y, 571, 23, CARBON, 10, 8, skirt=12)


def nsx_front(trim):
    # NA1 marker lamps follow the swept plan of the nose below the pop-ups.
    for side in (-1, 1):
        lamp = end_panel(trim, True, lambda x, z: 2197 - .39*(x-385) - .00045*(x-385)**2, side)
        lamp.strip([(393, 424, 473), (424, 415, 487), (570, 416, 494),
                    (709, 419, 502), (740, 430, 486)], SEAL, skirt=78)
        lamp.strip([(412, 430, 468), (442, 426, 477), (569, 427, 483),
                    (648, 429, 487)], ALLOY, 6)
        lamp.strip([(656, 429, 487), (705, 431, 491), (729, 440, 482)], AMBER, 6)
        lamp.rect(533, 463, 213, 8, BRIGHT, 9, 3)
        intake = end_panel(trim, True, lambda x, z: 2164 - .54*(x-400), side)
        intake.strip([(416, 336, 351), (490, 260, 355), (690, 263, 350), (730, 317, 346)],
                     BLACK, skirt=108)
        for z in (288, 321):
            intake.rect(585, z, 207, 10, CARBON, 10, 3, skirt=22)
    mouth = end_panel(trim, True, lambda x, z: 2177 - .00019*x*x)
    mouth.strip([(-370, 241, 268), (-333, 241, 410), (-144, 241, 414),
                 (0, 241, 414), (144, 241, 414), (333, 241, 410), (370, 241, 268)],
                BLACK, rows=2, skirt=130)
    for i in range(5):
        mouth.rect(0, 260+i*32, 671-12*i, 10, STEEL if i == 2 else CARBON, 7, 6, skirt=10)
    for x in (-242, -104, 104, 242):
        mouth.rect(x, 326, 11, 155, SEAL, 12)
    # Recessed engine cover vents between the two rear buttresses.
    deck = Panel(trim, lambda x, y, d: (x, y, 907-.019*(y+1330)+d))
    for side in (-1, 1):
        deck.rect(side*194, -1100, 332, 470, BLACK, 5, 3, skirt=32)
        for i in range(6):
            deck.rect(side*194, -1288+72*i, 315, 33, CARBON, 14, 3, skirt=14)


def finish_body(name):
    evo = name == "evo"
    trim, glass = Batch(), Batch()
    greenhouse(trim, glass, evo)
    registration(trim, evo)
    lower_valance(trim, evo)
    if evo:
        evo_rear(trim)
        evo_front(trim)
    else:
        nsx_rear(trim)
        nsx_front(trim)
    trim.export(name + "_trim")
    glass.export(name + "_tinted_glass", tinted=True)

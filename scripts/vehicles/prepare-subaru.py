"""Build the 2005 Impreza WRX STI GDB from measured sections and original meshes.

Blender axes are X right, Y forward, Z up. glTF exports X right, -Z forward, Y up.
Run with: blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-subaru.py
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import lathe, material, mesh

OUTPUT = Path(__file__).resolve().parents[2] / "src/assets/vehicles2/subaru-rig.glb"
AXLES = {"F": (1.310, .745), "R": (-1.230, .7475)}
TIRE_RADIUS = .316
WHEEL_ARCH = {"F": .396, "R": .360}
SILL_HEIGHT = .205

# y, fender width, shoulder height, hood/deck height on the centerline
BODY_SECTIONS = (
    (-2.190, .795, .810, .840), (-2.153, .839, .838, .866),
    (-2.070, .857, .855, .878), (-1.940, .863, .866, .889),
    (-1.730, .858, .874, .896), (-1.440, .870, .876, .905),
    (-1.220, .874, .880, .909), (-.975, .865, .882, .909),
    (-.710, .847, .883, .914), (-.420, .837, .883, .918),
    ( .140, .834, .882, .926), ( .640, .840, .881, .934),
    ( .898, .854, .874, .923), (1.190, .870, .870, .908),
    (1.445, .867, .856, .890), (1.705, .852, .836, .864),
    (1.920, .826, .803, .834), (2.095, .815, .769, .805),
    (2.167, .787, .777, .832), (2.190, .773, .770, .823),
)

# y, x at beltline, z at beltline, x at roof edge, z at roof edge
CABIN_SECTIONS = (
    (-1.604, .695, .875, .617, .901),
    (-1.430, .741, .878, .581, .981),
    (-1.220, .767, .885, .565, 1.111),
    (-.980, .781, .890, .545, 1.249),
    (-.778, .785, .891, .553, 1.342),
    (-.612, .786, .892, .566, 1.388),
    (-.287, .788, .893, .574, 1.411),
    ( .020, .792, .895, .582, 1.409),
    ( .308, .794, .900, .594, 1.383),
    ( .479, .797, .903, .608, 1.322),
    ( .635, .790, .904, .635, 1.198),
    ( .824, .763, .901, .666, 1.053),
    ( .976, .731, .899, .697, .890),
)


def group(name, parent=None, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    return obj


def section_at(sections, y):
    for start, end in zip(sections, sections[1:]):
        if y <= end[0]:
            blend = (y - start[0]) / (end[0] - start[0])
            return tuple(a + (b - a) * blend for a, b in zip(start[1:], end[1:]))
    return sections[-1][1:]


def regular_normals(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()


def solid(name, front, depth, finish, *, parent=None, bevel=0):
    """Extrude a polygon, with winding corrected for either side of the car."""
    stride = len(front)
    faces = [tuple(range(stride)), tuple(range(2 * stride - 1, stride - 1, -1))]
    faces.extend((i, (i + 1) % stride, (i + 1) % stride + stride, i + stride) for i in range(stride))
    obj = mesh(name, parent, [*front, *(tuple(Vector(point) + Vector(depth)) for point in front)], faces, finish)
    regular_normals(obj)
    if bevel:
        rounding = obj.modifiers.new("Machined edge", "BEVEL")
        rounding.width = bevel
        rounding.segments = 1 if bevel < .007 else 2
    return obj


def surface(name, rows, finish, *, smooth=False):
    width = len(rows[0])
    faces = [(a, a + 1, a + width + 1, a + width)
             for station in range(len(rows) - 1)
             for row in range(width - 1)
             for a in (station * width + row,)]
    return mesh(name, None, [point for row in rows for point in row], faces, finish, smooth)


def tube(name, points, finish, radius=.004):
    """A narrow weather seal or seam with a closed four-sided cross section."""
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = radius
    data.bevel_resolution = 0
    data.use_fill_caps = True
    spline = data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for item, point in zip(spline.points, points):
        item.co = (*point, 1)
    data.materials.append(finish)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return obj


def arch_height(y):
    height = SILL_HEIGHT + .065 * max(0, (abs(y) - 1.77) / .42) ** 2
    for axle, (center, _) in AXLES.items():
        radius = WHEEL_ARCH[axle]
        delta = y - center
        if abs(delta) < radius:
            height = max(height, TIRE_RADIUS + math.sqrt(radius ** 2 - delta ** 2))
    return height


def body_half(y):
    width, shoulder, bonnet = section_at(BODY_SECTIONS, y)
    arch = arch_height(y)
    # A separate drawn-in arch lip follows the wheel opening. The body side
    # tightens toward the rockers and keeps a defined shoulder across the doors.
    low_width = width - (.042 if arch < .28 else .003)
    return [
        (low_width - .017, y, arch),
        (low_width, y, arch + .019),
        (width - .021, y, arch + (shoulder - arch) * .40),
        (width, y, max(shoulder - .124, arch + (shoulder - arch) * .60)),
        (width - .014, y, shoulder - .034),
        (width - .090, y, shoulder + .004),
        (width * .69, y, shoulder * .38 + bonnet * .62),
        (width * .34, y, shoulder * .13 + bonnet * .87),
        (0, y, bonnet),
    ]


def fascia_depth(x, z, front=True):
    """Wrap the corners from the bumper center into the wheel arches."""
    lateral = abs(x) / .80
    corner_sweep = (.153 if front else .086) * lateral ** 3.8
    lower_roll = .037 * max(0, (.43 - z) / .21) ** 2
    return 2.190 - corner_sweep - lower_roll


def rounded_ends(x, y, z):
    blend = max(0, (abs(y) - 1.86) / .330) ** 1.6
    return (x, y + math.copysign(blend * (2.190 - fascia_depth(x, z, y > 0)), -y), z)


def bumper_cap(name, edge, front, paint):
    """Create the curved fascia with no long diagonals across the nose."""
    direction = 1 if front else -1
    cross = edge + [(x, 0, edge[0][2]) for x in (.46, .23, 0, -.23, -.46)]
    center = .54
    outline = [(x, z) for x, _, z in cross]
    stride = len(outline)
    points = []
    for scale in (1, .75, .50, .25):
        for x, z in outline:
            px, pz = x * scale, center + (z - center) * scale
            points.append((px, direction * fascia_depth(px, pz, front), pz))
    points.append((0, direction * fascia_depth(0, center, front), center))
    faces = [(a + i, a + (i + 1) % stride, a + stride + (i + 1) % stride, a + stride + i)
             for a in range(0, 3 * stride, stride) for i in range(stride)]
    faces.extend((3 * stride + i, 3 * stride + (i + 1) % stride, 4 * stride)
                 for i in range(stride))
    if not front:
        faces = [face[::-1] for face in faces]
    mesh(name, None, points, faces, paint, True)


def body(finish, liner):
    stations = {point[0] for point in BODY_SECTIONS}
    stations.update(i / 15 for i in range(-32, 33))
    for axle, (center, _) in AXLES.items():
        radius = WHEEL_ARCH[axle]
        stations.update(center + radius * math.sin(math.pi * index / 32) for index in range(-15, 16))
        stations.update((center - radius - .002, center - radius + .001,
                         center + radius - .001, center + radius + .002))
    rows = []
    for y in sorted(stations):
        half = body_half(y)
        rows.append([rounded_ends(-x, depth, z) for x, depth, z in half[:-1]]
                    + [rounded_ends(*point) for point in reversed(half)])
    surface("chassis", rows, finish, smooth=True)

    for label, end, direction in (("Rear", rows[0], -1), ("Front", rows[-1], 1)):
        bumper_cap(f"{label} painted bumper", end, direction == 1, finish)
        across = [(-.695, .282), (-.659, .327), (0, .344), (.659, .327), (.695, .282)]
        z_band = .025 if direction == 1 else .043
        trim = [(x, z) for x, z in across] + [(x, z - z_band) for x, z in reversed(across)]
        face_panel(f"{label} lower bumper edge", trim, direction == 1, -.004, finish)

    # Narrow floor fits between the tires and closes the lower silhouette.
    solid("Undertray", [(-.55, -2.12, .225), (.55, -2.12, .225),
                        (.55, 2.12, .225), (-.55, 2.12, .225)], (0, 0, .20), liner)
    for axle, (y, track) in AXLES.items():
        for corner, side in (("L", -1), ("R", 1)):
            radius = WHEEL_ARCH[axle]
            rows = []
            for x, r in ((.475, radius + .015), (track - .041, radius + .008), (.840, radius - .012)):
                rows.append([(side * x, y + r * math.sin(theta), TIRE_RADIUS + r * math.cos(theta))
                             for theta in (math.radians(index * 5) for index in range(-22, 23))])
            if side > 0:
                rows.reverse()
            surface(f"wheelhouse_{axle}{corner}", rows, liner, smooth=True)
            inboard = [(side * .438, y + radius * math.sin(theta), TIRE_RADIUS + radius * math.cos(theta))
                       for theta in (math.radians(index * 5) for index in range(-23, 24))]
            solid(f"Wheel tub inner backing {axle}{corner}", inboard, (-.020 * side, 0, 0), liner)


def cabin_edge(y):
    xb, zb, xt, zt = section_at(CABIN_SECTIONS, y)
    # Sink the bottom seam into the stamped side of the main body to close
    # the A- and C-pillar joints without thick trim running across the doors.
    return Vector((xb, y, zb - .026)), Vector((xt, y, zt))


def cabin(materials):
    paint, seal, glass = (materials[key] for key in ("paint", "seal", "glass"))
    # The upper deck is a single uninterrupted surface across windshield, roof,
    # and rear light, with separate weather seals and inset glass installed above it.
    cross = (-1, -.86, -.65, -.37, 0, .37, .65, .86, 1)

    def crown_point(y, ratio, lift=0):
        _, edge = cabin_edge(y)
        crown = .024 + .018 * max(0, 1 - abs(y + .15) / 1.05)
        # Windscreen and rear light bow around the sides of the greenhouse.
        front_bow = .056 * max(0, 1 - abs(y - .76) / .46)
        rear_bow = .035 * max(0, 1 - abs(y + 1.25) / .54)
        return (edge.x * ratio, y + (front_bow - rear_bow) * (1 - ratio ** 2),
                edge.z + crown * (1 - ratio ** 2) + lift)

    surface("Crown and front and rear window frames",
            [[crown_point(y, ratio) for ratio in cross] for y, *_ in CABIN_SECTIONS],
            paint, smooth=True)

    # Glass and seal share the curvature of the surrounding bodywork.
    for name, stations, lower, upper in (
        ("Front windscreen", (.447, .479, .635, .824, .944), .922, .950),
        ("Rear windscreen", (-1.523, -1.430, -1.220, -.980, -.804), .900, .909),
    ):
        for edge_factor, finish, lift in ((1.0, seal, .006), (.979, glass, .010)):
            rows = []
            for j, y in enumerate(stations):
                width = (lower + (upper - lower) * j / (len(stations) - 1)) * edge_factor
                rows.append([crown_point(y, factor * width, lift) for factor in cross])
            surface(name if finish == glass else name + " seal", rows, finish, smooth=True)

    def side_point(y, ratio, side, offset=0):
        bottom, top = cabin_edge(y)
        x, depth, z = bottom.lerp(top, ratio)
        return (side * (x + offset), depth, z)

    for side in (-1, 1):
        for name, samples in (("Rear", ((-1.397, .13, .177), (-1.155, .09, .61),
                                       (-.970, .07, .77), (-.775, .07, .88),
                                       (-.610, .07, .92), (-.205, .07, .93))),
                              ("Front", ((-.149, .07, .93), (.020, .07, .93),
                                         (.309, .08, .93), (.461, .09, .90),
                                         (.620, .10, .72), (.805, .11, .38), (.876, .12, .167)))):
            for margin, offset, finish in ((0, .005, seal), (.023, .008, glass)):
                rows = [[side_point(y, ratio, side, offset) for ratio in (low + margin, high - margin)]
                        for y, low, high in samples]
                if side > 0:
                    rows.reverse()
                surface(f"{name} side {'window' if finish == glass else 'weatherstrip'} {side}",
                        rows, finish, smooth=True)

        rows = [[side_point(y, 0, side), side_point(y, 1, side)] for y, *_ in CABIN_SECTIONS]
        if side > 0:
            rows.reverse()
        surface(f"Cabin frame {side}", rows, paint)
        start, end = -.195, -.154
        solid(f"Black B-pillar {side}", [side_point(start, .08, side, .013),
               side_point(end, .08, side, .013), side_point(end, .95, side, .013),
               side_point(start, .95, side, .013)], (-.012 * side, 0, 0), seal)


def face_panel(name, outline, front, setback, finish, *, bevel=0):
    """Place shaped front and rear details against the rounded bumper face."""
    direction = 1 if front else -1
    points = [(x, direction * (fascia_depth(x, z, front) - setback), z)
              for x, z in outline]
    return solid(name, points, (0, -.030 * direction, 0), finish, bevel=bevel)


def ellipse(cx, cz, rx, rz, count=20):
    return [(cx + rx * math.cos(math.tau * i / count), cz + rz * math.sin(math.tau * i / count))
            for i in range(count)]


def badge(name, xy, front, text, finish, width):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = text
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.size = width
    curve.extrude = .0006
    curve.materials.append(finish)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    x, z = xy
    obj.location = (x, (1 if front else -1) * (fascia_depth(x, z, front) + .026), z)
    obj.rotation_euler = (math.pi / 2, 0, math.pi if front else 0)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")


def fascia(materials):
    p, black, grille, chrome, light, smoked, red, amber, white, magenta = (
        materials[key] for key in ("paint", "seal", "grille", "chrome", "headlamp", "smoked", "red",
                                  "amber", "white", "magenta")
    )
    def front(name, outline, setback, material):
        face_panel(name, outline, True, setback, material, bevel=.003)

    def lamp_lens(name, outline, side):
        """A continuous convex headlamp surface with the outer corner pulled back."""
        cx, cz = .521, .715
        rings = []
        for scale, lift in ((1.0, .009), (.81, .018), (.46, .023), (.16, .025)):
            ring = []
            for x, z in outline:
                px = cx + (x - cx) * scale
                pz = cz + (z - cz) * scale
                ring.append((side * px, fascia_depth(px, pz) + lift, pz))
            rings.append(ring)
        stride = len(outline)
        vertices = [point for ring in rings for point in ring]
        vertices.append((side * cx, fascia_depth(cx, cz) + .025, cz))
        faces = [(a + i, a + (i + 1) % stride, a + stride + (i + 1) % stride, a + stride + i)
                 for a in range(0, 3 * stride, stride) for i in range(stride)]
        faces.extend((3 * stride + i, 3 * stride + (i + 1) % stride, 4 * stride)
                     for i in range(stride))
        if side < 0:
            faces = [face[::-1] for face in faces]
        return mesh(name, None, vertices, faces, light, True)

    front("Upper grille weatherstrip", [(-.304, .686), (-.280, .772), (-.232, .793), (.232, .793),
                                       (.280, .772), (.304, .686), (.278, .661), (-.278, .661)], -.009, black)
    front("Upper grille insert", [(-.277, .689), (-.249, .767), (.249, .767),
                                 (.277, .689), (.255, .675), (-.255, .675)], -.013, grille)
    front("Subaru grille emblem chrome", ellipse(0, .730, .040, .023), -.019, chrome)
    front("Subaru grille emblem", ellipse(0, .730, .033, .018), -.023, materials["emblem"])
    front("Emblem large star", [(-.023, .733), (-.013, .737), (-.009, .746), (-.006, .736),
                                (.006, .731), (-.005, .727), (-.010, .720), (-.013, .728)], -.026, white)
    for x, z in ((.011, .740), (.022, .733), (.013, .730), (.020, .724), (.001, .722)):
        front("Emblem smaller star", ellipse(x, z, .0031, .0031, 4), -.026, white)
    badge("Grille STI marking", (-.19, .719), True, "STI", magenta, .030)

    front("Lower grille intake", [(-.351, .507), (.351, .507), (.334, .352),
                                  (.299, .328), (-.299, .328), (-.334, .352)], -.013, black)
    front("Lower grille intercooler", [(-.267, .465), (.267, .465), (.256, .355), (-.256, .355)], -.017, grille)
    for z in (.373, .394, .415, .436, .455):
        front("Intercooler fin", [(-.257, z), (.257, z), (.256, z + .003), (-.256, z + .003)], -.021, smoked)

    for side in (-1, 1):
        def mirrored(outline):
            return [(side * x, z) for x, z in outline]

        # The inner edge drops around the projector. The long outer edge climbs
        # into the front fender, following the rounded corner rather than a plane.
        outline = [(.308, .688), (.318, .725), (.348, .751), (.405, .771),
                   (.493, .795), (.599, .810), (.686, .810), (.736, .792),
                   (.769, .769), (.772, .740), (.756, .698), (.731, .666),
                   (.680, .648), (.609, .643), (.535, .643), (.476, .626),
                   (.421, .620), (.376, .628), (.338, .648), (.313, .670)]
        front(f"Headlamp recessed seal {side}", mirrored(outline), -.008, black)
        inner = [(.521 + (x - .521) * .969, .715 + (z - .715) * .939) for x, z in outline]
        lamp_lens(f"Continuous swept headlamp lens {side}", inner, side)
        front(f"Inner projector shadow {side}", mirrored(ellipse(.416, .694, .067, .055)), -.028, smoked)
        front(f"Inner projector reflector {side}", mirrored(ellipse(.418, .697, .054, .043)), -.030, chrome)
        front(f"Inner projector glass {side}", mirrored(ellipse(.423, .702, .033, .031)), -.033, materials["projector"])
        front(f"Outer reflector cup {side}", mirrored(ellipse(.565, .711, .082, .060)), -.029, chrome)
        front(f"Outer reflector glass {side}", mirrored(ellipse(.564, .713, .055, .043)), -.032, light)
        front(f"Amber turn reflector {side}", mirrored([(.694, .794), (.732, .781),
              (.755, .760), (.754, .731), (.737, .694), (.705, .667),
              (.680, .666), (.674, .699), (.680, .747)]), -.025, amber)

        front(f"Fog blank gasket {side}", mirrored([(.428, .500), (.722, .518), (.748, .481),
               (.724, .377), (.661, .330), (.503, .330), (.445, .360)]), -.013, black)
        front(f"STI body-color fog blank {side}", mirrored([(.439, .490), (.714, .506), (.733, .478),
                (.714, .386), (.656, .344), (.510, .343), (.459, .369)]), -.018, p)
        badge(f"Fog STI marking {side}", (.604 * side, .413), True, "STI", magenta, .040)
        front(f"Front corner chin trim {side}", mirrored([(.367, .289), (.762, .318),
               (.779, .288), (.745, .252), (.415, .242)]), -.018, black)

        tail = [(.338, .672), (.365, .739), (.431, .795), (.528, .815), (.677, .820),
                (.744, .797), (.780, .751), (.785, .677), (.755, .620), (.695, .597),
                (.545, .599), (.430, .615), (.368, .639)]
        face_panel(f"Tail lamp gasket {side}", mirrored(tail), False, -.016, black, bevel=.003)
        inner = [(.56 + (x - .56) * .96, .716 + (z - .716) * .93) for x, z in tail]
        face_panel(f"Red tail lamp {side}", mirrored(inner), False, -.020, red, bevel=.004)
        face_panel(f"Clear rear turn and reverse {side}", mirrored([(.379, .728), (.433, .776),
                   (.544, .795), (.689, .800), (.740, .776), (.758, .743), (.681, .729)]),
                   False, -.025, white, bevel=.004)
        for x in (.535, .673):
            face_panel(f"Rear lamp inner reflector {side}", mirrored(ellipse(x, .666, .047, .040)),
                       False, -.024, materials["red_deep"], bevel=.002)

    face_panel("Recessed rear plate holder", [(-.251, .517), (.251, .517), (.231, .333),
               (-.231, .333)], False, -.021, black, bevel=.008)
    face_panel("Rear plate", [(-.150, .478), (.150, .478), (.150, .376), (-.150, .376)],
               False, -.024, white, bevel=.004)
    badge("Rear plate marking", (0, .429), False, "GD 05", black, .050)
    badge("Trunk WRX marking", (.278, .591), False, "WRX", chrome, .045)
    badge("Trunk STI marking", (-.281, .591), False, "STI", magenta, .044)
    face_panel("Trunk lock", ellipse(-.221, .588, .009, .010), False, -.021, chrome)
    face_panel("Bumper diffuser lower trim", [(-.55, .28), (.55, .28), (.49, .245), (-.49, .245)],
               False, -.011, black, bevel=.004)


def body_details(materials):
    paint, seal, glass, chrome = (materials[key] for key in ("paint", "seal", "glass", "chrome"))
    def scoop_section(y, width, foot, crown):
        quarter = [(width, y, foot), (width * .951, y, foot + (crown - foot) * .63),
                   (width * .82, y, crown - .009), (width * .57, y, crown - .002)]
        return [(-x, depth, z) for x, depth, z in quarter] + [(0, y, crown)] + list(reversed(quarter))

    scoop_obj = surface("Signature high intercooler scoop", [
        scoop_section(.876, .261, .907, .916),
        scoop_section(1.015, .271, .895, .959),
        scoop_section(1.180, .280, .882, .989),
        scoop_section(1.371, .291, .869, 1.010),
        scoop_section(1.522, .288, .856, 1.017),
    ], paint, smooth=True)
    bevel = scoop_obj.modifiers.new("Rolled scoop edge", "BEVEL")
    bevel.width, bevel.segments = .005, 2
    throat = scoop_section(1.525, .282, .876, 1.009)
    solid("Recessed intercooler scoop opening", throat, (0, -.071, 0), seal, bevel=.006)
    screen = scoop_section(1.529, .245, .897, .987)
    solid("Intercooler screen", screen, (0, -.012, 0), materials["grille"], bevel=.002)

    wing = group("rear wing")
    blade = [(-.718, -2.023, 1.270), (-.706, -1.751, 1.279), (-.450, -1.742, 1.295),
             (0, -1.732, 1.302), (.450, -1.742, 1.295), (.706, -1.751, 1.279),
             (.718, -2.023, 1.270), (.438, -2.047, 1.271), (0, -2.063, 1.278), (-.438, -2.047, 1.271)]
    solid("Wing upper airfoil", blade, (0, 0, -.028), paint, parent=wing, bevel=.011)
    pedestal_outline = [(-2.083, .894), (-2.135, .941), (-2.106, 1.025), (-2.049, 1.276),
                        (-1.735, 1.282), (-1.800, 1.198), (-1.821, .960), (-1.773, .911)]
    for side in (-1, 1):
        pedestal = [(side * (.716 - (z - .895) * .049), y, z) for y, z in pedestal_outline]
        solid(f"WRC wing endplate {side}", pedestal, (side * -.037, 0, 0), paint, parent=wing, bevel=.014)
    solid("Rear deck spoiler base", [(-.714, -2.090, .904), (-.702, -1.856, .909),
          (.702, -1.856, .909), (.714, -2.090, .904)], (0, 0, .037), paint, parent=wing, bevel=.012)
    solid("Wing center brake strip", [(-.18, -2.098, .927), (.18, -2.098, .927),
          (.18, -2.098, .924), (-.18, -2.098, .924)], (0, .009, .004), materials["red_deep"], parent=wing)

    for side in (-1, 1):
        # Recessed lines sit just above the skin. Their x offsets follow the
        # exact fender profile instead of a separate flat projection.
        def skin(y, z, offset=.0018):
            rows = body_half(y)
            for a, b in zip(rows, rows[1:]):
                if a[2] <= z <= b[2]:
                    amount = (z - a[2]) / (b[2] - a[2])
                    return (side * (a[0] + (b[0] - a[0]) * amount + offset), y, z)
            return (side * (rows[4][0] + offset), y, z)

        for label, seam in (
            ("Front fender", ((.811, .867), (.778, .770), (.758, .606), (.769, .458), (.806, .281))),
            ("B-pillar", ((-.169, .880), (-.167, .776), (-.172, .560), (-.180, .341), (-.195, .248))),
            ("Rear door", ((-.995, .883), (-1.014, .817), (-1.014, .744), (-.938, .643),
                           (-.868, .529), (-.850, .409), (-.850, .290))),
        ):
            tube(f"{label} panel gap {side}", [skin(y, z) for y, z in seam], materials["panel_gap"], .0015)

        for label, y in (("Front", .020), ("Rear", -.810)):
            coords = [skin(y + ey, .805 + ez, .005) for ey, ez in ellipse(0, 0, .058, .026, 14)]
            solid(f"{label} door recess {side}", coords, (-side * .011, 0, 0), materials["paint_deep"], bevel=.003)
            coords = [skin(y + ey, .807 + ez, .013) for ey, ez in ellipse(0, 0, .050, .010, 12)]
            solid(f"{label} body-color door handle {side}", coords, (-side * .027, 0, 0), paint, bevel=.004)

        # STi aerodynamic sill: a thin faceted outer extension between the wells.
        sill = [(side * x, y, z) for x, y, z in ((.805, -.832, .240), (.852, -.786, .252),
                (.846, .775, .263), (.827, .855, .230), (.809, .822, .194), (.806, -.823, .183))]
        solid(f"Shaped rocker extension {side}", sill, (-side * .068, 0, 0), paint, bevel=.007)
        mirror_base = [(side * .758, .739, .949), (side * .792, .783, .956),
                       (side * .846, .751, .966), (side * .854, .681, .972)]
        solid(f"Mirror pedestal {side}", mirror_base, (0, 0, .038), seal, bevel=.009)
        mirror_outline = [(side * x, .696, z) for x, z in ((.818, .959), (.829, 1.043),
                          (.873, 1.077), (1.001, 1.071), (1.031, 1.046), (1.027, .980),
                          (.983, .953), (.859, .948))]
        solid(f"Painted door mirror {side}", mirror_outline, (0, .083, 0), paint, bevel=.011)
        mirror_surface = [(x, y - .005, z) for x, y, z in mirror_outline]
        cx, cz = .924 * side, 1.007
        inset = [(cx + (x - cx) * .84, y, cz + (z - cz) * .78) for x, y, z in mirror_surface]
        solid(f"Mirror glass {side}", inset, (0, .009, 0), glass, bevel=.003)

    for side in (-1, 1):
        tube(f"Parked windscreen wiper {side}", [
            (side * .522, .924, .975), (side * .420, .902, .993),
            (side * .185, .895, 1.002), (side * .052, .897, 1.002),
        ], seal, .005)
    exhaust = -.516
    opening = [(exhaust + .072 * math.cos(angle), -2.185, .231 + .072 * math.sin(angle))
               for angle in (math.tau * i / 26 for i in range(26))]
    tube("Polished round exhaust lip", [*opening, opening[0]], chrome, .006)
    solid("Dark exhaust bore", [(x, y + .003, z) for x,y,z in opening], (0, .077, 0), seal)


def rim(name, parent, side, finish, count):
    def ring(label, outline, metal):
        lathe(label, parent, [(side * depth, radius) for depth, radius in outline], metal)
    ring(f"{name} barrel", [(-.106, .209), (-.105, .229), (.093, .230), (.113, .234),
                           (.117, .229), (.112, .215), (.088, .212), (-.094, .205)], finish)
    ring(f"{name} center cap", [(.075, .004), (.075, .057), (.102, .058), (.112, .043), (.114, .004)], finish)
    for i in range(count):
        angle = math.tau * i / count
        corners = [(.052, -.21), (.052, .21), (.118, .080), (.223, .058), (.224, -.055), (.121, -.075)]
        points = [(side * (.104 - (r - .052) * .055), r * math.cos(angle + phi), r * math.sin(angle + phi))
                  for r, phi in corners]
        solid(f"{name} spoke", points, (-side * .023, 0, 0), finish, parent=parent, bevel=.0035)


def wheel(name, forward, track, side, materials):
    carrier = group(f"wheel_carrier_{name}", location=(track * side, forward, TIRE_RADIUS))
    hub = group(f"hub_center_{name}", carrier)
    lathe(f"tire_{name}", hub, [
        (-.112, .233), (-.113, .274), (-.104, .298), (-.085, .313), (-.064, TIRE_RADIUS),
        (.065, TIRE_RADIUS), (.085, .313), (.104, .298), (.113, .274), (.111, .233),
        (.100, .223), (-.101, .223),
    ], materials["rubber"])
    lathe(f"Rotor {name}", hub, [(side * x, r) for x, r in (
        (.023, .039), (.023, .166), (.052, .166), (.052, .039))], materials["rotor"])
    points = [(side * .067, y, z) for y, z in ((.049, .116), (.094, .101), (.149, .074),
              (.158, .129), (.104, .164), (.064, .165))]
    solid(f"Fixed brake caliper {name}", points, (-side * .061, 0, 0), materials["caliper"], parent=carrier, bevel=.007)
    for variant, metal, count in (("factory", materials["gold"], 10), ("mesh", materials["silver"], 6)):
        rim(f"{variant} {name}", group(f"rim_{variant}_{name}", hub), side, metal, count)


def batch_materials():
    """Limit draw calls without merging independently moving parts."""
    batches = {}
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or obj.name == "chassis" or obj.name.startswith("wheelhouse_"):
            continue
        signature = (obj.parent, obj.data.materials[0])
        batches.setdefault(signature, []).append(obj)
    for (parent, finish), pieces in batches.items():
        if len(pieces) < 2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for piece in pieces:
            bpy.context.view_layer.objects.active = piece
            piece.select_set(True)
            for modifier in list(piece.modifiers):
                bpy.ops.object.modifier_apply(modifier=modifier.name)
        bpy.context.view_layer.objects.active = pieces[0]
        bpy.ops.object.join()
        pieces[0].name = f"{parent.name} {finish.name}" if parent else f"Subaru {finish.name}"


def unwrap_paint(paint):
    """Provide one shared, non-overlapping UV layout across all painted meshes."""
    bpy.ops.object.select_all(action="DESELECT")
    paint_objects = [obj for obj in bpy.context.scene.objects
                     if obj.type == "MESH" and paint in list(obj.data.materials)]
    for obj in paint_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = paint_objects[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=.014)
    bpy.ops.object.mode_set(mode="OBJECT")


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    colors = {
        "paint": ("subaru_bodypaint", (.017, .090, .502), .38, .32),
        "paint_deep": ("door recess", (.021, .034, .057), .29, .45),
        "panel_gap": ("panel gap", (.011, .018, .035), .08, .74),
        "seal": ("black TPU trim", (.014, .017, .021), .10, .72),
        "glass": ("tinted glass", (.018, .033, .049), .03, .41),
        "grille": ("black aluminum insert", (.035, .044, .052), .35, .63),
        "chrome": ("polished nickel", (.55, .58, .62), .73, .24),
        "headlamp": ("headlamp reflector", (.48, .55, .62), .28, .29),
        "projector": ("projector glass", (.20, .281, .37), .24, .24),
        "smoked": ("smoked lamp bezel", (.105, .128, .155), .36, .44),
        "red": ("red acrylic", (.540, .019, .031), .20, .35),
        "red_deep": ("red rear reflector", (.26, .007, .019), .36, .36),
        "amber": ("amber reflector", (.85, .238, .030), .23, .36),
        "white": ("ivory clear acrylic", (.73, .77, .77), .15, .34),
        "magenta": ("STI cherry blossom", (.81, .033, .193), .10, .46),
        "emblem": ("badge enamel blue", (.020, .054, .16), .40, .25),
        "rubber": ("tire rubber", (.016, .019, .024), .03, .86),
        "liner": ("wheelhouse liner", (.011, .014, .019), .04, .94),
        "rotor": ("brake steel", (.112, .126, .145), .57, .51),
        "caliper": ("gold painted caliper", (.52, .247, .045), .34, .41),
        "gold": ("factory satin gold", (.59, .349, .102), .58, .33),
        "silver": ("alternate forged silver", (.55, .589, .639), .64, .29),
    }
    materials = {key: material(*values) for key, values in colors.items()}
    body(materials["paint"], materials["liner"])
    cabin(materials)
    fascia(materials)
    body_details(materials)
    for axle, (center, track) in AXLES.items():
        for corner, side in (("L", -1), ("R", 1)):
            wheel(axle + corner, center, track, side, materials)
    batch_materials()
    unwrap_paint(materials["paint"])
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB",
                              export_apply=True, export_yup=True, export_animations=False)


if __name__ == "__main__":
    prepare()

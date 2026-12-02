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
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import lathe, material, mesh

OUTPUT = Path(__file__).resolve().parents[2] / "src/assets/vehicles2/subaru-rig.glb"
AXLES = {"F": (1.310, .745), "R": (-1.230, .7475)}
TIRE_RADIUS = .316
WHEEL_ARCH = {"F": .396, "R": .360}
SILL_HEIGHT = .205

# y, fender width, shoulder height, hood/deck height on the centerline.
# Longitudinal heights follow the factory side profile, scaled to the axles.
BODY_SECTIONS = (
    (-2.190, .797, .797, .868), (-2.153, .830, .830, .897),
    (-2.070, .847, .859, .923), (-1.940, .857, .880, .943),
    (-1.730, .861, .900, .955), (-1.440, .869, .913, .962),
    (-1.220, .873, .923, .969), (-.975, .857, .927, .969),
    (-.710, .834, .924, .953), (-.420, .827, .916, .947),
    ( .140, .826, .909, .940), ( .640, .836, .892, .920),
    ( .898, .854, .874, .903), (1.190, .868, .856, .883),
    (1.445, .864, .831, .864), (1.705, .851, .789, .828),
    (1.920, .832, .734, .779), (2.095, .816, .687, .736),
    (2.167, .801, .664, .715), (2.190, .789, .651, .701),
)

# y, x at beltline, z at beltline, x at roof edge, z at roof edge
CABIN_SECTIONS = (
    (-1.602, .691, .945, .611, .933),
    (-1.438, .732, .942, .566, 1.011),
    (-1.211, .765, .943, .540, 1.122),
    (-.988, .779, .946, .531, 1.232),
    (-.827, .783, .946, .535, 1.308),
    (-.682, .788, .944, .544, 1.356),
    (-.476, .790, .941, .557, 1.373),
    (-.265, .791, .937, .567, 1.373),
    (-.068, .793, .933, .577, 1.365),
    ( .102, .794, .929, .586, 1.349),
    ( .232, .793, .926, .603, 1.291),
    ( .383, .787, .922, .625, 1.209),
    ( .536, .777, .919, .649, 1.123),
    ( .685, .763, .914, .679, 1.036),
    ( .840, .742, .904, .701, .950),
    ( .991, .718, .890, .708, .868),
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
    side_depth = max(0, 1 - abs(y + .17) / 1.18)
    rear_taper = .084 * max(0, (-y - 1.76) / .43) ** 1.6
    low_width = width - (.058 if arch < .28 else .003) - rear_taper
    span = shoulder - arch
    return [
        (low_width - .017, y, arch),
        (low_width, y, arch + .019),
        (width - .024 - .019 * side_depth, y, arch + span * .22),
        (width - .014 - .016 * side_depth, y, arch + span * .37),
        (width - .013 + .008 * side_depth, y, arch + span * .42),
        (width, y, max(shoulder - .142, arch + span * .54)),
        (width - .011, y, max(shoulder - .083, arch + span * .70)),
        (width - .026, y, shoulder - .027),
        (width - .090, y, shoulder + .004),
        (width * .69, y, shoulder * .38 + bonnet * .62),
        (width * .34, y, shoulder * .13 + bonnet * .87),
        (0, y, bonnet),
    ]


def fascia_depth(x, z, front=True):
    """Wrap the corners from the bumper center into the wheel arches."""
    lateral = abs(x) / .80
    corner_sweep = (.218 if front else .118) * lateral ** 4
    lower_roll = (.054 * max(0, (.43 - z) / .21) ** 2 if front
                  else .132 * max(0, (.53 - z) / .31) ** 2)
    upper_roll = .059 * max(0, (z - .615) / .18) if front else .033 * max(0, (z - .66) / .26)
    return 2.190 - corner_sweep - lower_roll - upper_roll


def rounded_ends(x, y, z):
    blend = max(0, (abs(y) - 1.80) / .390) ** 1.55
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

    def crown_band(name, stations, low, high, finish, lift=0):
        surface(name, [[crown_point(y, left + (right - left) * t, lift)
                        for t in (0, .13, .25, .38, .50, .62, .75, .87, 1)]
                       for y, left, right in zip(stations, low, high)], finish, smooth=True)

    def range_band(name, samples):
        stations = [y for y, *_ in samples]
        widths = [width for _, width in samples]
        ones = [1] * len(samples)
        crown_band(name + " A-pillar left", stations, [-1] * len(samples), [-w for w in widths], paint)
        crown_band(name + " A-pillar right", stations, widths, ones, paint)
        crown_band(name, stations, [-w for w in widths], widths, glass, .002)
        for side in (-1, 1):
            tube(name + f" edge trim {side}", [crown_point(y, w * side, .003) for y, w in samples], seal, .004)
        for y, w in (samples[0], samples[-1]):
            tube(name + " header weatherstrip", [crown_point(y, w * t, .003) for t in cross], seal, .004)

    rear = ((-1.521, .923), (-1.438, .936), (-1.211, .920), (-.988, .889), (-.839, .855))
    front = ((.150, .852), (.232, .882), (.383, .910), (.536, .939),
             (.685, .952), (.840, .950), (.925, .928))
    range_band("Rear glass", rear)
    range_band("Front windscreen", front)
    for name, low, high in (("Backlight sill", CABIN_SECTIONS[0][0], rear[0][0]),
                            ("Sculpted roof panel", rear[-1][0], front[0][0]),
                            ("Cowl", front[-1][0], CABIN_SECTIONS[-1][0])):
        stations = [low, *(y for y, *_ in CABIN_SECTIONS if low < y < high), high]
        crown_band(name, stations, [-1] * len(stations), [1] * len(stations), paint)

    def side_point(y, ratio, side, offset=0):
        bottom, top = cabin_edge(y)
        x, depth, z = bottom.lerp(top, ratio)
        return (side * (x + offset), depth, z)

    front_window = ((-.236, .039, .950), (-.068, .034, .953), (.102, .034, .95),
                    (.232, .035, .94), (.383, .043, .91), (.536, .058, .82),
                    (.685, .068, .65), (.806, .083, .31), (.863, .084, .115))
    rear_window = ((-1.154, .065, .092), (-1.086, .061, .343), (-.988, .056, .609),
                   (-.827, .047, .809), (-.682, .044, .907), (-.476, .043, .941), (-.281, .040, .948))
    for side in (-1, 1):
        def side_band(name, bands, finish, inset=0):
            rows = [[side_point(y, norm, side, inset) for norm in (lo, hi)] for y, lo, hi in bands]
            surface(name + f" {side}", rows if side < 0 else list(reversed(rows)), finish, smooth=True)

        for name, spans in (("Rear side door", rear_window), ("Front side door", front_window)):
            side_band(name + " painted sill", [(y, 0, lo) for y, lo, _ in spans], paint)
            side_band(name + " painted cant rail", [(y, hi, 1) for y, _, hi in spans], paint)
            side_band(name + " glass", spans, glass, .002)
            for index in (1, 2):
                tube(name + f" window trim {side}", [side_point(row[0], row[index], side, .003) for row in spans],
                     seal, .0038)

        for name, low, high, finish in (
            ("C-pillar", CABIN_SECTIONS[0][0], rear_window[0][0], paint),
            ("B-pillar", rear_window[-1][0], front_window[0][0], seal),
            ("A-pillar foot", front_window[-1][0], CABIN_SECTIONS[-1][0], paint),
        ):
            stations = [low, *(y for y, *_ in CABIN_SECTIONS if low < y < high), high]
            side_band(name, [(y, 0, 1) for y in stations], finish, .002)

    cockpit = materials["cockpit"]
    solid("Dashboard back", [(-.68, .767, .906), (.68, .767, .906),
          (.62, .410, .942), (-.62, .410, .942)], (0, 0, -.10), cockpit, bevel=.026)
    solid("Dark parcel shelf", [(-.65, -1.32, .965), (.65, -1.32, .965),
          (.62, -.85, .956), (-.62, -.85, .956)], (0, 0, -.10), cockpit, bevel=.032)
    for side in (-1, 1):
        cx = .33 * side
        seat_back = [(cx + x, y, z) for x, y, z in
                     ((-.235, -.34, .87), (.235, -.34, .87), (.222, -.46, 1.125),
                      (.154, -.494, 1.187), (.091, -.514, 1.217), (.085, -.535, 1.277),
                      (-.085, -.535, 1.277), (-.091, -.514, 1.217), (-.154, -.494, 1.187),
                      (-.222, -.46, 1.125))]
        solid(f"Molded STI bucket seat {side}", seat_back, (0, .115, -.025), cockpit, bevel=.023)
        cushion = [(cx + x * .49, y + .112, .93 + (z - .93) * .83)
                   for x, y, z in ((-.235, -.337, .92), (.235, -.337, .92), (.20, -.46, 1.119),
                                  (.128, -.496, 1.181), (-.128, -.496, 1.181), (-.20, -.46, 1.119))]
        solid(f"Blue seat insert {side}", cushion, (0, -.025, 0), materials["seat_blue"], bevel=.008)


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
    front_lift = .038 if name == "Front number plate marking" else .026
    obj.location = (x, (1 if front else -1) * (fascia_depth(x, z, front) + front_lift), z)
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

    depsgraph = bpy.context.evaluated_depsgraph_get()
    chassis = BVHTree.FromObject(bpy.data.objects["chassis"], depsgraph)
    bumper_hulls = {front: BVHTree.FromObject(bpy.data.objects[f"{name} painted bumper"], depsgraph)
                    for front, name in ((True, "Front"), (False, "Rear"))}

    def lens_depth(x, z, front):
        direction = 1 if front else -1
        origin = Vector((x, direction * 2.4, z))
        inward = Vector((0, -direction, 0))
        points = [tree.ray_cast(origin, inward, .70)[0] for tree in (chassis, bumper_hulls[front])]
        return direction * max((direction * point.y for point in points if point is not None),
                               default=fascia_depth(x, z, front))

    def lamp_surface(name, outline, side, finish, edge_lift, crown_lift=0, *, front=True):
        """Draw a curved inset from points projected onto the surrounding panels."""
        direction = 1 if front else -1
        cx = sum(point[0] for point in outline) / len(outline)
        cz = sum(point[1] for point in outline) / len(outline)
        rings = []
        for scale in (1, .78, .50, .24):
            ring = []
            for x, z in outline:
                px, pz = side * (cx + (x - cx) * scale), cz + (z - cz) * scale
                lift = edge_lift + (1 - scale ** 2) * crown_lift
                ring.append((px, lens_depth(px, pz, front) + direction * lift, pz))
            rings.append(ring)
        stride = len(outline)
        vertices = [point for ring in rings for point in ring]
        vertices.append((side * cx, lens_depth(side * cx, cz, front) + direction * (edge_lift + crown_lift), cz))
        faces = [(a + i, a + (i + 1) % stride, a + stride + (i + 1) % stride, a + stride + i)
                 for a in range(0, 3 * stride, stride) for i in range(stride)]
        faces.extend((3 * stride + i, 3 * stride + (i + 1) % stride, 4 * stride)
                     for i in range(stride))
        area = sum(x * nz - nx * z for (x, z), (nx, nz) in zip(outline, outline[1:] + outline[:1]))
        if area * side * direction > 0:
            faces = [face[::-1] for face in faces]
        mesh(name, None, vertices, faces, finish, True)

    def wire_grille(name, width, lo, hi, pitch):
        vertices, faces = [], []
        for slope in (-1, 1):
            for i in range(-math.ceil((width + hi - lo) / pitch), math.ceil(width / pitch) + 1):
                x0 = i * pitch
                start = max(lo, lo + ((-width if slope > 0 else width) - x0) / slope)
                end = min(hi, lo + ((width if slope > 0 else -width) - x0) / slope)
                if end - start < .006:
                    continue
                vertices.extend((x, fascia_depth(x, z) + .018, z) for z, dx in
                                ((start, -.0015), (end, -.0015), (end, .0015), (start, .0015))
                                for x in (x0 + (z - lo) * slope + dx,))
                faces.append(tuple(range(len(vertices) - 4, len(vertices))))
        mesh(name, None, vertices, faces, materials["grille_wire"])

    front("Upper grille weatherstrip", [(-.371, .572), (-.342, .651), (-.297, .667), (.297, .667),
                                       (.342, .651), (.371, .572), (.332, .547), (-.332, .547)], -.008, black)
    front("Upper grille insert", [(-.345, .576), (-.320, .645), (.320, .645),
                                 (.345, .576), (.319, .562), (-.319, .562)], -.014, grille)
    wire_grille("Upper grille metal diamond mesh", .304, .574, .638, .020)
    front("Subaru grille emblem chrome", ellipse(0, .607, .043, .020), -.019, chrome)
    front("Subaru grille emblem", ellipse(0, .607, .036, .015), -.023, materials["emblem"])
    front("Emblem large star", [(-.023, .609), (-.013, .613), (-.009, .622), (-.006, .612),
                                (.006, .607), (-.005, .603), (-.010, .596), (-.013, .604)], -.026, white)
    for x, z in ((.011, .616), (.022, .609), (.013, .606), (.020, .600), (.001, .598)):
        front("Emblem smaller star", ellipse(x, z, .0031, .0031, 4), -.026, white)
    badge("Grille STI marking", (-.246, .604), True, "STI", magenta, .030)

    front("Lower grille intake", [(-.399, .457), (.399, .457), (.386, .309),
                                  (.355, .283), (-.355, .283), (-.386, .309)], -.010, black)
    front("Lower grille recessed mesh", [(-.378, .443), (.378, .443), (.365, .315),
                                         (.346, .303), (-.346, .303), (-.365, .315)], -.014, grille)
    wire_grille("Lower grille metal diamond mesh", .353, .315, .438, .019)
    front("Factory front plate surround", [(-.252, .453), (.252, .453), (.252, .348), (-.252, .348)],
          -.026, black)
    front("Number plate face", [(-.232, .441), (.232, .441), (.232, .359), (-.232, .359)],
          -.031, white)
    badge("Front number plate marking", (0, .400), True, "WRX 05", black, .050)

    for side in (-1, 1):
        def mirrored(outline):
            return [(side * x, z) for x, z in outline]

        # A low circular inner projector extending into the wider outer housing.
        outline = [(.434, .567), (.419, .592), (.422, .620), (.437, .644),
                   (.471, .671), (.531, .694), (.618, .717), (.697, .733),
                   (.742, .725), (.771, .704), (.784, .675), (.788, .645),
                   (.780, .611), (.753, .573), (.695, .556), (.625, .551),
                   (.550, .548), (.490, .544), (.455, .551)]
        lamp_surface(f"Swept headlamp seal {side}", outline, side, black, .004)
        inside = [(.607 + (x - .607) * .962, .641 + (z - .641) * .914) for x, z in outline]
        lamp_surface(f"Continuous swept clear headlamp housing {side}", inside, side, light, .007, .006)
        lamp_surface(f"Chrome inner projector reflector {side}", ellipse(.481, .611, .051, .054, 22),
                     side, chrome, .014, .009)
        lamp_surface(f"Inner projector glass {side}", ellipse(.485, .614, .040, .042, 22),
                     side, materials["projector"], .025, .007)
        lamp_surface(f"Outer reflector cup {side}", ellipse(.667, .620, .091, .061, 22),
                     side, chrome, .015, .008)
        lamp_surface(f"Outer reflector glass {side}", ellipse(.667, .621, .077, .047, 22),
                     side, light, .024, .007)
        lamp_surface(f"Parking-light reflector {side}", ellipse(.737, .679, .025, .023, 14),
                     side, light, .019, .008)
        lamp_surface(f"Inlaid upper amber turn reflector {side}", [(.489, .669), (.540, .692),
                      (.610, .712), (.690, .720), (.698, .708), (.656, .682),
                      (.604, .672), (.552, .657), (.526, .643)], side, amber, .013, .005)

        rocker_outline = [(.454, .453), (.643, .463), (.768, .469), (.786, .447),
                          (.758, .359), (.717, .309), (.653, .282), (.548, .283), (.480, .312)]
        front(f"Fog recess weatherstrip {side}", mirrored(rocker_outline), -.006, black)
        blank = [(.622 + (x - .622) * .965, .383 + (z - .383) * .925) for x, z in rocker_outline]
        front(f"Painted fog recess factory blank {side}", mirrored(blank), -.012, p)
        badge(f"Fog STI marking {side}", (.630 * side, .385), True, "STI", magenta, .046)
        front(f"Front corner chin trim {side}", mirrored([(.448, .277), (.739, .285),
               (.763, .263), (.735, .244), (.484, .242)]), -.010, black)

        tail = [(.410, .662), (.426, .706), (.447, .750), (.488, .788), (.550, .814),
                (.625, .838), (.702, .858), (.762, .865), (.786, .850), (.792, .823),
                (.803, .743), (.798, .685), (.778, .653), (.744, .639),
                (.635, .633), (.546, .634), (.483, .639), (.436, .645)]
        lamp_surface(f"Swept rear lamp gasket {side}", tail, side, black, .003, front=False)
        inner = [(.61 + (x - .61) * .972, .738 + (z - .738) * .955) for x, z in tail]
        lamp_surface(f"Red rear light cluster {side}", inner, side, red, .005, .006, front=False)
        lamp_surface(f"Clear rear turn and reverse {side}", [(.476, .752), (.495, .778),
                     (.551, .802), (.625, .827), (.705, .846), (.756, .850), (.780, .827),
                     (.777, .793), (.710, .783), (.623, .772), (.535, .755)],
                     side, white, .011, .004, front=False)
        for x, z, radius in ((.500, .691, .047), (.681, .697, .050)):
            lamp_surface(f"Flush rear lamp reflector {side}", ellipse(x, z, radius, .042),
                         side, materials["red_reflector"], .014, .003, front=False)

    face_panel("Recessed rear plate holder", [(-.251, .517), (.251, .517), (.231, .333),
               (-.231, .333)], False, -.021, black, bevel=.008)
    face_panel("Rear plate", [(-.150, .478), (.150, .478), (.150, .376), (-.150, .376)],
               False, -.024, materials["rear_plate"], bevel=.004)
    badge("Rear plate marking", (0, .429), False, "GD 05", black, .050)
    badge("Trunk Subaru marking", (0, .778), False, "S U B A R U", chrome, .028)
    badge("Trunk WRX marking", (.278, .591), False, "WRX", chrome, .045)
    badge("Trunk STI marking", (-.281, .591), False, "STI", magenta, .044)
    face_panel("Trunk lock", ellipse(-.221, .588, .009, .010), False, -.021, chrome)
    face_panel("Bumper diffuser lower trim", [(-.55, .28), (.55, .28), (.49, .245), (-.49, .245)],
               False, -.011, black, bevel=.004)
    trunk_outline = [(-.509, .891), (-.442, .837), (-.408, .698), (-.370, .622),
                     (-.310, .584), (0, .580), (.310, .584), (.370, .622), (.408, .698),
                     (.442, .837), (.509, .891)]
    tube("Tailgate shut line", [(x, lens_depth(x, z, False) - .001, z) for x, z in trunk_outline],
         materials["panel_gap"], .0015)


def body_details(materials):
    paint, seal, glass, chrome = (materials[key] for key in ("paint", "seal", "mirror", "chrome"))
    def scoop_section(y, width, foot, crown):
        quarter = [(width, y, foot), (width * .951, y, foot + (crown - foot) * .63),
                   (width * .82, y, crown - .009), (width * .57, y, crown - .002)]
        return [(-x, depth, z) for x, depth, z in quarter] + [(0, y, crown)] + list(reversed(quarter))

    scoop_obj = surface("Signature high intercooler scoop", [
        scoop_section(.892, .251, .888, .911),
        scoop_section(1.015, .263, .883, .949),
        scoop_section(1.180, .272, .868, .974),
        scoop_section(1.371, .282, .853, .992),
        scoop_section(1.522, .284, .845, .989),
    ], paint, smooth=True)
    bevel = scoop_obj.modifiers.new("Rolled scoop edge", "BEVEL")
    bevel.width, bevel.segments = .005, 2
    throat = scoop_section(1.525, .275, .861, .981)
    solid("Recessed intercooler scoop opening", throat, (0, -.071, 0), seal, bevel=.006)
    screen = scoop_section(1.529, .245, .876, .969)
    solid("Intercooler screen", screen, (0, -.012, 0), materials["grille"], bevel=.002)

    wing = group("rear wing")
    # Molded continuous frame. The lower contour wraps into the trunk with
    # large corner radii, while the top stays a thin airfoil across the span.
    outside = [(0, .919), (.542, .918), (.660, .920), (.710, .935), (.743, .970),
               (.749, 1.019), (.736, 1.132), (.719, 1.244), (.697, 1.274),
               (.631, 1.292), (.460, 1.296), (0, 1.300)]
    opening = [(0, .958), (.531, .953), (.614, .957), (.643, .976), (.671, 1.008),
               (.685, 1.044), (.674, 1.135), (.661, 1.221), (.638, 1.249),
               (.591, 1.264), (.439, 1.272), (0, 1.273)]

    def frame_profile(half, leading):
        profile = half + [(-x, z) for x, z in reversed(half[1:-1])]
        points = []
        for x, z in profile:
            height = (z - .915) / .385
            y = -2.104 + .055 * height ** 2 + .019 * (abs(x) / .750) ** 2
            if leading:
                y += .178 + .046 * (1 - (abs(x) / .75) ** 2) + .019 * height
            points.append((x, y, z + (.006 if leading else 0)))
        return points

    sections = [frame_profile(half, leading) for half, leading in
                ((outside, False), (outside, True), (opening, True), (opening, False))]
    stride = len(sections[0])
    faces = [(a * stride + i, a * stride + (i + 1) % stride,
              ((a + 1) % 4) * stride + (i + 1) % stride, ((a + 1) % 4) * stride + i)
             for a in range(4) for i in range(stride)]
    deck_wing = mesh("Molded rear airfoil and rounded supports", wing,
                     [point for section in sections for point in section], faces, paint, True)
    regular_normals(deck_wing)
    bevel = deck_wing.modifiers.new("Rounded spoiler profile", "BEVEL")
    bevel.width, bevel.segments = .009, 3
    solid("Wing center brake strip", [(-.18, -2.105, .946), (.18, -2.105, .946),
          (.18, -2.105, .932), (-.18, -2.105, .932)], (0, .006, .001), materials["red_deep"], parent=wing)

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
            ("Front fender", ((.859, .873), (.807, .784), (.780, .606), (.775, .458), (.809, .251))),
            ("B-pillar", ((-.255, .914), (-.245, .789), (-.236, .560), (-.231, .341), (-.231, .252))),
            ("Rear door", ((-1.151, .917), (-1.142, .822), (-1.108, .746), (-1.009, .692),
                           (-.882, .566), (-.858, .409), (-.841, .252))),
        ):
            tube(f"{label} panel gap {side}", [skin(y, z) for y, z in seam], materials["panel_gap"], .0015)

        for label, y, z in (("Front", -.047, .823), ("Rear", -.831, .850)):
            coords = [skin(y + ey, z + ez, .005) for ey, ez in ellipse(0, 0, .062, .021, 16)]
            solid(f"{label} door recess {side}", coords, (-side * .011, 0, 0), materials["paint_deep"], bevel=.003)
            coords = [skin(y + ey, z + .004 + ez, .013) for ey, ez in ellipse(0, 0, .052, .009, 14)]
            solid(f"{label} body-color door handle {side}", coords, (-side * .027, 0, 0), paint, bevel=.004)

        marker = [skin(.925 + ey, .737 + ez, .003) for ey, ez in ellipse(0, 0, .026, .012, 16)]
        solid(f"Clear side repeater {side}", marker, (-side * .013, 0, 0), materials["white"], bevel=.002)
        # STi aerodynamic sill: a thin faceted outer extension between the wells.
        sill = [(side * x, y, z) for x, y, z in ((.804, -.840, .231), (.832, -.786, .238),
                (.817, .775, .232), (.814, .849, .213), (.787, .822, .192), (.784, -.819, .185))]
        solid(f"Shaped rocker extension {side}", sill, (-side * .068, 0, 0), paint, bevel=.007)
        mirror_base = [(side * .745, .740, .925), (side * .782, .781, .930),
                       (side * .832, .751, .943), (side * .847, .685, .952)]
        solid(f"Mirror pedestal {side}", mirror_base, (0, 0, .038), seal, bevel=.009)
        mirror_outline = [(side * x, .700, z) for x, z in ((.817, .936), (.825, .995),
                          (.867, 1.018), (.967, 1.014), (.995, .994), (.994, .951),
                          (.965, .933), (.858, .927))]
        solid(f"Painted door mirror {side}", mirror_outline, (0, .101, 0), paint, bevel=.013)
        mirror_surface = [(x, y - .005, z) for x, y, z in mirror_outline]
        cx, cz = .908 * side, .978
        inset = [(cx + (x - cx) * .84, y, cz + (z - cz) * .78) for x, y, z in mirror_surface]
        solid(f"Mirror glass {side}", inset, (0, .009, 0), glass, bevel=.003)

    for side in (-1, 1):
        tube(f"Parked windscreen wiper {side}", [
            (side * .553, .925, .904), (side * .437, .921, .915),
            (side * .185, .932, .925), (side * .048, .932, .928),
        ], seal, .0045)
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
        bpy.ops.object.select_all(action="DESELECT")
        for piece in pieces:
            bpy.context.view_layer.objects.active = piece
            piece.select_set(True)
            for modifier in list(piece.modifiers):
                bpy.ops.object.modifier_apply(modifier=modifier.name)
        if len(pieces) < 2:
            continue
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
        "paint": ("subaru_bodypaint", (.008, .112, .365), .46, .28),
        "paint_deep": ("door recess", (.021, .034, .057), .29, .45),
        "panel_gap": ("panel gap", (.011, .018, .035), .08, .74),
        "seal": ("black TPU trim", (.014, .017, .021), .10, .72),
        "glass": ("cool windscreen glass", (.053, .088, .112), .04, .18),
        "mirror": ("rear-view mirror glass", (.12, .17, .203), .65, .21),
        "cockpit": ("molded anthracite cabin", (.022, .027, .035), .01, .89),
        "seat_blue": ("STI blue seat fabric", (.006, .016, .034), 0, .93),
        "grille": ("black aluminum insert", (.035, .044, .052), .35, .63),
        "grille_wire": ("dark brushed grille mesh", (.15, .16, .17), .58, .38),
        "chrome": ("polished nickel", (.55, .58, .62), .73, .24),
        "headlamp": ("headlamp reflector", (.64, .70, .77), .20, .24),
        "projector": ("projector glass", (.31, .391, .48), .24, .21),
        "smoked": ("smoked lamp bezel", (.105, .128, .155), .36, .44),
        "red": ("red acrylic", (.540, .019, .031), .20, .35),
        "red_deep": ("red rear reflector", (.26, .007, .019), .36, .36),
        "red_reflector": ("rear lens inner red", (.45, .012, .023), .29, .30),
        "rear_plate": ("rear license plate amber", (.72, .46, .037), .10, .45),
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
    glass = materials["glass"]
    glass.blend_method = "BLEND"
    glass.node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = .56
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

"""Rebuild the A80 wheel assemblies, body kit, glazing and optics with the factory chassis UV0.

Run from the repo with Blender 4.x:
    OPENBLAS_NUM_THREADS=1 blender -b -t 1 --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-supra.py
"""

import json
import math
from pathlib import Path
import struct

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "src/assets/vehicles2"
SOURCE = ASSETS / "supra.glb"
OUTPUT = ASSETS / "supra-rig.glb"
BODY_LENGTH = 4.5
# Metres in the game frame, measured at the centre of the factory rim lips.
AXLES = {"F": (-1.25, .824, .366), "R": (1.24, .825, .360)}


def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    surface = mat.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*color, 1)
    surface.inputs["Metallic"].default_value = metallic
    surface.inputs["Roughness"].default_value = roughness
    return mat


def part(name, parent, vertices, faces, mat, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.materials.append(mat)
    data.update()
    bm = bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    for face in bm.faces:
        face.smooth = smooth
    bm.to_mesh(data)
    bm.free()
    result = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(result)
    if parent is not None:
        result.parent = parent
    return result


def lathe(name, parent, profile, mat, segments=48):
    angles = [math.tau * i / segments for i in range(segments)]
    vertices = [(x, radius * math.cos(angle), radius * math.sin(angle))
                for x, radius in profile for angle in angles]
    faces = []
    for row in range(len(profile)):
        next_row = (row + 1) % len(profile)
        for i in range(segments):
            n = (i + 1) % segments
            faces.append((row * segments + i, row * segments + n,
                          next_row * segments + n, next_row * segments + i))
    return part(name, parent, vertices, faces, mat, smooth=True)


def rim(name, hub, side, count, narrow, finish, lip, polished):
    vertices, faces = [], []
    for i in range(count):
        angle = math.tau * i / count
        points = [(.064, -.26), (.066, .25), (.159, .17), (.264, .14),
                  (.268, -.125), (.172, -.182)]
        if narrow:
            points = [(.066, -.17), (.068, .17), (.153, .15), (.267, .135),
                      (.268, -.145), (.172, -.135)]
        start = len(vertices)
        for depth in (.102, .136):
            vertices.extend((side * (depth + radius * .034),
                             radius * math.cos(angle + offset),
                             radius * math.sin(angle + offset))
                            for radius, offset in points)
        size = len(points)
        faces.extend([tuple(start + j for j in reversed(range(size))),
                      tuple(start + size + j for j in range(size))])
        for j in range(size):
            following = (j + 1) % size
            faces.append((start + j, start + following, start + size + following, start + size + j))
    result = part(name, hub, vertices, faces, finish)
    bevel = result.modifiers.new("Machined spoke edges", "BEVEL")
    bevel.width, bevel.segments = .004, 2
    # The extra rim pieces are children of the selected variant rather than
    # of the spinning hub so their finishes follow the rim selection.
    lathe(name + "_lip", result, [(side * x, r) for x, r in (
        (.11, .259), (.151, .259), (.16, .268), (.158, .279),
        (.143, .286), (.115, .280))], lip)
    lathe(name + "_center", result, [(side * x, r) for x, r in (
        (.092, .002), (.151, .002), (.151, .066), (.132, .079),
        (.102, .079))], finish)
    lathe(name + "_badge", result, [(side * x, r) for x, r in (
        (.15, .001), (.155, .001), (.155, .023), (.15, .027))], polished)


def wheel(name, forward, side, track, radius, materials):
    tire, steel, graphite, polished, titanium, brake = materials
    carrier = bpy.data.objects.new("wheel_carrier_" + name, None)
    bpy.context.collection.objects.link(carrier)
    carrier.location = (side * track, -forward, radius)
    hub = bpy.data.objects.new("hub_center_" + name, None)
    bpy.context.collection.objects.link(hub)
    hub.parent = carrier
    lathe("tire_" + name, hub, [(side * x, r) for x, r in (
        (-.174, .267), (-.178, .308), (-.159, radius - .015), (-.124, radius),
        (.108, radius), (.142, radius - .013), (.166, radius - .039),
        (.165, .283), (.148, .269), (.105, .256), (-.141, .254)
    )], tire)
    lathe("wheel_barrel_" + name, hub, [(side * x, r) for x, r in (
        (-.143, .252), (.114, .252), (.126, .257), (.123, .271), (-.142, .270)
    )], graphite)
    lathe("brake_disc_" + name, hub, [(side * x, r) for x, r in (
        (.036, .068), (.076, .068), (.076, .223), (.050, .224), (.036, .218)
    )], steel)
    rim("rim_factory_" + name, hub, side, 5, False, graphite, polished, polished)
    rim("rim_mesh_" + name, hub, side, 12, True, titanium, titanium, polished)
    # Anchor the fixed caliper at the top rear quadrant. The hub spins the
    # disc and wheel around it, while the caliper stays on the upright.
    min_y, max_y = (.075, .193)
    min_z, max_z = (.121, .225)
    vertices = [(side * x, y, z) for x in (.035, .096)
                for y, z in ((min_y, min_z), (min_y, max_z),
                             (max_y, max_z), (max_y, min_z))]
    caliper = part("brake_caliper_" + name, carrier, vertices,
                   [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (2, 6, 7, 3),
                    (3, 7, 4, 0), (1, 5, 6, 2)], brake)
    bevel = caliper.modifiers.new("Rounded casting edges", "BEVEL")
    bevel.width, bevel.segments = .018, 2
    wheel_well(name, carrier.location, side, radius, tire)


def wheel_well(name, center, side, radius, tire):
    # Taper the ends into the body and leave room for the articulated tire.
    steps = 32
    clearance = radius + (.082 if name.startswith("F") else .065)
    sections = ((.455, clearance, 109), (.73, clearance, 105),
                (.933, clearance - .008, 99))
    vertices = []
    for width, opening, sweep in sections:
        for index in range(steps + 1):
            fraction = 2 * index / steps - 1
            angle = math.radians(sweep * fraction)
            taper = max(0, (abs(fraction) - .74) / .26)
            depth = width - abs(center.x) - .09 * taper ** 2
            vertices.append((side * depth, opening * math.sin(angle),
                             opening * math.cos(angle)))
    stride = steps + 1
    faces = [(base + i, base + i + 1, base + stride + i + 1, base + stride + i)
             for base in (0, stride) for i in range(steps)]
    # The inboard backing closes views into the hollow source body.
    vertices.extend(((vertices[steps][0], .24, .19 - radius),
                     (vertices[0][0], -.24, .19 - radius)))
    faces.append(tuple(range(stride)) + (len(vertices) - 2, len(vertices) - 1))
    faces = [face[::-1] if side < 0 else face for face in faces]
    liner = part("wheel_well_" + name, None, vertices, faces, tire, smooth=True)
    liner.location = center.copy()



def rounded_contour(points, steps=4):
    """Sample a closed profile while keeping the authored corner positions."""
    contour = []
    for index, (x, y) in enumerate(points):
        first = points[index - 1]
        next_point = points[(index + 1) % len(points)]
        last = points[(index + 2) % len(points)]
        for step in range(steps):
            t = step / steps
            u = t * t
            v = u * t
            contour.append(tuple(
                (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * u
                 + (-a + 3 * b - 3 * c + d) * v) / 2
                for a, b, c, d in zip(first, (x, y), next_point, last)
            ))
    return contour


def nose_hit(tree, x, height):
    point, *_ = tree.ray_cast(Vector((x, 4, height)), Vector((0, -1, 0)))
    return point.y if point is not None else 0


def lamp_surface(chassis):
    tree = BVHTree.FromPolygons(
        [vertex.co for vertex in chassis.data.vertices],
        [tuple(face.vertices) for face in chassis.data.polygons],
    )

    def depth(x, height):
        # Fit to both sides of the baked nose, averaging over nearby samples
        # so the replacement optics don't follow small scan ripples.
        return sum(
            max(nose_hit(tree, x + dx, height + dy), nose_hit(tree, -x - dx, height + dy))
            for dx, dy in ((0, 0), (.011, 0), (-.011, 0), (0, .011), (0, -.011))
        ) / 5

    return depth


def shaped_lens(name, side, outline, center, rings, depth, finish, cap=True):
    """Build a curved lens face or bezel in the front plane of the nose."""
    width, height = center
    vertices = []
    for scale, offset in rings:
        for x, y in outline:
            x = width + (x - width) * scale
            y = height + (y - height) * scale
            vertices.append((side * x, depth(x, y) + offset, y))
    stride = len(outline)
    faces = [(base + i, base + (i + 1) % stride,
              base + stride + (i + 1) % stride, base + stride + i)
             for base in range(0, len(vertices) - stride, stride) for i in range(stride)]
    if cap:
        center_index = len(vertices)
        vertices.append((side * width, depth(width, height) + rings[-1][1], height))
        faces.extend((center_index - stride + i, center_index - stride + (i + 1) % stride,
                      center_index) for i in range(stride))
    if side < 0:
        faces = [face[::-1] for face in faces]
    part(name, None, vertices, faces, finish, smooth=True)



FASCIA_HEIGHTS = np.array((.233, .254, .290, .345, .420, .482, .535, .576, .602, .625, .648))
FASCIA_DEPTHS = np.array((2.231, 2.235, 2.224, 2.217, 2.219, 2.221, 2.219, 2.204, 2.181, 2.151, 2.112))
FASCIA_SLOPES = np.gradient(FASCIA_DEPTHS, FASCIA_HEIGHTS)


def smoothstep(start, end, values):
    band = np.clip((values - start) / (end - start), 0, 1)
    return band ** 2 * (3 - 2 * band)


def bumper_depth(x, y):
    """The curved A80 bumper face and its molded borders over the three intakes."""
    width = np.abs(x)
    row = np.clip(np.searchsorted(FASCIA_HEIGHTS, y) - 1, 0, len(FASCIA_HEIGHTS) - 2)
    span = FASCIA_HEIGHTS[row + 1] - FASCIA_HEIGHTS[row]
    t = np.clip((y - FASCIA_HEIGHTS[row]) / span, 0, 1)
    body = ((1 + 2 * t) * (1 - t) ** 2 * FASCIA_DEPTHS[row]
            + t * (1 - t) ** 2 * span * FASCIA_SLOPES[row]
            + t ** 2 * (3 - 2 * t) * FASCIA_DEPTHS[row + 1]
            + t ** 2 * (t - 1) * span * FASCIA_SLOPES[row + 1])
    body -= .235 * width ** 2 + .133 * (width / .94) ** 8
    center = ((x / .536) ** 4 + ((y - .389) / .082) ** 4) ** .25
    side = (((width - .701) / .111) ** 4 + ((y - .398) / .081) ** 4) ** .25
    depression = 1 - smoothstep(.83, 1.089, np.minimum(center, side))
    return body - .052 * depression



def fair_hood(positions, normals):
    """Soften local scan dents along the A80 hood without moving its seams."""
    x, y, z = positions.T
    envelope = (smoothstep(-2.04, -1.88, z) * (1 - smoothstep(-1.25, -1.06, z))
                * (1 - smoothstep(.49, .72, np.abs(x))) * smoothstep(.75, .83, y))
    candidates = positions[(y > .74) & (z < -1.02) & (z > -2.12) & (np.abs(x) < .75)].copy()
    for index in np.flatnonzero(envelope > .001):
        offset = candidates - positions[index]
        radius = np.hypot(offset[:, 0] / .180, offset[:, 2] / .235)
        nearby = (radius < 1) & (np.abs(offset[:, 1]) < .087)
        if nearby.sum() < 12:
            continue
        across, height, length = offset[nearby].T
        weight = (1 - radius[nearby] ** 2) ** 2
        surface = np.column_stack((np.ones(len(across)), across, length, across ** 2,
                                   across * length, length ** 2))
        fit, _, rank, _ = np.linalg.lstsq(surface * weight[:, None], height * weight, rcond=None)
        if rank != 6:
            continue
        positions[index, 1] += .72 * envelope[index] * np.clip(fit[0], -.028, .028)
        normal = np.array((-fit[1], 1, -fit[2]))
        normal /= np.linalg.norm(normal)
        blended = normals[index] + .54 * envelope[index] * (normal - normals[index])
        normals[index] = blended / np.linalg.norm(blended)

def fair_front_bumper(positions):
    # The new UV-mapped front shell closes over the old intake, number
    # plate and molding. Recess the baked faces only under that shell.
    x, y, z = positions.T
    envelope = smoothstep(.246, .277, y) * (1 - smoothstep(.613, .639, y))
    width = np.abs(x)
    envelope *= 1 - smoothstep(.812, .944, width)
    front = smoothstep(1.70, 1.91, -z)
    positions[:, 2] += np.maximum(0, -z - bumper_depth(x, y) + .019) * envelope * front
    molding = smoothstep(.548, .575, y) * (1 - smoothstep(.609, .639, y))
    molding *= smoothstep(.756, .865, width) * smoothstep(1.59, 1.81, -z)
    positions[:, 0] *= 1 - .033 * molding
    positions[:, 1] -= .72 * (y - .593) * molding
    positions[:, 2] += .064 * molding


def front_bumper_skin(positions, faces):
    # These UVs are on a stock paint island which stays unprinted on the
    # approved wraps. The new bumper is part of their existing chassis material.
    divisions = 60
    rows = 48
    surface = BVHTree.FromPolygons([(x, -z, y) for x, y, z in positions], faces.tolist(),
                                   all_triangles=True)
    verts, coordinates = [], []
    for row in range(rows + 1):
        v = row / rows
        for column in range(divisions + 1):
            u = column / divisions
            x = (2 * u - 1) * .947
            top = .647 - .022 * (abs(x) / .947) ** 2
            y = .234 + v * (top - .234)
            boundary = (smoothstep(.234, .269, y) * (1 - smoothstep(top - .028, top, y))
                        * (1 - smoothstep(.823, .947, abs(x))))
            depth = bumper_depth(x, y)
            if boundary < 1:
                backing = min(depth, nose_hit(surface, x, y) - .009)
                depth = backing + (depth - backing) * boundary
            verts.append((x, y, -depth))
            coordinates.append((.044 + .018 * u, .606 + .009 * v))
    stride = divisions + 1
    triangles = [(base + i, base + i + stride, base + i + 1)
                 for base in range(0, rows * stride, stride) for i in range(divisions)]
    triangles.extend((base + i + 1, base + i + stride, base + i + stride + 1)
                     for base in range(0, rows * stride, stride) for i in range(divisions))
    grid = np.array(verts).reshape(rows + 1, stride, 3)
    across = np.gradient(grid, axis=1)
    upward = np.gradient(grid, axis=0)
    normals = np.cross(upward, across).reshape(-1, 3)
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)
    return np.array(verts), normals, np.array(coordinates), np.array(triangles)


def grill_grid(name, finish, center, size, offset, side=1, rounded=True):
    """Lay the intake surface or ribs on the same curvature as the bumper."""
    width, height = center
    half_width, half_height = size
    columns = 28 if half_width > .4 else 14
    rows = 10 if rounded else 1
    vertices = []
    for row in range(rows + 1):
        v = 2 * row / rows - 1
        limit = (1 - (.995 * abs(v)) ** 4) ** .25 if rounded else 1
        y = height + v * half_height
        for column in range(columns + 1):
            u = 2 * column / columns - 1
            x = side * (width + u * limit * half_width)
            vertices.append((x, bumper_depth(x, y) + offset, y))
    stride = columns + 1
    faces = [(base + i, base + i + stride, base + i + stride + 1, base + i + 1)
             for base in range(0, rows * stride, stride) for i in range(columns)]
    if side < 0:
        faces = [face[::-1] for face in faces]
    part(name, None, vertices, faces, finish, smooth=True)


def fit_front_grilles():
    recess = material("supra_recessed_intake", (.015, .020, .025), .08, .74)
    ribs = material("supra_grille_slats", (.043, .048, .052), .27, .61)
    grill_grid("supra_center_intake", recess, (0, .389), (.513, .073), .006)
    for index, height in enumerate((.352, .384, .417)):
        grill_grid(f"supra_grille_slat_{index}", ribs, (0, height), (.486, .003), .014, rounded=False)
    for label, side in (("L", -1), ("R", 1)):
        grill_grid("supra_side_intake_" + label, recess, (.701, .398), (.101, .071), .007, side)


def ellipse(center, size, steps=32):
    x, y = center
    width, height = size
    angles = (math.tau * index / steps for index in range(steps))
    return [(x + width * math.cos(angle), y + height * math.sin(angle)) for angle in angles]

def fit_front_lamps(chassis):
    depth = lamp_surface(chassis)
    gasket = material("supra_lamp_gasket", (.010, .013, .018), .08, .55)
    dome = material("supra_smoked_lens", (.087, .108, .131), .18, .34)
    chrome = material("supra_optical_reflector", (.41, .47, .54), .62, .23)
    projector = material("supra_projector_glass", (.085, .130, .176), .22, .18)
    amber = material("supra_amber_indicator", (.67, .175, .022), .13, .25)
    outline = rounded_contour((
        (.337, .650), (.354, .716), (.404, .772), (.497, .805), (.625, .824),
        (.755, .824), (.823, .795), (.851, .745), (.862, .688), (.832, .648),
        (.708, .633), (.546, .631), (.406, .632),
    ))
    indicator = rounded_contour((
        (.633, .424), (.635, .443), (.653, .451), (.728, .451),
        (.756, .443), (.760, .428), (.742, .417), (.656, .417),
    ))

    badge = ellipse((0, .714), (.073, .039))
    shaped_lens("supra_nose_badge_base", 1, badge, (0, .714),
                [(1, .014), (.93, .020)], depth, gasket)
    for name, center, size in (
        ("outer", (0, .714), (.070, .037)),
        ("horizontal", (0, .725), (.055, .019)),
        ("vertical", (0, .713), (.023, .034)),
    ):
        shaped_lens("supra_nose_badge_" + name, 1, ellipse(center, size), center,
                    [(1, .024), (.96, .028), (.84, .026)], depth, chrome, cap=False)

    for label, side in (("L", -1), ("R", 1)):
        shaped_lens("supra_headlight_seal_" + label, side, outline, (.601, .727),
                    [(1.025, .014), (.966, .022)], depth, gasket, cap=False)
        shaped_lens("supra_headlight_housing_" + label, side, outline, (.601, .727),
                    [(.982, .022), (.88, .032), (.32, .037)], depth, dome)
        for index, (x, y, radius) in enumerate(((.474, .702, .064), (.622, .722, .057),
                                                (.754, .719, .045)), 1):
            aperture = ellipse((x, y), (radius, radius))
            name = f"supra_front_optic_{label}_{index}"
            shaped_lens(name + "_chrome", side, aperture, (x, y),
                        [(1, .042), (.88, .053), (.74, .049)], depth, chrome, cap=False)
            shaped_lens(name + "_glass", side, aperture, (x, y),
                        [(.76, .049), (.59, .055), (.25, .059)], depth, projector)

        def marker_depth(x, y):
            return float(bumper_depth(x, y)) + .014

        shaped_lens("supra_indicator_recess_" + label, side, indicator, (.698, .435),
                    [(1.065, .004), (1.0, .010)], marker_depth, gasket)
        shaped_lens("supra_front_indicator_" + label, side, indicator, (.698, .435),
                    [(.90, .011), (.72, .018)], marker_depth, amber)


def fit_lower_trim(chassis):
    depth_at = lamp_surface(chassis)
    finish = material("supra_lower_bumper_trim", (.018, .020, .025), .18, .52)
    slices = 56
    vertices = []
    for height, forward in ((.233, .0), (.224, .007), (.215, .003), (.212, -.013)):
        for i in range(slices + 1):
            x = .933 * (2 * i / slices - 1)
            tuck = .018 * smoothstep(.82, .933, abs(x))
            depth = max(depth_at(x, .242), bumper_depth(x, .244))
            vertices.append((x, min(2.250, depth + forward) - tuck, height + tuck * .31))
    stride = slices + 1
    faces = [(base + i, base + i + 1, base + i + stride + 1, base + i + stride)
             for base in range(0, 3 * stride, stride) for i in range(slices)]
    part("supra_lower_bumper_trim", None, vertices, faces, finish, smooth=True)


def rear_depth(x, y):
    """Rolled lower edge, plate pocket and upper bumper shelf, in car metres."""
    span = np.abs(x)
    depth = np.interp(y, [.29, .36, .399, .416, .435, .47, .55, .66, .75, .776, .794, .810, .826, .835],
                      [2.066, 2.159, 2.211, 2.229, 2.236, 2.234, 2.230, 2.238, 2.246, 2.243,
                       2.231, 2.205, 2.147, 2.113])
    depth -= .155 * span**2 + .046 * (span / .76)**12
    # Slightly splayed opening. The centre is flat to accept a rigid plate.
    u = span / (.365 + .24 * (y - .608))
    v = (y - .608) / .105
    pocket = 1 - smoothstep(.78, 1.07, (u**8 + v**8)**.125)
    return depth + (2.162 + .055 * (y - .608) - depth) * pocket


def painted_strip(grid, outward):
    """Share the clean orange island of the chin spoiler without tracing over the livery."""
    grid = np.asarray(grid)
    rows, stride = grid.shape[:2]
    u, v = np.meshgrid(np.linspace(.047, .059, stride), np.linspace(.608, .613, rows))
    uv = np.stack((u, v), -1).reshape(-1, 2)
    normals = np.cross(np.gradient(grid, axis=1), np.gradient(grid, axis=0))
    normals /= np.linalg.norm(normals, axis=2, keepdims=True)
    corners = [i for i in range((rows - 1) * stride) if i % stride < stride - 1]
    faces = np.array([(i, i + 1, i + stride) for i in corners] +
                     [(i + 1, i + stride + 1, i + stride) for i in corners])
    if normals[rows // 2, stride // 2] @ outward < 0:
        faces = faces[:, ::-1]
        normals *= -1
    return grid.reshape(-1, 3), normals.reshape(-1, 3), uv, faces


def rear_skin(positions, faces):
    x, y, z = positions.T
    width = abs(x)
    # Retire the baked silencer, unsupported bottom triangles and plate under
    # the new skin. Keep the two wrap-bearing quarters and upper deck intact.
    y += .98 * np.maximum(.207 - y, 0) * (1 - smoothstep(.54,.63,width))
    low = smoothstep(1.47, 1.76, z) * (1 - smoothstep(.68, .76, width))
    y += low * np.maximum(.302 - y, 0) * .97
    z -= low * (1 - smoothstep(.35, .43, y)) * np.maximum(z - 1.982, 0) * .94
    cover = smoothstep(1.91, 2.05, z) * (1 - smoothstep(.705, .804, width))
    cover *= 1 - smoothstep(.795, .832, y)
    z -= cover * np.maximum(z - rear_depth(x, y) + .042, 0)
    # Flatten the old cloudy lenses below the new housings.
    lamps = smoothstep(.195, .269, width) * (1 - smoothstep(.655, .761, width))
    lamps *= smoothstep(.80, .834, y) * (1 - smoothstep(.932, .979, y))
    z -= lamps * smoothstep(1.94, 2.045, z) * np.maximum(z - (2.078 - .17*x*x), 0)

    tree = BVHTree.FromPolygons(positions.tolist(), faces.tolist(), all_triangles=True)
    heights = [.301, .344, .37, .393, .416, .435, .47, .489, .5, .513, .526, .54,
               .575, .61, .65, .679, .693, .704, .718, .732, .75, .776, .794, .81, .826, .839]
    half = [0, .065, .13, .2, .245, .266, .284, .302, .32, .338, .356, .374, .392,
            .411, .44, .49, .54, .59, .64, .68, .711, .735, .758, .775, .791, .81, .831]
    X, Y = np.meshgrid([-x for x in half[:0:-1]] + half, heights)
    Z = rear_depth(X, Y)
    boundary = (1 - smoothstep(.706, .831, abs(X))) * (1 - smoothstep(.808, .839, Y))
    boundary *= smoothstep(.301, .397, Y)
    for i, j in np.argwhere(boundary < 1):
        p = tree.ray_cast((X[i, j], Y[i, j], 3), (0, 0, -1))[0]
        if p and p.z > 1.7:
            Z[i, j] += (1 - boundary[i, j]) * (p.z - .009 - Z[i, j])
    return painted_strip(np.stack((X, Y, Z), -1), (0, 0, 1))


def panel(finish, rings, outward, cap=True, smooth=True, sealed=False):
    """Loft closed contours in game axes. Keep normals facing out even on open shells."""
    count = len(rings[0])
    verts = [(x, -z, y) for ring in rings for x, y, z in ring]
    faces = [(a + i, a + (i + 1) % count, a + (i + 1) % count + count, a + i + count)
             for a in range(0, len(verts) - count, count) for i in range(count)]
    if cap:
        last = len(verts)
        verts.append(tuple(np.mean(verts[-count:], axis=0)))
        faces.extend((last - count + i, last - count + (i + 1) % count, last) for i in range(count))
    if sealed:
        faces.extend((tuple(reversed(range(count))), tuple(range(len(verts) - count, len(verts)))))
        return part(finish.name, None, verts, faces, finish, smooth=smooth)
    mesh = bpy.data.meshes.new(finish.name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(finish)
    mesh.update()
    dx, dy, dz = outward
    if sum(f.area * f.normal.dot((dx, -dz, dy)) for f in mesh.polygons) < 0:
        mesh.flip_normals()
    for f in mesh.polygons:
        f.use_smooth = smooth
    obj = bpy.data.objects.new(finish.name, mesh)
    bpy.context.collection.objects.link(obj)


def inset(finish, contour, center, profile, surface, outward=(0, 0, 1), cap=True):
    u, v = center
    panel(finish, [[surface(u + (a-u)*scale, v + (b-v)*scale, lift) for a, b in contour]
                   for scale, lift in profile], outward, cap)


def rounded_box(x, y, w, h, r):
    return [(x + sx*(w-r) + r*math.cos(a), y + sy*(h-r) + r*math.sin(a))
            for i, (sx, sy) in enumerate(((1,1), (-1,1), (-1,-1), (1,-1)))
            for a in (i*math.pi/2, (i+.5)*math.pi/2, (i+1)*math.pi/2)]


def rear_lights(black, graphite, steel, ruby, amber, white):
    # Two red rings flank the clear reversing and amber indicator lenses.
    outline = rounded_contour(((.218,.837), (.235,.898), (.276,.947), (.343,.961),
                               (.604,.962), (.68,.948), (.722,.916), (.74,.858),
                               (.711,.822), (.592,.818), (.303,.819)), 3)
    for side in (-1, 1):
        def tail(x, y, d):
            return side*x, y, 2.116 - .178*x*x - .04*(y-.89) + d
        inset(black, outline, (.49,.89), [(1.07,-.029), (1.04,.002), (.98,.006),
                                         (.86,.001), (.46,.001)], tail)
        inset(graphite, outline, (.49,.89), [(1.012,.005), (.971,.008)], tail, cap=False)
        for x, y, radius, lens in ((.306,.888,.038,amber), (.401,.887,.049,white),
                                   (.51,.887,.051,ruby), (.615,.89,.052,ruby)):
            circle = ellipse((x,y), (radius, radius), 20)
            inset(steel if lens == white else graphite, circle, (x,y),
                  [(1.048,.004), (1,.011), (.89,.01)], tail, cap=False)
            inset(lens, circle, (x,y), [(.925,.009), (.81,.016), (.62,.017), (.55,.011)], tail, cap=False)
            inset(graphite, circle, (x,y), [(.57,.011), (.46,.01)], tail, cap=False)
            inset(lens, circle, (x,y), [(.48,.01), (.34,.014)], tail)
    def emblem(x, y, d):
        return x, y, 2.127 - .17*x*x + d
    center = (0,.928)
    inset(black, ellipse(center,(.055,.035),24), center, [(1,-.023), (.97,.012)], emblem)
    for c,r in ((center,(.054,.034)), ((0,.937),(.042,.015)), (center,(.016,.031))):
        inset(steel, ellipse(c,r,24), c, [(1,.013), (.93,.017), (.81,.015)], emblem, cap=False)
    # Slim third brake light over the hatch release.
    def hatch(x, y, d):
        return x, y, 2.142 - .21*x*x + d
    contour = rounded_box(0, 1.028, .139, .017, .011)
    inset(black, contour, (0, 1.028), [(1.10,-.04), (1,.01)], hatch)
    inset(ruby, rounded_box(0, 1.028, .122, .009, .008), (0, 1.028), [(1,.011), (.94,.016)], hatch)


def registration(black, steel, white):
    def plane(x, y, d):
        return x, y, 2.162 + .055*(y-.608) + d

    frame = rounded_box(0,.608,.213,.077,.014)
    inset(black, frame, (0,.608), [(1,-.005), (.993,.013), (.96,.019)], plane)
    inset(white, rounded_box(0,.608,.197,.064,.009), (0,.608), [(1,.019), (.995,.022)], plane)
    for x in (-.174,.174):
        inset(steel, ellipse((x,.643),(.007,.007),8), (x,.643), [(1,.022), (.81,.026)], plane)
    # Small stamped A80 plate. Stroke geometry stays readable with no extra atlas.
    for cx, pattern in ((-.079,"abcefg"), (0,"abcdefg"), (.079,"abcdef")):
        for i, (u,v) in enumerate(((0,1),(1,.5),(1,-.5),(0,-1),(-1,-.5),(-1,.5),(0,0))):
            if "abcdefg"[i] not in pattern:
                continue
            x, y = cx + .024*u, .608 + .038*v
            w, h = (.006,.0185) if u else (.023,.006)
            panel(black, [[plane(x+a,y+b,.024) for a,b in [(-w,-h),(w,-h),(w,h),(-w,h)]]], (0,0,1))


def diffuser(black, graphite, steel, ruby):
    # Turn the diffuser under the bumper, clear of the rear tires at both ends.
    def depth(x):
        return 2.213 - .211*x*x - .116*(x/.79)**10
    sections = []
    for x in np.linspace(-.794, .794, 33):
        z = depth(x)
        fall = .026 * smoothstep(.59,.79,abs(x))
        sections.append([(x, y-fall, max(1.68, z+d)) for y,d in
                         ((.417,-.18),(.409,-.048),(.389,.009),(.376,.016),
                          (.364,.011),(.331,-.047),(.273,-.062),(.252,-.032),
                          (.238,-.03),(.222,-.21),(.216,-.404))])
    panel(graphite, sections, (0,0,1), cap=False, smooth=False, sealed=True)
    for x in (-.411,-.229,-.075,.075,.229,.411,.684,-.684):
        z = depth(x)
        blade = [(.219,-.381),(.255,-.27),(.298,-.045),(.302,-.019),(.209,-.01),(.195,-.036)]
        part("valance_vane", None, [(x+w,-z-d,y) for w in (-.006,.006) for y,d in blade],
             [tuple(range(6)),tuple(range(6,12))] +
             [(i,(i+1)%6,(i+1)%6+6,i+6) for i in range(6)], black)
    # Single left canister, rolled lip and a deep, closed, sooted bore.
    def tube(profile, mat, cap):
        rings = [[(x - .118*(z-2.24), y, z + .119*(x+.559)) for x,y in
                  ellipse((-.559,.315),(r,r),32)] for z,r in profile]
        panel(mat, rings, (0,0,1), cap)
    tube([(1.956,.081),(2.085,.082),(2.122,.074),(2.222,.074),
          (2.239,.071),(2.241,.065),(2.232,.062)], steel, False)
    tube([(2.233,.0625),(2.187,.06),(2.181,.05)], black, True)
    for side in (-1,1):
        def bumper(x,y,d):
            return x,y,rear_depth(x,y)+d
        center = (side*.585,.494)
        outline = rounded_box(*center,.092,.017,.012)
        inset(black, outline, center, [(1.05,.001), (1,.006)], bumper)
        inset(ruby, rounded_box(*center,.083,.01,.009), center, [(1,.006), (.93,.011)], bumper)


def glazing(black, glass):
    # Fitted quadratic sections avoid the wavering reflections in the baked glass.
    windscreen = [(.0,-.077),(.46,-.08),(.575,-.101),(.637,-.19),(.778,-.554),
                  (.77,-.613),(.645,-.698),(.368,-.782),(0,-.81)]
    hatch = [(0,.948),(.44,.95),(.565,.991),(.617,1.091),(.652,1.307),
             (.631,1.508),(.56,1.598),(.396,1.637),(0,1.673)]

    def front(x,z,d):
        t = z+.71
        return x, 1.036 + .556*t - .116*t*t - (.161-.068*t)*x*x - .034*x**4 + d, z

    def rear(x,z,d):
        t = z-1.3
        return x, 1.23 - .352*t - .078*t*t - .082*x*x - .069*x**4 + d, z

    def pane(curve, center, surface, normal):
        outline = rounded_contour(curve, 3)
        inset(black, outline, center, [(1.025,-.03),(1.016,.009),(.997,.014),(.942,.009)],
              surface, normal, cap=False)
        inset(glass, outline, center, [(.966,.012), (.78,.013), (.59,.013),
                                      (.40,.013), (.21,.013), (.08,.013)], surface, normal)

    for half, center, fn in ((windscreen,(0,-.43),front), (hatch,(0,1.3),rear)):
        pane(half + [(-x,z) for x,z in half[-2:0:-1]], center, fn, (0,1,0))

    for side in (-1,1):
        def window(z,y,d):
            t = y-1
            width = .856 - 1.288*t + 3.763*t*t - 4.709*t**3 + .039*(z-.25)**2
            return side*(width+d), y, z
        profile = [(-.451,.997),(-.21,1.0),(.28,1.01),(.69,1.024),(.93,1.047),
                   (.975,1.107),(.928,1.18),(.605,1.31),(.36,1.338),(.133,1.309),
                   (-.095,1.202),(-.357,1.051)]
        pane(profile,(.31,1.14),window,(side,0,0))
        # B-pillar between the drop glass and the fixed quarter window.
        for j in range(7):
            a,b = 1.023 + j*.041, 1.023 + (j+1)*.041
            panel(black, [[window(.608 - .145*(y-1)+w,y,.017)
                           for y,w in ((a,-.015),(a,.015),(b,.015),(b,-.015))]], (side,0,0))


def flared_lips(body, faces):
    """Roll the painted arch inwards over the ragged baked tire cut."""
    strips = []
    tree = BVHTree.FromPolygons(body.tolist(), faces.tolist(), all_triangles=True)
    for axle, (center, _, radius) in AXLES.items():
        front = axle == "F"
        # Radii enclose the steered tire, including its outboard shoulder.
        rz, ry = (.409,.389) if front else (.384,.38)
        angle = np.linspace(-1.90, 1.90 if front else 1.82, 41)
        along, up = np.sin(angle), np.cos(angle)
        for side in (-1,1):
            rings = []
            for extra, offset in ((-.002,-.092),(-.001,.008),(.005,.02),(.014,.019),(.032,.009),(.061,-.012)):
                height = radius + (ry+extra)*up
                length = center + (rz+extra)*along
                width = np.interp(length, [-1.76,-1.66,-1.55,-1.4,-1.15,-.94,-.77,
                                            .76,.85,1.,1.24,1.44,1.55,1.64,1.74],
                                  [.938,.971,.993,1.01,1.012,1.006,.991,
                                   .98,.99,1.,1.004,.992,.978,.944,.906])
                # Feather the ends into the sill and rear quarter.
                tuck = smoothstep(.015, .30, -up)
                width += offset - tuck * (.05 if front else .044)
                if extra > .03:
                    for i,(y,z) in enumerate(zip(height,length)):
                        hit = tree.ray_cast((side*1.3,y,z),(-side,0,0))[0]
                        if hit and abs(hit.x) > .84:
                            width[i] = abs(hit.x) + offset - .02*tuck[i]
                rings.append(np.stack((side*width,height,length),-1))
            strips.append(painted_strip(rings,(side,0,0)))
    return strips


def rockers(graphite):
    for side in (-1,1):
        sections = []
        for z, lift in ((-.821,.025),(-.772,.006),(-.58,.0),(-.35,.0),(-.1,.0),(.14,.0),
                        (.42,.0),(.63,.005),(.758,.026),(.837,.066)):
            sections.append([(side*x,y+lift,z) for x,y in
                             ((.862,.231),(.957,.211),(1.004,.198),(1.006,.178),
                              (.998,.17),(.866,.177))])
        panel(graphite,sections,(side,0,0),cap=False, smooth=False, sealed=True)


def batch_bodywork():
    """One draw per finish, including the front optics. Keep every moving part separate."""
    groups = {}
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or obj.parent or obj.name == "chassis" or obj.name.startswith("wheel_well_"):
            continue
        groups.setdefault(obj.data.materials[0], []).append(obj)
    for finish, objects in groups.items():
        with bpy.context.temp_override(active_object=objects[0], selected_editable_objects=objects):
            if len(objects) > 1:
                bpy.ops.object.join()
            objects[0].name = finish.name


def exterior():
    black = bpy.data.materials["supra_lamp_gasket"]
    graphite = bpy.data.materials["supra_lower_bumper_trim"]
    steel = bpy.data.materials["supra_optical_reflector"]
    amber = bpy.data.materials["supra_amber_indicator"]
    ruby = material("supra_tail_ruby", (.54,.007,.013), .18, .24)
    white = material("supra_plate", (.74,.77,.78), .07, .41)
    rear_lights(black, graphite, steel, ruby, amber, white)
    registration(black, steel, white)
    diffuser(black, graphite, steel, ruby)
    glazing(black, material("supra_glass", (.021,.043,.066), .24, .285))
    rockers(graphite)
    batch_bodywork()


def fair_wheel_openings(positions):
    # Adjust the baked fender lips around the swept tire envelope in glTF axes.
    # A retained slope across the opening leaves nested edge loops distinct.
    width = np.clip((np.abs(positions[:, 0]) - .685) / .055, 0, 1)
    width = width ** 2 * (3 - 2 * width)
    width *= 1 - .2 * np.clip((np.abs(positions[:, 0]) - .97) / .025, 0, 1)
    bottom = np.clip((positions[:, 1] - .12) / .11, 0, 1)
    bottom = bottom ** 2 * (3 - 2 * bottom)
    for axle, (forward, _, radius) in AXLES.items():
        side_radius = .414 if axle == "F" else .384
        crown_radius = radius + .018
        delta_z = positions[:, 2] - forward
        delta_y = positions[:, 1] - radius
        level = np.hypot(delta_z / side_radius, delta_y / crown_radius)
        active = (level > .63) & (level < 1)
        correction = np.zeros(len(level))
        correction[active] = .94 * (1 - level[active]) / level[active]
        correction *= width * bottom
        positions[:, 2] += delta_z * correction
        positions[:, 1] += delta_y * correction

    # Pull the right floor seam behind the inner front tire at full lock.
    lateral = np.clip(1 - np.abs(positions[:, 0] - .56) / .145, 0, 1)
    height = np.clip(1 - np.abs(positions[:, 1] - .208) / .070, 0, 1)
    length = np.clip(1 - np.abs(positions[:, 2] + 1.37) / .27, 0, 1)
    relief = lateral * height * length
    positions[:, 0] -= .11 * relief ** 2 * (3 - 2 * relief)


def remove_baked_wheels(chassis, image, transform):
    source = chassis.data
    positions = [transform @ vertex.co for vertex in source.vertices]
    pixels = list(image.pixels)
    width, height = image.size
    uv = source.uv_layers.active

    def orange_at(coord):
        x = min(width - 1, max(0, int(coord.x * width)))
        y = min(height - 1, max(0, int(coord.y * height)))
        off = (y * width + x) * 4
        r, g, b = pixels[off:off + 3]
        return r > .12 and r > g * 1.14 and r > b * 1.55

    def wheel_face(face):
        corners = [positions[index] for index in face.vertices]
        if abs(sum(co.x for co in corners)) < len(corners) * .52:
            return False
        for forward, _, radius in AXLES.values():
            if all((co.z - radius) ** 2 + (co.y + forward) ** 2 <= .430 ** 2
                   for co in corners):
                # Multiple samples protect painted arch triangles that have
                # dark tire texels close to their UV edge.
                samples = [uv.data[index].uv for index in face.loop_indices]
                center = sum(samples[1:], samples[0].copy()) / len(samples)
                return not orange_at(center) and sum(orange_at(p) for p in samples) < 2
        return False

    wheels = 0
    degenerate = 0
    retained = []
    for face in source.polygons:
        if wheel_face(face):
            wheels += 1
        elif face.area < 1e-10:
            degenerate += 1
        else:
            retained.append(face)
    assert 4000 < wheels < 5300, f"Unexpected Supra wheel cut: {wheels} polygons"

    used = sorted({index for face in retained for index in face.vertices})
    remap = {index: new_index for new_index, index in enumerate(used)}
    body = bpy.data.meshes.new("Supra chassis")
    body.from_pydata([positions[index] for index in used], [],
                     [tuple(remap[index] for index in face.vertices) for face in retained])
    body.materials.append(source.materials[0])
    body_uv = body.uv_layers.new(name=uv.name)
    for face, old_face in zip(body.polygons, retained):
        face.use_smooth = old_face.use_smooth
        for loop_index, old_index in zip(face.loop_indices, old_face.loop_indices):
            body_uv.data[loop_index].uv = uv.data[old_index].uv
    body.update()
    chassis.data = body
    print(f"Removed {wheels} baked wheel polygons and {degenerate} degenerate faces")
    return [face.index for face in retained]


def glb_chunks(path):
    raw = path.read_bytes()
    magic, version, byte_length, json_length, kind = struct.unpack_from("<5I", raw)
    if (magic, version, byte_length, kind) != (0x46546C67, 2, len(raw), 0x4E4F534A):
        raise ValueError(f"Invalid source glTF container: {path.name}")
    return json.loads(raw[20:20 + json_length]), memoryview(raw)[28 + json_length:]


def preserve_chassis_normals(retained):
    """Pack the original UV0, repaired nose and untouched body into the rig.

    Blender encodes normals in the surrounding face basis. Reading the
    original primitive directly keeps distant corners and UV seams exact.
    """
    source, binary = glb_chunks(SOURCE)
    original = source["meshes"][0]["primitives"][0]

    def source_values(index, dtype, columns):
        accessor = source["accessors"][index]
        view = source["bufferViews"][accessor["bufferView"]]
        assert "byteStride" not in view
        offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        return np.frombuffer(binary, dtype=dtype, count=accessor["count"] * columns, offset=offset).reshape(-1, columns)

    faces = source_values(original["indices"], "<u4", 1).reshape(-1, 3)
    used, indices = np.unique(faces[retained], return_inverse=True)
    attributes = original["attributes"]
    # Match the Blender yaw, scale and floor transform in glTF coordinates.
    positions = source_values(attributes["POSITION"], "<f4", 3)[:, [2, 1, 0]] * [-1, 1, 1]
    positions *= BODY_LENGTH / np.ptp(positions[:, 2])
    positions[:, 1] -= positions[:, 1].min()
    fair_wheel_openings(positions)
    fair_front_bumper(positions)
    normals = source_values(attributes["NORMAL"], "<f4", 3)[:, [2, 1, 0]] * [-1, 1, 1]
    fair_hood(positions, normals)
    uv = source_values(attributes["TEXCOORD_0"], "<f4", 2)

    rig, packed = glb_chunks(OUTPUT)
    chassis = next(node for node in rig["nodes"] if node["name"] == "chassis")
    target = rig["meshes"][chassis["mesh"]]["primitives"][0]
    uv = uv[used]
    body = positions[used]
    directions = normals[used]
    triangles = indices.reshape(-1, 3)
    rear = rear_skin(body, triangles)
    nose = front_bumper_skin(body, triangles)
    for points, shading, coords, extra in (nose, rear, *flared_lips(body, triangles)):
        triangles = np.concatenate((triangles, extra + len(body)))
        body = np.concatenate((body, points))
        directions = np.concatenate((directions, shading))
        uv = np.concatenate((uv, coords))
    assert len(body) < 65535
    new_attributes = {
        target["indices"]: (5123, triangles.astype("<u2").reshape(-1, 1)),
        target["attributes"]["POSITION"]: (5126, body.astype("<f4")),
        target["attributes"]["NORMAL"]: (5126, directions.astype("<f4")),
        target["attributes"]["TEXCOORD_0"]: (5126, uv.astype("<f4")),
    }
    replacements = {}
    for accessor_index, (component_type, values) in new_attributes.items():
        accessor = rig["accessors"][accessor_index]
        accessor.update(componentType=component_type, count=len(values), byteOffset=0,
                        min=values.min(axis=0).tolist(), max=values.max(axis=0).tolist())
        replacements[accessor["bufferView"]] = values.tobytes()

    payload = bytearray()
    for index, view in enumerate(rig["bufferViews"]):
        if index in replacements:
            data = replacements[index]
        else:
            offset = view.get("byteOffset", 0)
            data = packed[offset:offset + view["byteLength"]]
        view.update(byteOffset=len(payload), byteLength=len(data))
        payload.extend(data)
        payload.extend(b"\0" * (-len(payload) % 4))
    rig["buffers"][0]["byteLength"] = len(payload)
    header = json.dumps(rig, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    header += b" " * (-len(header) % 4)
    length = 28 + len(header) + len(payload)
    OUTPUT.write_bytes(struct.pack("<5I", 0x46546C67, 2, length, len(header), 0x4E4F534A)
                       + header + struct.pack("<2I", len(payload), 0x004E4942) + payload)


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE))
    chassis = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    world = Matrix.Rotation(-math.pi / 2, 4, "Z") @ chassis.matrix_world
    coordinates = [world @ v.co for v in chassis.data.vertices]
    scale = BODY_LENGTH / (max(v.y for v in coordinates) - min(v.y for v in coordinates))
    ground = min(v.z for v in coordinates)
    transform = Matrix.Translation((0, 0, -ground * scale)) @ Matrix.Scale(scale, 4) @ world
    chassis.matrix_world = Matrix.Identity(4)
    chassis.name = "chassis"
    atlas = chassis.data.materials[0]
    atlas.name = "supra_atlas"
    image = next(node.image for node in atlas.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image.name.startswith("Color_"))
    retained = remove_baked_wheels(chassis, image, transform)
    materials = (
        material("supra_tire", (.022, .025, .030), .04, .85),
        material("supra_brake_steel", (.114, .125, .142), .63, .49),
        material("supra_factory_graphite", (.035, .045, .059), .59, .31),
        material("supra_polished_lip", (.43, .47, .54), .76, .23),
        material("supra_mesh_titanium", (.37, .25, .14), .68, .28),
        material("supra_brake_casting", (.08, .11, .14), .55, .4),
    )
    for axle, (forward, track, radius) in AXLES.items():
        wheel(axle + "L", forward, -1, track, radius, materials)
        wheel(axle + "R", forward, 1, track, radius, materials)
    fit_front_lamps(chassis)
    fit_front_grilles()
    fit_lower_trim(chassis)
    exterior()
    # The original gloss and normal maps encode the old seams, exhaust and window reflections.
    # Preserve the exact colour atlas with a consistent paint finish.
    shader = next(node for node in atlas.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    for slot in ("Normal", "Metallic", "Roughness"):
        for link in list(shader.inputs[slot].links):
            atlas.node_tree.links.remove(link)
    shader.inputs["Metallic"].default_value = .24
    shader.inputs["Roughness"].default_value = .38
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    preserve_chassis_normals(retained)


if __name__ == "__main__":
    prepare()

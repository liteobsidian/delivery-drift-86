"""Rebuild the Supra wheel assemblies and A80 fascia with the factory chassis UV0.

Run from the repo with Blender 4.x:
    blender -b -t 3 --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-supra.py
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
    columns = 36 if half_width > .4 else 20
    rows = 14 if rounded else 1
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
    bumper_positions, bumper_normals, bumper_uv, bumper_faces = front_bumper_skin(
        positions[used], indices.reshape(-1, 3))
    new_attributes = {
        target["indices"]: (5123, np.concatenate((indices.reshape(-1), (bumper_faces + len(used)).reshape(-1)))
                            .astype("<u2").reshape(-1, 1)),
        target["attributes"]["POSITION"]: (5126, np.concatenate((positions[used], bumper_positions)).astype("<f4")),
        target["attributes"]["NORMAL"]: (5126, np.concatenate((normals[used], bumper_normals)).astype("<f4")),
        target["attributes"]["TEXCOORD_0"]: (5126, np.concatenate((uv[used], bumper_uv)).astype("<f4")),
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
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)
    preserve_chassis_normals(retained)


if __name__ == "__main__":
    prepare()

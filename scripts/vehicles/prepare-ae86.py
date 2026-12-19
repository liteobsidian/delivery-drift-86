"""Build the three-door AE86 and its interchangeable wheel assemblies.

blender -b -t 3 --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-ae86.py
python3 scripts/vehicles/bake-ae86-wraps.py
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ae86_body import AXLES, TIRE_RADIUS, build_body
from ae86_details import fit
from wheel_geometry import lathe, material, mesh

ASSETS = Path(__file__).resolve().parents[2] / "src/assets/vehicles2"
OUTPUT = ASSETS / "ae86-rig.glb"

# The established wheel profiles below are in the old rig's local dimensions.
# Fit all four sets, including the stationary caliper, before exporting. Keeping
# hub transforms rigid also keeps runtime accessory measurements in metres.
PROFILE_RADIUS = .338
HALF_WIDTH = .133


def node(name, parent=None, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    return obj


def ring(name, parent, side, profile, finish):
    # Spend the full 36 sections on tires. Small hubs and locknuts do not
    # need the same tessellation repeated across sixteen rim alternatives.
    radius = max(r for x,r in profile)
    segments = 16 if radius < .1 else 24 if radius < .2 else 32
    points = [(side*x, r*math.cos(i*math.tau/segments), r*math.sin(i*math.tau/segments))
              for x,r in profile for i in range(segments)]
    faces = []
    for j in range(len(profile)):
        a,b = j*segments, (j+1)*segments % len(points)
        for i in range(segments):
            n = (i+1) % segments
            faces.append((a+i,a+n,b+n,b+i))
    obj = mesh(name, parent, points, faces, finish, True)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.use_auto_smooth = True
    obj.data.auto_smooth_angle = .85


def blades(name, parent, side, count, finish, *, split=False):
    """Make solid spokes with tapered roots and rounded machining edges."""
    vertices, faces = [], []
    for i in range(count):
        branch = (-1 if i % 2 else 1) if split else 0
        direction = (i // 2 + branch * .16) * math.tau / (count // 2) if split else math.tau * i / count
        corners = [
            (.053, direction - (.16 if split else .48)),
            (.053, direction + (.16 if split else .48)),
            (.120, direction + (.095 if split else .24)),
            (.224, direction + branch * .08 + (.049 if split else .13)),
            (.224, direction + branch * .08 - (.049 if split else .14)),
            (.120, direction - (.095 if split else .24)),
        ]
        start = len(vertices)
        size = len(corners)
        for depth in (.080, .115):
            vertices.extend((side * (depth - (r - .053) * .065), r * math.cos(angle), r * math.sin(angle))
                            for r, angle in corners)
        ends = [tuple(range(size)), tuple(range(2 * size - 1, size - 1, -1))]
        walls = [(i, i + size, (i + 1) % size + size, (i + 1) % size) for i in range(size)]
        faces.extend(tuple(start + j for j in (face if side > 0 else face[::-1])) for face in ends + walls)
    part = mesh(name, parent, vertices, faces, finish)
    bevel = part.modifiers.new("Rounded spoke edges", "BEVEL")
    bevel.width, bevel.segments = .004, 1


def fan_slots(name, parent, side, finish):
    """Eight raised directional fins on the face of the solid white dish."""
    vertices, faces = [], []
    for i in range(8):
        angle = math.tau * i / 8
        profile = [(0.113, .104, angle - .09), (0.117, .201, angle + .21),
                   (0.119, .207, angle + .31), (0.123, .104, angle + .01)]
        start = len(vertices)
        for offset in (-.0015, .0015):
            vertices.extend((side * (depth + offset), r * math.cos(theta), r * math.sin(theta))
                            for depth, r, theta in profile)
        quads = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1),
                 (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        faces.extend(tuple(start + j for j in (face if side > 0 else face[::-1])) for face in quads)
    part = mesh(name, parent, vertices, faces, finish)
    bevel = part.modifiers.new("Rounded fan edges", "BEVEL")
    bevel.width, bevel.segments = .003, 1


def icebreaker_spokes(name, parent, side, finish):
    vertices, faces = [], []
    for i in range(7):
        angle = math.tau * i / 7
        outline = [(.052, -.29), (.052, .26), (.119, .40),
                   (.225, .57), (.225, .26), (.142, .14), (.093, -.16)]
        start, size = len(vertices), len(outline)
        for depth in (.078, .116):
            vertices.extend((side * (depth - (r - .052) * .045),
                             r * math.cos(angle + side * shift), r * math.sin(angle + side * shift))
                            for r, shift in outline)
        ends = [tuple(range(size)), tuple(range(2 * size - 1, size - 1, -1))]
        walls = [(i, i + size, (i + 1) % size + size, (i + 1) % size) for i in range(size)]
        faces.extend(tuple(start + j for j in face) for face in ends + walls)
    part = mesh(name, parent, vertices, faces, finish, True)
    bevel = part.modifiers.new("Machined spoke shoulders", "BEVEL")
    bevel.width, bevel.segments = .004, 1


def wheel(name, forward, track, side, finishes):
    tire, graphite, silver, bronze, cream, brake, caliper, ice, copper = finishes
    carrier = node("wheel_carrier_" + name, location=(side * track, -forward, TIRE_RADIUS))
    hub = node("hub_center_" + name, carrier)
    lathe("tire_" + name, hub, [
        (-HALF_WIDTH, .234), (-HALF_WIDTH - .002, .276), (-.123, .302),
        (-.100, .326), (-.078, PROFILE_RADIUS), (.078, PROFILE_RADIUS),
        (.100, .326), (.123, .302), (HALF_WIDTH + .002, .276),
        (HALF_WIDTH, .234), (.113, .221), (-.113, .221),
    ], tire)
    ring("brake_rotor_" + name, hub, side, [(.036, .067), (.036, .176), (.056, .176), (.056, .067)], brake)

    # Offset from the axis so the caliper steers with the carrier without spinning with the rotor.
    points = [(side * depth, y, z) for depth in (.029, .078)
              for y, z in ((.05, .132), (.05, .174), (.124, .174), (.124, .132))]
    quads = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1),
             (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    part = mesh("brake_caliper_" + name, carrier, points,
                quads if side > 0 else [face[::-1] for face in quads], caliper)
    bevel = part.modifiers.new("Cast caliper edges", "BEVEL")
    bevel.width, bevel.segments = .008, 2

    for variant, finish in (("factory", graphite), ("mesh", bronze), ("forged", cream), ("icebreaker", ice)):
        rim = node(f"rim_{variant}_{name}", hub)
        ring(f"{variant}_barrel_{name}", rim, side, [
            (-.110, .206), (-.107, .223), (.126, .235),
            (.131, .230), (.131, .217), (.111, .212),
        ], finish)
        hub_finish = silver if variant == "factory" else finish
        ring(f"{variant}_hub_{name}", rim, side,
             [(.076, .006), (.076, .062), (.117, .062), (.129, .050), (.131, .006)], hub_finish)
        if variant == "forged":
            ring("forged_dish_" + name, rim, side, [
                (.089, .059), (.089, .209), (.118, .225), (.120, .222), (.105, .202), (.106, .059),
            ], cream)
            fan_slots("forged_fins_" + name, rim, side, graphite)
        elif variant == "icebreaker":
            icebreaker_spokes("icebreaker_spokes_" + name, rim, side, ice)
            ring("icebreaker_pinstripe_" + name, rim, side,
                 [(.128, .221), (.128, .225), (.132, .225), (.132, .221)], copper)
            ring("icebreaker_locknut_" + name, rim, side,
                 [(.129, .013), (.129, .036), (.133, .036), (.133, .013)], graphite)
        else:
            blades(f"{variant}_blades_{name}", rim, side, 12 if variant == "mesh" else 5,
                   finish, split=variant == "mesh")

    for subpart in carrier.children_recursive:
        if subpart.type == "MESH":
            for vertex in subpart.data.vertices:
                vertex.co.x *= .105 / HALF_WIDTH
                vertex.co.y *= TIRE_RADIUS / PROFILE_RADIUS
                vertex.co.z *= TIRE_RADIUS / PROFILE_RADIUS


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = build_body()
    fit(body)
    body.emit()
    finishes = (
        material("tire_rubber", (.018, .020, .025), .02, .87),
        material("factory_graphite", (.090, .097, .109), .55, .39),
        material("machined_silver", (.44, .47, .51), .70, .29),
        material("mesh_bronze", (.49, .274, .096), .66, .32),
        material("forged_ivory", (.87, .84, .72), .12, .43),
        material("brake_steel", (.10, .113, .132), .66, .42),
        material("cast_iron", (.063, .067, .079), .29, .55),
        material("icebreaker_steel", (.16, .37, .44), .63, .30),
        material("icebreaker_copper", (.72, .29, .12), .56, .34),
    )
    for axle, (forward, track) in AXLES.items():
        for corner, side in (("L", -1), ("R", 1)):
            name = axle + corner
            wheel(name, forward, track, side, finishes)
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT), export_format="GLB", export_apply=True,
                              export_yup=True, export_animations=False)


if __name__ == "__main__":
    prepare()

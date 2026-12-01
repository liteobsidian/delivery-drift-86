"""Check the chassis and wheelhouse triangles of an articulated vehicle GLB.

Run from the checkout with Blender 4.x:
    blender -b -t 3 --factory-startup --python-exit-code 1 \
        --python scripts/vehicles/check-wheel-clearance.py -- \
        src/assets/vehicles2/supra-rig.glb

Pass more GLB paths to check a fleet. Add --roll to check four additional
wheel angles at every steering position. The optional check reports triangle
intersections in the model's rest frame with the same steering range as the
game. It expects four named hubs with swappable rims or the original
LADA 2107 Turbo factory wheel assemblies.
"""

import argparse
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix
from mathutils.bvhtree import BVHTree


CORNERS = ("FL", "FR", "RL", "RR")
FRONT_STEERING = tuple(index * .005 for index in range(-90, 91))
ROLL_PHASES = (math.tau / 192, math.tau / 96, .473, 1.587)


def mesh_data(objects):
    points, faces = [], []
    for obj in objects:
        if obj.type != "MESH":
            continue
        matrix = obj.matrix_world
        start = len(points)
        points.extend(matrix @ vertex.co for vertex in obj.data.vertices)
        faces.extend(tuple(start + i for i in face.vertices) for face in obj.data.polygons)
    return points, faces


def mesh_tree(objects):
    points, faces = mesh_data(objects)
    if not faces:
        raise ValueError(f"No mesh faces in {[obj.name for obj in objects]}")
    return BVHTree.FromPolygons(points, faces)


def wheel_variants(hub, corner, lada_factory):
    if lada_factory:
        parts = [obj for obj in hub.children
                 if obj.type == "MESH" and obj.name.split(".")[0] == "Rim and tire"]
        if len(parts) != 1:
            raise ValueError(f"{hub.name} has no LADA factory tire and rim")
        points, faces = mesh_data(parts)
        yield f"factory_{corner}", points, faces, []
        return

    variants = [obj for obj in hub.children
                if obj.name.startswith("rim_") and obj.name.endswith("_" + corner)]
    if not variants:
        raise ValueError(f"{hub.name} has no named rim variants")
    base_parts = [obj for obj in hub.children if obj not in variants]
    spinning = [part for obj in base_parts for part in (obj, *obj.children_recursive)]
    if not any(obj.type == "MESH" and obj.name == f"tire_{corner}" for obj in spinning):
        raise ValueError(f"{hub.name} has no tire mesh")

    # A carrier steers both the hub and fixed brake parts. The hub's own
    # children also rotate around the axle with the tire.
    carrier = hub.parent
    upright = []
    if carrier and carrier.name == f"wheel_carrier_{corner}":
        upright = [part for obj in carrier.children if obj != hub
                   for part in (obj, *obj.children_recursive)]
    fixed_points, fixed_faces = mesh_data(upright)
    for rim in variants:
        points, faces = mesh_data([*spinning, rim, *rim.children_recursive])
        faces.extend(tuple(len(points) + i for i in face) for face in fixed_faces)
        yield rim.name, points, faces, fixed_points


def check_corner(objects, corner, body, phases, lada_factory):
    hub = objects.get(f"hub_center_{corner}")
    if hub is None:
        raise ValueError(f"Missing hub_center_{corner}")
    liner = objects.get(f"wheelhouse_{corner}") or objects.get(f"wheel_well_{corner}")
    wall = mesh_tree([liner]) if liner else None
    center = hub.matrix_world.translation
    origin = Matrix.Translation(center)
    inverse = Matrix.Translation(-center)
    angles = FRONT_STEERING if corner.startswith("F") else (0,)
    steering = [(angle, origin @ Matrix.Rotation(angle, 4, "Z") @ inverse)
                for angle in angles]
    samples = overlaps = 0
    worst = (0, "")
    for name, points, faces, fixed_points in wheel_variants(hub, corner, lada_factory):
        for phase in phases:
            rolling = origin @ Matrix.Rotation(phase, 4, "X") @ inverse
            rolled = [rolling @ point for point in points] + fixed_points
            for angle, yaw in steering:
                posed = [yaw @ point for point in rolled]
                wheel = BVHTree.FromPolygons(posed, faces)
                shell_pairs = len(body.overlap(wheel))
                liner_pairs = len(wall.overlap(wheel)) if wall else 0
                samples += 1
                if shell_pairs or liner_pairs:
                    overlaps += 1
                if shell_pairs + liner_pairs > worst[0]:
                    worst = (shell_pairs + liner_pairs,
                             f"{name}, steer {angle:+.3f}, roll {phase:.3f}: "
                             f"{shell_pairs} chassis, {liner_pairs} liner triangle pairs")
    return samples, overlaps, worst[1]


def check_model(path, phases):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
    objects = bpy.data.objects
    chassis = objects.get("chassis") or objects.get("Lada 2107 Turbo")
    if chassis is None:
        raise ValueError(f"{path}: missing chassis mesh")
    lada_factory = chassis.name == "Lada 2107 Turbo"
    body = mesh_tree([chassis])
    total = failures = 0
    for corner in CORNERS:
        samples, overlaps, witness = check_corner(objects, corner, body, phases, lada_factory)
        total += samples
        failures += overlaps
        if overlaps:
            print(f"{path.name} {corner}: {overlaps}/{samples} poses overlap. Worst: {witness}.",
                  flush=True)
    print(f"{path.name}: {total} wheel poses checked, {failures} overlap.", flush=True)
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("models", nargs="+", type=Path, help="paths to rig GLBs")
    parser.add_argument("--roll", action="store_true", help="sample four additional wheel angles")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    phases = (0, *ROLL_PHASES) if args.roll else (0,)
    overlaps = sum(check_model(path, phases) for path in args.models)
    return overlaps != 0


if __name__ == "__main__" and main():
    raise SystemExit(1)

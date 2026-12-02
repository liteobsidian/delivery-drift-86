"""Prepare pryanex's CC BY 4.0 GR Supra mesh for the garage and race.

blender -b -t 3 --factory-startup --python-exit-code 1 \
    --python scripts/vehicles/prepare-supra-a90.py -- /path/to/supra-a90.glb

The source is Toyota Supra MK5 A90 (30528ef37af844919074498f979b9515).
Its object IDs below identify audited parts in the source GLB, before glTF import.
"""

import argparse
import math
from pathlib import Path
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import material, wheel

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SOURCE = Path.home() / ".local/share/delivery-drift-86/source-models/supra-a90.glb"
OUTPUT = ROOT / "src/assets/vehicles2/supra-a90-rig.glb"
SOURCE_URL = "https://sketchfab.com/3d-models/toyota-supra-mk5-a90-30528ef37af844919074498f979b9515"
ATTRIBUTION = (
    "Toyota Supra MK5 A90 by pryanex (lbrtwlk), CC BY 4.0, adapted by Delivery Drift 86. "
    f"Source: {SOURCE_URL} | License: https://creativecommons.org/licenses/by/4.0/"
)
PAINT = "supra_a90_bodypaint"
WHEELBASE = 2.470
FRONT_RADIUS = .307
REAR_RADIUS = .310
CORNER_PARTS = {"FL": 45, "FR": 46, "RL": 43, "RR": 44}
OMIT = {0, 2, 3, 6, 7, 8, 9, 10, 11, 24, 25, 26, 28, 30, 37, 38, 39, 40, 41, 42,
        43, 44, 45, 46, 49, 50, 52}
MIXED_WHEEL_PARTS = {29, 31, 34, 48}
PANEL_SEAMS = {56, 58, 59, 60, 61}


def coordinates(obj, transform=None):
    world = obj.matrix_world if transform is None else transform @ obj.matrix_world
    return np.array([world @ vertex.co for vertex in obj.data.vertices])


def vehicle_frame(parts):
    tires = {corner: coordinates(parts[index]) for corner, index in CORNER_PARTS.items()}
    center = {corner: (points.min(axis=0) + points.max(axis=0)) / 2 for corner, points in tires.items()}
    front = (center["FL"] + center["FR"]) / 2
    rear = (center["RL"] + center["RR"]) / 2
    forward = (front - rear)[:2]
    angle = math.pi / 2 - math.atan2(forward[1], forward[0])
    scale = WHEELBASE / np.linalg.norm(forward)
    origin = (front + rear) / 2
    origin[2] = min(points[:, 2].min() for points in tires.values())
    transform = Matrix.Scale(scale, 4) @ Matrix.Rotation(angle, 4, "Z") @ Matrix.Translation(-origin)
    hubs = {}
    for corner, index in CORNER_PARTS.items():
        points = coordinates(parts[index], transform)
        hubs[corner] = (points.min(axis=0) + points.max(axis=0)) / 2
    return transform, hubs


def clear_arch_lips(mesh, hubs):
    """Gently flare the wheel openings against the swept assembly."""
    vertices = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
    mesh.vertices.foreach_get("co", vertices)
    points = vertices.reshape(-1, 3)
    for corner, (x, y, _) in hubs.items():
        front = corner.startswith("F")
        z = FRONT_RADIUS if front else REAR_RADIUS
        dy = points[:, 1] - y
        dz = points[:, 2] - z
        lateral = np.clip((np.abs(points[:, 0]) - .57) / .16, 0, 1)
        lateral *= (np.sign(points[:, 0]) == np.sign(x))
        envelope = np.hypot(dy / (.355 if front else .336), dz / (z + .019))
        affected = (envelope > .65) & (envelope < 1)
        correction = np.zeros(len(points), dtype=np.float32)
        correction[affected] = (1 / envelope[affected] - 1) * lateral[affected]
        points[:, 1] += dy * correction
        points[:, 2] += dz * correction
    mesh.vertices.foreach_set("co", vertices)
    mesh.update()


def detach_stock_parts(mesh, hubs):
    """Remove stock rim and suspension faces from mixed trim meshes."""
    topology = bmesh.new()
    topology.from_mesh(mesh)
    wheels = []
    for face in topology.faces:
        center = face.calc_center_median()
        if any(abs(center.x - x) < .20 and math.hypot(center.y - y, center.z - z) < .285
               for x, y, z in hubs.values()):
            wheels.append(face)
    bmesh.ops.delete(topology, geom=wheels, context="FACES")
    loose = [vertex for vertex in topology.verts if not vertex.link_faces]
    bmesh.ops.delete(topology, geom=loose, context="VERTS")
    topology.to_mesh(mesh)
    topology.free()


def reduce_part(obj, index):
    count = len(obj.data.polygons)
    if count < 450 or index in PANEL_SEAMS:
        return
    paint = obj.data.materials[0].name == PAINT
    ratio = .72 if paint else .36
    if index == 21:
        ratio = .19
    original = obj.data
    obj.data = original.copy()
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new("Runtime mesh reduction", "DECIMATE")
    modifier.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    # Collapse can leave zero-area or duplicate triangles at split-normal seams.
    obj.data.validate(clean_customdata=False)
    if not obj.data.polygons:
        obj.data = original
    else:
        obj.data.name = original.name


def exterior_finish():
    palette = {
        PAINT: ((.445, .024, .034, 1), .31, .26),
        "BlackGloss": ((.019, .025, .030, 1), .28, .34),
        "BlackMatt": ((.017, .024, .029, 1), .06, .62),
        "Chrome": ((.40, .46, .52, 1), .52, .26),
        "GrayChrome": ((.18, .22, .25, 1), .51, .38),
        "Window": ((.031, .060, .082, 1), .30, .21),
        "HeadlightGlass": ((.13, .17, .21, .29), .10, .31),
        "BrakeLight": ((.65, .021, .034, 1), .13, .32),
    }
    bpy.data.materials["Supra_body_paint"].name = PAINT
    for name, (color, metallic, roughness) in palette.items():
        finish = bpy.data.materials[name]
        finish.diffuse_color = color
        surface = finish.node_tree.nodes.get("Principled BSDF")
        surface.inputs["Base Color"].default_value = (*color[:3], 1)
        surface.inputs["Alpha"].default_value = color[3]
        surface.inputs["Metallic"].default_value = metallic
        surface.inputs["Roughness"].default_value = roughness
        if name == "Window":
            finish.blend_method = "OPAQUE"


def shade_intakes(obj, index, finish):
    """Keep the radiator and recessed backing behind the bumper mesh dark."""
    if index == 47:
        obj.data.materials[0] = finish
    elif index in {31, 34}:
        obj.data.materials.append(finish)
        material_index = len(obj.data.materials) - 1
        for face in obj.data.polygons:
            if face.center.y > 1.65 and face.center.z < .39:
                face.material_index = material_index


def shade_tail_lenses(obj, finish):
    """Split the rear lamp shells from the combined window mesh."""
    obj.data.materials.append(finish)
    material_index = len(obj.data.materials) - 1
    for face in obj.data.polygons:
        if face.center.y < -1.75 and face.center.z < .80:
            face.material_index = material_index


def paint_atlas(parts):
    """Pack painted panels into one UV atlas independent of trim and glass."""
    bpy.ops.object.select_all(action="DESELECT")
    paint = [obj for obj in parts if obj.data.materials[0].name == PAINT]
    for obj in paint:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = paint[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(67), island_margin=.013)
    bpy.ops.object.mode_set(mode="OBJECT")


def assemble_chassis(parts):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    chassis = bpy.context.view_layer.objects.active
    chassis.name = "chassis"
    chassis.data.name = "GR Supra body, paint, glazing and trim"


def prepare(source, output):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source.resolve()))
    parts = {int(obj.data.name.split("_")[1]): obj for obj in bpy.context.scene.objects if obj.type == "MESH"}
    assert tuple(sorted(parts)) == tuple(range(65)), "Unrecognized Supra source part inventory"
    transform, hubs = vehicle_frame(parts)
    exterior_finish()
    intake = material("A90 dark intake core", (.023, .026, .030), .15, .66)
    rear_lens = material("A90 red tail lens", (.39, .012, .023), .12, .28)
    kept = []
    for index, obj in parts.items():
        if index in OMIT:
            continue
        placement = transform @ obj.matrix_world
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        obj.data.transform(placement)
        if index in MIXED_WHEEL_PARTS:
            detach_stock_parts(obj.data, hubs)
        if not obj.data.polygons:
            continue
        clear_arch_lips(obj.data, hubs)
        reduce_part(obj, index)
        shade_intakes(obj, index, intake)
        if index == 63:
            shade_tail_lenses(obj, rear_lens)
        kept.append(obj)

    keep_names = {obj.name for obj in kept}
    for obj in list(bpy.context.scene.objects):
        if obj.name not in keep_names:
            bpy.data.objects.remove(obj, do_unlink=True)

    paint_atlas(kept)
    assemble_chassis(kept)

    tire = material("A90 tire rubber", (.016, .019, .024), .05, .86)
    alloy = material("A90 factory machined alloy", (.223, .246, .275), .62, .31)
    bronze = material("A90 alternate bronze alloy", (.47, .24, .085), .62, .36)
    brake = material("A90 brushed steel rotor", (.115, .121, .132), .54, .38)
    for corner, (x, y, _) in hubs.items():
        front = corner.startswith("F")
        wheel(corner, -float(y), 1 if x > 0 else -1, tire, alloy, bronze, brake,
              track=abs(float(x)), radius=FRONT_RADIUS if front else REAR_RADIUS,
              half_width=.105 if front else .118)

    assert bpy.ops.export_scene.gltf(filepath=str(output), export_format="GLB",
                                    export_apply=True, export_animations=False,
                                    export_copyright=ATTRIBUTION) == {"FINISHED"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)
    prepare(args.source, args.out)


if __name__ == "__main__":
    main()

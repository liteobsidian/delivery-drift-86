"""Adapt the 20261015 OpenX Nissan GLBs to the garage and race wheel rig.

blender -b --factory-startup --python-exit-code 1 \
    --python scripts/vehicles/prepare-openx-nissans.py -- /path/to/extracted/vehicles
"""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
PACK = "https://github.com/vevalabs/openx-assets/releases/tag/20261015"
VEHICLES = {
    "nissan_350z_2003": ("350z", "0b6b898a28364c389b0ac82e9b476f1a"),
    "nissan_skyline_gtr_1989": ("r32", "e2a16f567a7e4d0ab99c0bd6460ba396"),
}


def empty(name, position, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = position
    return obj


def bake(obj, world, parent=None, origin=Vector((0, 0, 0))):
    obj.data = obj.data.copy()
    obj.data.transform(Matrix.Translation(-origin) @ world)
    obj.parent = parent
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = Matrix.Identity(4)


def split_wheel(wheel):
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    return {part.data.materials[0].name: part for part in bpy.context.selected_objects}


def clear_350z_arches(obj):
    if obj.name == "Interior_Static":
        # The source cabin shell extended across both wheel arch volumes.
        for vertex in obj.data.vertices:
            vertex.co.x *= .58
    elif obj.name in {"Body", "Door_Front_0"}:
        # Give the front arch lip room for the shoulders at full steering lock.
        for vertex in obj.data.vertices:
            x, y, z = vertex.co
            if abs(x) > .84 and abs(y - 1.35) < .44 and z < .87:
                feather = min(1, (.44 - abs(y - 1.35)) / .12, (.87 - z) / .12)
                vertex.co.x += math.copysign(.028 * feather, x)


def prepare(source, name, model_id):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    original_groups = [obj for obj in bpy.context.scene.objects if obj.type == "EMPTY"]
    # OpenX is X-forward in Blender. Blender +Y exports as game -Z.
    rotate = Matrix.Rotation(math.pi / 2, 4, "Z")
    corners = [rotate @ obj.matrix_world @ Vector(vertex) for obj in meshes for vertex in obj.bound_box]
    center = Vector((
        (min(v.x for v in corners) + max(v.x for v in corners)) / 2,
        (min(v.y for v in corners) + max(v.y for v in corners)) / 2,
        min(v.z for v in corners),
    ))
    frame = Matrix.Translation(-center) @ rotate
    worlds = {obj: frame @ obj.matrix_world for obj in meshes}
    paint = bpy.data.materials["Body"]
    paint.name = f"{name}_bodypaint"
    # The source exterior has no detailed cabin. Keep the opaque glass
    # reflective in the showroom so the background never shows through it.
    glass = bpy.data.materials["Body_Glass"]
    glass.name = "window_glass"
    surface = glass.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (.025, .04, .058, 1)
    surface.inputs["Alpha"].default_value = 1
    glass.blend_method = "OPAQUE"

    if name == "r32":
        # Lift the bronze spokes against the dark tire under garage lighting.
        rim = bpy.data.materials["Rim"].node_tree.nodes.get("Principled BSDF")
        rim.inputs["Base Color"].default_value = (.20, .158, .118, 1)
        rim.inputs["Metallic"].default_value = .58
        rim.inputs["Roughness"].default_value = .37

    root = empty("vehicle", (0, 0, 0))
    root["credits"] = (
        f"Model by Blue3D, CC BY 4.0: https://sketchfab.com/3d-models/{model_id}; "
        f"OpenX Assets by vevalabs, MPL-2.0 AND CC-BY-4.0: {PACK}; "
        "adapted by Delivery Drift 86 (wheel rig, orientation, materials)."
    )
    wheel_parts = set()
    for axle, end in [(0, "F"), (1, "R")]:
        wheels = [bpy.data.objects[f"Wheel_{axle}_{side}"] for side in range(2)]
        for side, wheel in zip("LR", sorted(wheels, key=lambda obj: worlds[obj].translation.x)):
            corner = end + side
            suffix = wheel.name.removeprefix("Wheel_")
            assembly = bpy.data.objects[f"Grp_Wheel_Steering_{suffix}"]
            caliper, = [obj for obj in assembly.children if obj.type == "MESH"]
            wheel_parts.update((wheel, caliper))
            world = worlds[wheel]
            origin = world.translation
            carrier = empty(f"wheel_carrier_{corner}", origin, root)
            hub = empty(f"hub_center_{corner}", (0, 0, 0), carrier)
            bake(caliper, worlds[caliper], carrier, origin)
            caliper.name = f"brake_caliper_{corner}"
            parts = split_wheel(wheel)
            for material, prefix in [("Rim", "rim_factory"), ("Tire", "tire"), ("Brake_Disc", "brake_disc")]:
                part = parts.pop(material)
                bake(part, world, hub, origin)
                part.name = f"{prefix}_{corner}"
            if parts:
                raise ValueError(f"{corner}: unassigned wheel materials {list(parts)}")

    static = [obj for obj in meshes if obj not in wheel_parts]
    bpy.ops.object.select_all(action="DESELECT")
    for obj in static:
        bake(obj, worlds[obj], root)
        if name == "350z":
            clear_350z_arches(obj)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = static[0]
    bpy.ops.object.join()
    chassis = bpy.context.object
    chassis.name = "chassis"
    bpy.data.batch_remove(original_groups)
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "src/assets/vehicles2" / f"{name}-rig.glb"),
        export_format="GLB",
        export_extras=True,
        export_animations=False,
    )


if __name__ == "__main__":
    source_dir = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    for key, (name, model_id) in VEHICLES.items():
        prepare(source_dir / key / f"{key}.glb", name, model_id)

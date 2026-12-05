"""Combine each CC0 Quaternius city car into a vertex-coloured mesh.

blender -b --factory-startup --python-exit-code 1 \
    --python scripts/vehicles/prepare-quaternius-traffic.py -- /path/to/engine-glbs
"""

import json
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[2]
TRAFFIC = {"NormalCar1": "sedan", "NormalCar2": "compact", "SUV": "suv", "Taxi": "taxi"}


def prepare(source, name):
    glb = source.read_bytes()
    json_length, = struct.unpack_from("<I", glb, 12)
    model = json.loads(glb[20:20 + json_length])
    # Blender links imported vertex colours to the Base Color socket on the
    # compact and SUV. The linked socket's default is white, so read the
    # original material factor directly from the GLB instead.
    source_colors = {
        material["name"]: material["pbrMetallicRoughness"].get("baseColorFactor", [1, 1, 1, 1])
        for material in model["materials"]
    }
    def material_color(material):
        if material.name in source_colors:
            return source_colors[material.name]
        # Blender duplicates a glTF material when only some of its
        # primitives have COLOR_0.
        base = material.name.rsplit(".", 1)[0]
        color, = {tuple(value) for key, value in source_colors.items()
                  if key == base or key.rsplit(".", 1)[0] == base}
        return color

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))

    # NPC wheels don't animate. One mesh and material let each car render
    # without issuing separate draw calls for the trim, lights or wheels.
    material = bpy.data.materials.new("Traffic")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    surface = nodes.get("Principled BSDF")
    surface.inputs["Metallic"].default_value = .10
    surface.inputs["Roughness"].default_value = .50
    paint = nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "FactoryColor"
    material.node_tree.links.new(paint.outputs["Color"], surface.inputs["Base Color"])

    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    groups = [obj for obj in bpy.context.scene.objects if obj.type == "EMPTY"]
    transforms = {obj: obj.matrix_world.copy() for obj in meshes}
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        mesh = obj.data = obj.data.copy()
        mesh.transform(transforms[obj])
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        # These sources use white vertex colours. Replace the imported layer
        # so the exporter cannot select it instead of the baked palette.
        for attribute in list(mesh.color_attributes):
            mesh.color_attributes.remove(attribute)
        colors = mesh.color_attributes.new(name=paint.layer_name, type="BYTE_COLOR", domain="CORNER")
        for polygon in mesh.polygons:
            source_material = mesh.materials[polygon.material_index]
            color = material_color(source_material)
            for index in polygon.loop_indices:
                colors.data[index].color = color
        mesh.materials.clear()
        mesh.materials.append(material)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    car = bpy.context.object
    car.name = f"Quaternius_{name}"
    car.data.color_attributes.active_color = car.data.color_attributes[paint.layer_name]
    car["credits"] = "Quaternius Cars Pack, CC0 1.0: https://quaternius.com/packs/cars.html"
    bpy.data.batch_remove(groups)
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "src/assets/vehicles2" / f"traffic-quaternius-{name}.glb"),
        export_format="GLB",
        export_extras=True,
        export_animations=False,
    )


if __name__ == "__main__":
    source_dir = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    for source, name in TRAFFIC.items():
        prepare(source_dir / f"{source}.glb", name)

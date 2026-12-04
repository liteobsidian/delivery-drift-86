"""Combine each CC0 Quaternius city car into a vertex-coloured mesh.

blender -b --factory-startup --python-exit-code 1 \
    --python scripts/vehicles/prepare-quaternius-traffic.py -- /path/to/engine-glbs
"""

import sys
from pathlib import Path

import bpy
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[2]
TRAFFIC = {"NormalCar1": "sedan", "NormalCar2": "compact", "SUV": "suv", "Taxi": "taxi"}


def prepare(source, name):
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
        colors = mesh.color_attributes.new(name=paint.layer_name, type="BYTE_COLOR", domain="CORNER")
        for polygon in mesh.polygons:
            source_material = mesh.materials[polygon.material_index]
            color = source_material.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value
            for index in polygon.loop_indices:
                colors.data[index].color = color
        mesh.materials.clear()
        mesh.materials.append(material)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    car = bpy.context.object
    car.name = f"Quaternius_{name}"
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

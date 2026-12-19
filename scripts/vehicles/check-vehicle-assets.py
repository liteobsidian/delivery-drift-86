"""Check the model and texture contracts used by vehicle customization."""
from collections import Counter
import json
import struct
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parents[2] / "src/assets"
CORNERS = ("FL", "FR", "RL", "RR")


def gltf(name):
    data = (ASSETS / "vehicles2" / name).read_bytes()
    magic, version, length, chunk, kind = struct.unpack_from("<5I", data)
    assert (magic, version, length, kind) == (0x46546C67, 2, len(data), 0x4E4F534A), name
    return json.loads(data[20:20 + chunk])


def check_body(model, material):
    material_index = next(i for i, item in enumerate(model["materials"]) if item["name"] == material)
    primitives = [primitive for mesh in model["meshes"] for primitive in mesh["primitives"]
                  if primitive.get("material") == material_index]
    assert primitives and all("TEXCOORD_0" in primitive["attributes"] for primitive in primitives), material


def check_ae86_shell(rig):
    """Weld UV/normal splits by position before testing the actual GLB triangles."""
    data = (ASSETS / "vehicles2/ae86-rig.glb").read_bytes()
    start = 28 + struct.unpack_from("<I", data, 12)[0]

    def read(index):
        acc = rig["accessors"][index]
        view = rig["bufferViews"][acc["bufferView"]]
        fmt = struct.Struct({5123: "<H", 5125: "<I", 5126: "<3f"}[acc["componentType"]])
        base = start + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        stride = view.get("byteStride", fmt.size)
        return [fmt.unpack_from(data, base+i*stride) for i in range(acc["count"])]

    nodes = {node["name"]: node for node in rig["nodes"]}
    for name in ("chassis", "front_bumper", "rear_bumper"):
        primitive, = rig["meshes"][nodes[name]["mesh"]]["primitives"]
        positions = read(primitive["attributes"]["POSITION"])
        points = [positions[i] for i, in read(primitive["indices"])]
        edges = Counter()
        for i in range(0, len(points), 3):
            a, b, c = points[i:i+3]
            edges.update(((a,b), (b,c), (c,a)))
        assert edges and all(a != b and count == edges[b,a] == 1 for (a,b),count in edges.items()), name


def check_wheels(model, replaceable_rims=()):
    nodes = {node["name"]: node for node in model["nodes"]}
    hubs = {corner: nodes[f"hub_center_{corner}"] for corner in CORNERS}
    for corner, hub in hubs.items():
        carrier = nodes.get(f"wheel_carrier_{corner}", hub)
        other_corner = ("R" if corner[0] == "F" else "F") + corner[1]
        other_carrier = nodes.get(f"wheel_carrier_{other_corner}", hubs[other_corner])
        x, y, z = carrier["translation"]
        assert (x < 0) == (corner[1] == "L") and y > 0, corner
        assert (z < other_carrier["translation"][2]) == (corner[0] == "F"), corner
        children = {model["nodes"][index]["name"] for index in hub["children"]}
        assert children and all(f"rim_{rim}_{corner}" in children for rim in replaceable_rims), corner


def check_textures(prefix, wraps, mask=None):
    if mask:
        with Image.open(ASSETS / "vehicle-liveries" / f"{prefix}-paint-mask.webp") as image:
            assert image.size == mask and image.convert("L").getextrema() == (0, 255), prefix
    for wrap, size, translucent in wraps:
        with Image.open(ASSETS / "vehicle-liveries" / f"{prefix}-{wrap}.webp") as image:
            assert image.size == size and image.format == "WEBP", wrap
            assert ("A" in image.getbands()) == translucent, wrap
            if translucent:
                assert image.getchannel("A").getextrema() == (0, 255), wrap


skyline = gltf("r34-rig.glb")
check_body(skyline, "r34_atlas")
check_wheels(skyline, ("factory", "mesh"))
skyline_size = (2048, 2048)
check_textures("skyline", [(item, skyline_size, True) for item in ("rainline-86", "ghost-grid")], skyline_size)

NEW_RIGS = (
    ("supra", "apex-signal", 2048),
    ("silvia", "night-relay", 2048),
    ("rx7", "solar-sprint", 2048),
    ("nsx", "vector-six", 2048),
    ("evo", "stage-19", 2048),
)
for name, design, resolution in NEW_RIGS:
    rig = gltf(f"{name}-rig.glb")
    check_body(rig, f"{name}_atlas")
    check_wheels(rig, ("factory", "mesh"))
    size = (resolution, resolution)
    check_textures(name, [(design, size, True)], size)

lada = gltf("vaz2107-rig.glb")
check_body(lada, "bodypaint")
check_wheels(lada)
check_textures("lada", [("neva-rally", (1536, 1280), False)])

ae86 = gltf("ae86.glb")
check_body(ae86, "material_fd41c581-4839-4537-9de4-ec14a7e6dde8")
ae86_rig = gltf("ae86-rig.glb")
check_body(ae86_rig, "material_fd41c581-4839-4537-9de4-ec14a7e6dde8")
check_ae86_shell(ae86_rig)
check_wheels(ae86_rig, ("factory", "mesh", "forged", "icebreaker"))
ae86_size = (1024, 1024)
check_textures("ae86", [(item, ae86_size, True) for item in ("amber-port", "pier-neon", "midnight-pearl")], ae86_size)
STREET_PACK = {
    "ae86": ("six-seven",),
    "supra": ("six-seven",),
    "silvia": ("cheremsha",),
    "rx7": ("lightning", "nefor"),
    "r34": ("ice-party", "street-graffiti"),
    "nsx": ("wolf",),
    "evo": ("gift-run",),
}
for model, wraps in STREET_PACK.items():
    resolution = ae86_size if model == "ae86" else skyline_size
    check_textures(model, [(wrap, resolution, True) for wrap in wraps])
subaru = gltf("subaru-rig.glb")
check_body(subaru, "subaru_bodypaint")
check_wheels(subaru, ("factory", "mesh"))
subaru_va = gltf("subaru-va-rig.glb")
check_body(subaru_va, "subaru_bodypaint")
check_wheels(subaru_va, ("factory", "mesh"))
supra_a90 = gltf("supra-a90-rig.glb")
check_body(supra_a90, "supra_a90_bodypaint")
check_wheels(supra_a90, ("factory", "mesh"))
for name in ("350z", "r32"):
    rig = gltf(f"{name}-rig.glb")
    assert any(material["name"] == f"{name}_bodypaint" for material in rig["materials"])
    check_wheels(rig, ("factory",))
def check_traffic_palette(name):
    file = f"traffic-quaternius-{name}.glb"
    model = gltf(file)
    primitive, = [primitive for mesh in model["meshes"] for primitive in mesh["primitives"]]
    colors = model["accessors"][primitive["attributes"]["COLOR_0"]]
    view = model["bufferViews"][colors["bufferView"]]
    data = (ASSETS / "vehicles2" / file).read_bytes()
    json_length, = struct.unpack_from("<I", data, 12)
    start = 28 + json_length + view.get("byteOffset", 0) + colors.get("byteOffset", 0)
    channel = {5121: "B", 5123: "H", 5126: "f"}[colors["componentType"]]
    read = struct.Struct("<" + channel * (4 if colors["type"] == "VEC4" else 3))
    stride = view.get("byteStride", read.size)
    palette = {read.unpack_from(data, start + i * stride)[:3] for i in range(colors["count"])}
    assert len(palette) >= 5, (name, palette)
    assert any(r > g * 2 and r > b * 2 for r, g, b in palette), (name, "missing red tail lamps")
    assert any(max(rgb) == 0 for rgb in palette), (name, "missing dark trim")


for name in ("sedan", "compact", "suv", "taxi"):
    check_traffic_palette(name)
print("Vehicle asset contracts OK: R34, LADA 2107, AE86, Supra A80 and A90, Silvia, RX-7, NSX, Evo, Subaru, 350Z, R32")

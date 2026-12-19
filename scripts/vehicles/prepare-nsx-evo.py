"""Prepare the NSX and Evo bodywork, wheel openings and articulated wheels."""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from wheel_geometry import material, mesh, wheel
from nsx_evo_details import finish_body

MODELS = HERE.parents[1] / "src/assets/vehicles2"
# Measured on orthographic renders of the original in its game frame.
PROFILES = {
    "nsx": (4.4, (-1.267, 1.204), .733, .346, .159, (.09, .11, .13)),
    "evo": (4.5, (-1.288, 1.287), .719, .345, .129, (.46, .32, .104)),
}



def smoothstep(start, end, value):
    fraction = min(1, max(0, (value - start) / (end - start)))
    return fraction ** 2 * (3 - 2 * fraction)


def fair_openings(data, axles, radius, model):
    for vertex in data.vertices:
        x, y, z = vertex.co
        width = abs(x)
        for end, axle in zip(("F", "R"), axles):
            length = y + axle
            height = z - radius

            # The wheel well recedes behind the steered tire, with the sill
            # and outer painted fender left outside of the inner adjustment.
            limit = .387 if end == "F" else .527
            inner_edge = .699 if model == "evo" else (.682 if end == "F" else .651)
            inner = 1 - smoothstep(.605, inner_edge, width)
            inner *= 1 - smoothstep(.433, .660, abs(length))
            inner *= 1 - smoothstep(.682, .854, z)
            inner *= smoothstep(.019, .145, z)
            if width > limit and inner:
                vertex.co.x *= 1 - .93 * (width - limit) / width * inner

            if model != "nsx":
                continue

            # The NSX paint lip is narrower than its replacement front tire
            # envelope. Retain the gap between its concentric edge loops.
            side = .409 if end == "F" else .368
            crown = radius + .014
            opening = math.hypot(length / side, height / crown)
            if .68 < opening < 1.28:
                lip_start = .575 if end == "F" else .525
                strength = smoothstep(lip_start, .650, width) * smoothstep(.090, .210, z)
                blend = smoothstep(.68, .80, opening) * (1 - smoothstep(.95, 1.28, opening))
                displacement = .118 if end == "F" else .095
                move = displacement * blend / opening * strength
                vertex.co.y += length * move
                vertex.co.z += height * move


def wheelhouse(corner, axle, side, radius, outside, liner_material):
    # Three tapered bands create the rounded wheel arch and an inboard
    # backing that blocks sight through the hollow scan and between spokes.
    front = corner.startswith("F")
    inside = .397 if front else .515
    opening = radius + (.086 if front else .068)
    profile = ((inside, opening, 108), ((outside + inside) / 2, opening, 105),
               (outside, opening - .009, 98))
    steps = 32
    stride = steps + 1
    vertices = []
    for width, radial, sweep in profile:
        for index in range(stride):
            fraction = 2 * index / steps - 1
            angle = math.radians(sweep * fraction)
            taper = max(0, (abs(fraction) - .74) / .26)
            vertices.append((side * (width - .082 * taper ** 2),
                             -axle + radial * math.sin(angle),
                             radius + radial * math.cos(angle)))
    faces = [(base + i, base + i + 1, base + stride + i + 1, base + stride + i)
             for base in (0, stride) for i in range(steps)]
    vertices.extend(((vertices[steps][0], -axle + .29, .184),
                     (vertices[0][0], -axle - .29, .184)))
    faces.append(tuple(range(stride)) + (len(vertices) - 2, len(vertices) - 1))
    faces = [face[::-1] if side < 0 else face for face in faces]
    mesh("wheel_well_" + corner, None, vertices, faces, liner_material, smooth=True)



# Blender coordinates: the rear hinge sits beside the hood, with the
# rectangular leading panel angled up to carry the two reflector chambers.
NSX_POPUP_SHELL = (
    (.370, 1.596, .749), (.711, 1.588, .741), (.721, 1.873, .782),
    (.694, 1.968, .778), (.380, 1.988, .811), (.365, 1.909, .806),
    (.375, 1.599, .724), (.713, 1.588, .725), (.714, 1.882, .669),
    (.690, 1.990, .611), (.386, 2.003, .644), (.372, 1.914, .686),
)


def add_painted_nsx_lids(body, uv, normals):
    """Put the pop-up lid tops in the same UV/material stream as the chassis."""
    for side in (-1, 1):
        cap = []
        for x, y, z in NSX_POPUP_SHELL[:6]:
            cap.append(body.verts.new((side * (.54 + .975 * (x - .54)),
                                       1.79 + .98 * (y - 1.79), z + .005)))
        for triangle in ((0, 1, 2), (0, 2, 5), (5, 2, 3), (5, 3, 4)):
            face = body.faces.new([cap[index] for index in (triangle if side > 0 else triangle[::-1])])
            face.normal_update()
            for loop in face.loops:
                x, y, _ = loop.vert.co
                # A paint-only patch between existing decal graphics gives
                # the lid the body tint for the factory, Wolf and Vector Six looks.
                coordinate = (.631 + .024 * (abs(x) - .54), .3384 - .019 * (y - 1.79))
                loop[uv].uv = coordinate
                normals[(*loop.vert.co, *loop[uv].uv)] = face.normal.copy()

def fit_nsx_popups():
    """Model the NA1's raised headlamps over the baked lamp surfaces."""
    housing = material("nsx_popup_housing", (.023, .030, .041), .17, .41)
    surround = material("nsx_popup_seal", (.010, .013, .018), .07, .58)
    reflector = material("nsx_popup_reflector", (.43, .49, .57), .47, .28)
    glass = material("nsx_popup_optic", (.19, .23, .29), .12, .23)

    body = NSX_POPUP_SHELL
    panels = [(11, 10, 9, 8, 7, 6)]
    panels.extend((i, (i + 1) % 6, (i + 1) % 6 + 6, i + 6) for i in range(6))
    window = (
        (.396, .650), (.414, .638), (.655, .613), (.682, .619),
        (.689, .751), (.672, .771), (.415, .796), (.392, .783),
    )

    def face_depth(x, z):
        return 2.004 - .106 * (x - .38) - .105 * (z - .642)

    def fitted_surface(label, side, outline, center, rings, finish, cap=True):
        points = []
        for scale, offset in rings:
            for x, z in outline:
                x = center[0] + (x - center[0]) * scale
                z = center[1] + (z - center[1]) * scale
                points.append((side * x, face_depth(x, z) + offset, z))
        count = len(outline)
        polygons = [(base + i, base + (i + 1) % count,
                     base + count + (i + 1) % count, base + count + i)
                    for base in range(0, (len(rings) - 1) * count, count) for i in range(count)]
        if cap:
            polygons.append(tuple(range(len(points) - count, len(points))))
        faces = [face[::-1] if side < 0 else face for face in polygons]
        mesh(label, None, points, faces, finish, smooth=len(outline) > 8)

    for label, side in (("L", -1), ("R", 1)):
        faces = [face[::-1] if side < 0 else face for face in panels]
        mesh("nsx_popup_door_" + label, None, [(side * x, y, z) for x, y, z in body], faces, housing)
        fitted_surface("nsx_popup_lens_surround_" + label, side, window, (.542, .711),
                       [(1.0, .011), (.93, .018)], surround)
        for index, (width, height) in enumerate(((.470, .716), (.609, .704)), 1):
            outline = [(width + .054 * math.cos(angle), height + .055 * math.sin(angle))
                       for angle in (math.tau * i / 24 for i in range(24))]
            prefix = f"nsx_popup_{label}_{index}"
            fitted_surface(prefix + "_reflector", side, outline, (width, height),
                           [(1.0, .022), (.88, .030), (.70, .027)], reflector, cap=False)
            fitted_surface(prefix + "_optic", side, outline, (width, height),
                           [(.72, .027), (.56, .035), (.25, .038)], glass)

def prepare(name):
    length, axles, track, radius, width, stock_rim = PROFILES[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(MODELS / f"{name}.glb"))
    chassis = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    world = chassis.matrix_world.copy()
    chassis.parent = None
    chassis.matrix_world = Matrix.Identity(4)
    data = chassis.data
    source = [world @ v.co for v in data.vertices]
    data.calc_normals_split()
    normal_transform = Matrix.Rotation(math.pi / 2, 3, "Z") @ world.to_3x3().inverted().transposed()
    original_normals = [(normal_transform @ loop.normal).normalized() for loop in data.loops]
    scale = length / (max(v.x for v in source) - min(v.x for v in source))
    ground = min(v.z for v in source)
    for vertex, point in zip(data.vertices, source):
        # Blender Y is opposite game Z. Source yaw is +90° in the Y-up game.
        vertex.co = (-point.y * scale, point.x * scale, (point.z - ground) * scale)

    def corner_key(loop):
        uv = data.uv_layers.active.data[loop.index].uv
        return (*data.vertices[loop.vertex_index].co, *uv)

    source_normals = {corner_key(loop): normal for loop, normal in zip(data.loops, original_normals)}
    chassis.name = "chassis"
    atlas = chassis.data.materials[0]
    atlas.name = f"{name}_atlas"
    image = next(node.image for node in atlas.node_tree.nodes
                 if node.type == "TEX_IMAGE" and node.image.name.startswith("Color_"))
    w, h = image.size
    pixels = list(image.pixels)

    bm = bmesh.new()
    bm.from_mesh(chassis.data)
    uv = bm.loops.layers.uv.active

    def exterior_paint(face):
        u = sum(loop[uv].uv.x for loop in face.loops) / len(face.loops)
        v = sum(loop[uv].uv.y for loop in face.loops) / len(face.loops)
        off = (min(h - 1, max(0, int(v * h))) * w + min(w - 1, max(0, int(u * w)))) * 4
        r, g, b = pixels[off:off + 3]
        if name == "nsx":
            return min(r, g, b) > .27 and max(r, g, b) - min(r, g, b) < .24
        return r > .23 and g > r * .50 and b < g * .65

    # The Evo's gold rim pixels resemble its yellow paint. Include the
    # edge of that rim in the unconditional cut.
    rim_cut = .90 if name == "evo" else .82

    def original_wheel(face):
        mid = face.calc_center_median()
        if abs(mid.x) < track - width - .060:
            return False
        for axle in axles:
            extent = max((v.co.z - radius) ** 2 + (v.co.y + axle) ** 2 for v in face.verts)
            if extent < (radius * rim_cut) ** 2:
                return True
            if extent < (radius + .020) ** 2 and not exterior_paint(face):
                return True
        return False

    deleted = [face for face in bm.faces if original_wheel(face)]
    assert 500 < len(deleted) < 5100, f"{name}: removed {len(deleted)} wheel polygons"
    bmesh.ops.delete(bm, geom=deleted, context="FACES")
    if name == "nsx":
        add_painted_nsx_lids(bm, uv, source_normals)
    bm.to_mesh(data)
    bm.free()
    data.use_auto_smooth = True
    retained_normals = [source_normals[corner_key(loop)] for loop in data.loops]
    fair_openings(data, axles, radius, name)
    data.update()
    data.normals_split_custom_set(retained_normals)

    tire = material("tire_rubber", (.021, .023, .030), .04, .83)
    factory = material("rim_alloy", stock_rim, .61, .32)
    alternate = material("rim_bronze", (.55, .28, .088), .67, .28)
    brake = material("brake_steel", (.107, .119, .143), .67, .46)
    liner = material(f"{name}_wheelhouse_liner", (.013, .015, .019), 0, .94)
    outside = .794 if name == "nsx" else .805
    for end, axle in zip(("F", "R"), axles):
        for corner, side in (("L", -1), ("R", 1)):
            wheel(end + corner, axle, side, tire, factory, alternate, brake,
                  track=track, radius=radius, half_width=width)
            wheelhouse(end + corner, axle, side, radius, outside, liner)
    if name == "nsx":
        fit_nsx_popups()
    finish_body(name)
    bpy.ops.export_scene.gltf(filepath=str(MODELS / f"{name}-rig.glb"), export_format="GLB",
                              export_apply=True, export_yup=True, export_animations=False)
    print(f"{name}: removed {len(deleted)} baked wheel polygons")


if __name__ == "__main__":
    requested = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else tuple(PROFILES)
    for model in requested:
        prepare(model)

"""Wheel assemblies for Blender vehicle exports. Local X is the axle."""

import math

import bmesh
import bpy


def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    surface = mat.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = (*color, 1)
    surface.inputs["Metallic"].default_value = metallic
    surface.inputs["Roughness"].default_value = roughness
    return mat


def mesh(name, parent, vertices, faces, mat, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.materials.append(mat)
    data.update()
    result = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(result)
    result.parent = parent
    if smooth:
        for face in data.polygons:
            face.use_smooth = True
    return result


def lathe(name, parent, profile, mat):
    segments = 36
    points = []
    for x, radius in profile:
        points.extend((x, radius * math.cos(a), radius * math.sin(a))
                      for a in (math.tau * i / segments for i in range(segments)))
    faces = []
    for row in range(len(profile)):
        next_row = (row + 1) % len(profile)
        for i in range(segments):
            n = (i + 1) % segments
            faces.append((row * segments + i, row * segments + n, next_row * segments + n, next_row * segments + i))
    result = mesh(name, parent, points, faces, mat, True)
    bm = bmesh.new()
    bm.from_mesh(result.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(result.data)
    bm.free()


def spokes(name, parent, outward, count, twist, thickness, mat):
    vertices, faces = [], []
    for i in range(count):
        a = i * math.tau / count
        corners = [(0.064, a - thickness * 1.5), (0.064, a + thickness * 1.5),
                   (0.255, a + twist + thickness), (0.255, a + twist - thickness)]
        start = len(vertices)
        for depth in (0.093, 0.127):
            vertices.extend((outward * depth, radius * math.cos(angle), radius * math.sin(angle))
                            for radius, angle in corners)
        faces.extend(tuple(start + i for i in face) for face in (
            (3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)))
    result = mesh(name, parent, vertices, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(result.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(result.data)
    bm.free()
    bevel = result.modifiers.new("Machined spoke edges", "BEVEL")
    bevel.width, bevel.segments = 0.005, 2


def wheel(name, forward, side, tire, aluminum, bronze, brake,
          *, track=.777, radius=.352, half_width=.147):
    hub = bpy.data.objects.new("hub_center_" + name, None)
    bpy.context.collection.objects.link(hub)
    hub.location = (side * track, -forward, radius)
    hub.scale = (half_width / .147, radius / .352, radius / .352)
    lathe("tire_" + name, hub, [
        (-.147, .272), (-.148, .314), (-.128, .342), (-.103, .352),
        (.103, .352), (.128, .342), (.148, .314), (.147, .272), (.12, .262), (-.12, .262)
    ], tire)
    lathe("wheel_barrel_" + name, hub, [(-.123, .266), (.128, .266), (.140, .273),
                                       (.137, .282), (-.125, .282)], aluminum)
    lathe("hub_cap_" + name, hub, [(side * .085, .007), (side * .138, .007), (side * .139, .069),
                                  (side * .114, .078), (side * .085, .072)], aluminum)
    lathe("brake_disc_" + name, hub, [(side * .055, .074), (side * .073, .074), (side * .073, .203),
                                    (side * .055, .203)], brake)
    spokes("rim_factory_" + name, hub, side, 6, 0.12, 0.11, aluminum)
    spokes("rim_mesh_" + name, hub, side, 12, 0.24, 0.051, bronze)

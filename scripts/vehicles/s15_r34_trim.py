"""Fitted S15 and BNR34 exterior parts. All sections are measured in mm in Blender
(+Y nose, +Z up). Keep the two baked shells, UVs and wheel hierarchies independent.
"""
import math

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


# Linear colours, batched by finish. No extra texture lookups on mobile.
BLACK = (.003, .005, .008)
SEAL = (.012, .016, .023)
CARBON = (.032, .042, .057)
STEEL = (.14, .18, .23)
SILVER = (.55, .63, .73)
ICE = (.75, .88, 1)
RUBY = (.26, .004, .011)
RED = (.80, .009, .018)
GARNET = (.077, .001, .006)
AMBER = (1, .27, .019)


class Finish:
    def __init__(self):
        self.vertices, self.faces, self.shades = [], [], []

    def grid(self, rows, colors, *, reverse=False, loop=False, cap=False, smooth=False):
        first = len(self.vertices)
        n = len(rows[0])
        for row in rows:
            assert len(row) == n
            self.vertices.extend(tuple(axis * .001 for axis in point) for point in row)
        for j in range(len(rows) - 1):
            start = first + j * n
            for i in range(n if loop else n - 1):
                a, b = start + i, start + (i + 1) % n
                face = (a, b, b+n, a+n)
                self.faces.append(face[::-1] if reverse else face)
                self.shades.append((colors[j], smooth))
        if cap:
            face = tuple(range(len(self.vertices) - n, len(self.vertices)))
            self.faces.append(face[::-1] if reverse else face)
            self.shades.append((colors[-1], False))

    def export(self, title, metallic, roughness, glass=False):
        mesh = bpy.data.meshes.new(title)
        mesh.from_pydata(self.vertices, [], self.faces)
        obj = bpy.data.objects.new(title, mesh)
        bpy.context.collection.objects.link(obj)
        mat = bpy.data.materials.new(title)
        mesh.materials.append(mat)
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Metallic'].default_value = metallic
        shader.inputs['Roughness'].default_value = roughness
        if glass:
            mat.use_backface_culling = True
            mat.blend_method = 'BLEND'
            shader.inputs['Alpha'].default_value = .88
            shader.inputs['Base Color'].default_value = (.020, .042, .066, 1)
        else:
            layer = mesh.color_attributes.new(name='finish', type='BYTE_COLOR', domain='CORNER')
            color = mat.node_tree.nodes.new('ShaderNodeVertexColor')
            color.layer_name = layer.name
            mat.node_tree.links.new(color.outputs['Color'], shader.inputs['Base Color'])
        for face, (shade, smooth) in zip(mesh.polygons, self.shades):
            face.use_smooth = smooth
            if not glass:
                for index in face.loop_indices:
                    layer.data[index].color = (*shade, 1)
        mesh.update()


def rect(x, z, width, height, bevel=0):
    a, b = width / 2, height / 2
    if not bevel:
        return [(x-a,z-b), (x+a,z-b), (x+a,z+b), (x-a,z+b)]
    r = bevel
    return [(x-a+r,z-b), (x+a-r,z-b), (x+a,z-b+r), (x+a,z+b-r),
            (x+a-r,z+b), (x-a+r,z+b), (x-a,z+b-r), (x-a,z-b+r)]


class Panel:
    """Local X/height sections with depth measured outward from the fitted plane."""
    def __init__(self, transform, reverse=False):
        self.point = transform
        self.reverse = reverse

    def pad(self, batch, path, color, depth=0, thickness=10, edge=SEAL):
        batch.grid([[self.point(x,z,d) for x,z in path] for d in (depth-thickness,depth)],
                   [edge,color], reverse=self.reverse, loop=True, cap=True)

    def inlay(self, batch, path, color, depth):
        # Flush markings need no hidden walls.
        batch.grid([[self.point(x,z,depth) for x,z in path]], [color],
                   reverse=self.reverse, cap=True)

    def disc(self, batch, x, z, profile, colors, segments=20):
        angles = [i * math.tau / segments for i in range(segments)]
        batch.grid([[self.point(x + r*math.cos(a), z + r*math.sin(a), d) for a in angles]
                    for r, d in profile], colors, reverse=self.reverse, loop=True, cap=True,
                   smooth=True)


def end_panel(side, depth, front=False):
    sign = 1 if front else -1
    return Panel(lambda x,z,d: (side*x, sign*(depth(x,z)+d), z), side == sign)


def glazing(glass, trim, skyline):
    # Measured roof and cowl edges, with lateral sweep and a slight crown between.
    # The edge underlaps the inner weatherstrip, including at the quarter lights.
    if skyline:
        screens = [(1, 150, 685, 1345, 967, 605, 756, 41, 12, 72),
                   (-1, 945, 1490, 1348, 1082, 495, 553, 32, 23, 53)]
        side_rows = [(967,800,-975,639), (1030,752,-965,540), (1110,712,-930,396),
                     (1190,669,-837,269), (1270,625,-690,135), (1325,589,-536,12)]
    else:
        screens = [(1, 114, 816, 1323, 938, 563, 709, 33, 25, 167),
                   (-1, 890, 1580, 1348, 1058, 506, 644, 33, 20, 54)]
        side_rows = [(920,752,-1060,620), (997,707,-1140,484), (1070,667,-1152,365),
                     (1160,619,-988,218), (1240,573,-813,97), (1310,533,-681,-8)]
    for sign, start, end, top, bottom, w0, w1, drop0, drop1, sweep in screens:
        rows = []
        for t in (0, .08, .3, .54, .77, .94, 1):
            row = []
            for i in range(-6,7):
                u = i/6
                y = start + t*(end-start) - u*u*(32*(1-t) + sweep*t)
                z = top + t*(bottom-top) + 52*t*(1-t) - u*u*(drop0*(1-t) + drop1*t)
                row.append(((w0+t*(w1-w0))*u, sign*y, z))
            rows.append(row)
        glass.grid(rows, [BLACK]*6, reverse=sign<0, smooth=True)
    for side in (-1,1):
        rows = []
        for z, x, back, front in side_rows:
            rows.append([(side*(x-22*u*u), back + (front-back)*(u+1)/2, z)
                         for u in (-1,-.72,-.38,0,.38,.72,1)])
        glass.grid(rows, [BLACK]*5, reverse=side<0, smooth=True)
        # Reflective faces inside the original mirror casings.
        if skyline:
            mirror = end_panel(side, lambda x,z: -365 + .34*(x-900))
            outline = [(836,988),(979,1002),(1001,1020),(994,1084),(967,1091),(836,1080)]
        else:
            mirror = end_panel(side, lambda x,z: -328 + .50*(x-880))
            outline = rect(876,996,167,90,12)
        mirror.pad(trim, outline, STEEL, 9, 17)


def plate(trim, bright, skyline):
    # Small punched plates with separate recessed mounting well and readable digits.
    z = 481 if skyline else 801
    base = 2246 if skyline else 2144
    p = end_panel(1, lambda x,h: base - .105*(h-z))
    p.pad(trim, rect(0,z,465,202,18), BLACK, -7, 42)
    p.pad(trim, rect(0,z,408,173,10), CARBON, 0, 15)
    p.pad(bright, rect(0,z,390,155,8), (.78,.79,.69), 4, 5, STEEL)
    p.pad(trim, rect(0,z+47,98,8), CARBON, 7, 4)
    for x in (-159,159):
        p.disc(trim, x,z+50, [(8,4),(7,8)], [SEAL,STEEL], 6)
    digits = '0034' if skyline else '0015'
    for x, digit in zip((-126,-58,58,126), digits):
        strokes = ((0,37,30,12),(21,19,12,38),(21,-19,12,38),(0,-37,30,12),
                   (-21,-19,12,38),(-21,19,12,38),(0,0,30,12))
        for i in {'0':'012345','1':'12','3':'01236','4':'1256','5':'02356'}[digit]:
            dx,dz,w,h = strokes[int(i)]
            p.inlay(trim,rect(x+dx,z-14+dz,w,h),BLACK,7)
    p.inlay(trim,rect(0,z-14,32,12),BLACK,7)


def skyline_tail(trim, bright, side):
    # The outboard lamps follow the rear quarters more closely than the inboards.
    for x,z,r,y,slope in [(653,882,106,2138,.22),(450,870,84,2174,.12)]:
        lens = end_panel(side, lambda u,v: y - slope*(u-x) - .15*(v-z))
        lens.disc(trim, x,z, [(r,-58),(r,-2),(r*.92,3)], [SEAL,BLACK,GARNET], 24)
        lens.disc(bright, x,z, [(r*.91,2),(r*.85,8),(r*.68,11),(r*.57,6),
                               (r*.46,9),(r*.38,10),(r*.31,8)],
                  [RUBY,RED,RUBY,GARNET,RUBY,RED,RUBY], 24)
    reverse = end_panel(side,lambda x,z: 2285-.102*(x-350))
    reverse.pad(trim,rect(350,550,149,70,10),SEAL,5,28)
    reverse.pad(bright,rect(350,550,126,47,7),SILVER,8,6)
    for x in (318,350,382):
        reverse.pad(bright,rect(x,553,5,36),ICE,10,3)


def silvia_tail(trim, bright, side):
    # Chamfered, swept pods with a distinct lower red blade and clear strip.
    p = end_panel(side, lambda x,z: 2119 - .19*(x-600) - .09*(z-899))
    p.pad(trim,[(388,812),(780,812),(819,829),(791,914),(754,947),
                (491,961),(447,949),(405,874)], BLACK, 0, 57)
    p.pad(bright,[(403,824),(779,824),(805,835),(781,910),(749,935),
                  (483,949),(451,934)], GARNET, 4, 7)
    p.pad(bright,[(429,874),(789,874),(775,905),(740,926),(472,936),
                  (451,922)], RUBY, 8, 6)
    p.pad(bright,rect(600,898,331,25,8),RED,10,4)
    p.pad(bright,[(418,838),(686,838),(699,859),(429,859)],RED,9,6)
    p.pad(bright,[(706,838),(788,838),(782,861),(714,861)],SILVER,9,6)


def valance(trim, bright, skyline, side):
    # Half sections: width, top of moulding, shoulder depth, exit depth, lip height.
    # Lift the outboard shoulder over each exhaust and sweep into the quarter.
    if skyline:
        sections = [(0,370,2243,2193,243),(130,370,2243,2195,243),(242,370,2240,2200,240),
                    (298,392,2246,2244,227),(347,415,2272,2253,224),(461,415,2271,2189,231),
                    (548,409,2266,2247,236),(600,378,2236,2258,230),(694,324,2192,2241,223),
                    (789,297,2138,2202,222),(853,281,2040,2113,225),(886,268,1876,1976,233)]
        x, z, depth, radius = 460, 290, 2284, 76
    else:
        sections = [(0,391,2179,2130,237),(113,390,2178,2134,233),(239,384,2171,2141,221),
                    (295,397,2171,2151,208),(353,416,2173,2110,213),(461,418,2163,2074,221),
                    (550,412,2155,2116,212),(593,377,2140,2120,205),(668,321,2114,2114,212),
                    (746,306,2069,2072,217),(798,279,1910,1990,224),(826,253,1790,1860,229)]
        x, z, depth, radius = 461, 299, 2201, 68
    columns = []
    for u,h,y,bottom,lip in sections:
        columns.append([(u,y-34,h),(u,y,h),(u,y+4,h-9),(u,y-6,h-17),
                        (u,bottom-14,lip+33),(u,bottom+5,lip+26),(u,bottom+8,lip+18),
                        (u,bottom+6,lip),(u,bottom-150,lip-10)])
    rows = [[(side*u,-d,h) for u,d,h in row] for row in zip(*columns)]
    trim.grid(rows,[SEAL,CARBON,STEEL,SEAL,CARBON,STEEL,CARBON,BLACK],reverse=side>0)

    # A rolled outlet with an actual return and a dark, recessed bore.
    pipe = end_panel(side,lambda u,h: depth + .105*(h-z))
    pipe.disc(trim,x,z,[(radius+28,-175),(radius+23,-63),(radius+13,-46)],
              [BLACK,SEAL,BLACK],24)
    pipe.disc(bright,x,z,[(radius,-129),(radius,-28),(radius,-7),(radius-4,0),
                          (radius-10,0),(radius-13,-5),(radius-13,-41)],
              [STEEL,(.19,.25,.38),SILVER,ICE,STEEL,SEAL,BLACK],24)
    # Tapered vertical strakes blended into the undersurface.
    for u in (108,256):
        d = (2203 if skyline else 2146) + (14 if u>200 else 0)
        fin = Panel(lambda y,h,t: (side*(u+t),y,h), side<0)
        fin.pad(trim,[(-d,187),(-d+297,204),(-d+216,255),(-d+16,319),(-d-6,295)],
                CARBON,6,12,STEEL)
    if skyline:
        corner = end_panel(side,lambda x,z: 2229 - .36*(x-700) + .28*(z-461))
        corner.pad(trim,[(584,448),(749,444),(777,487),(611,487)],BLACK,11,45)
        corner.pad(bright,[(603,456),(742,452),(757,477),(617,477)],RUBY,14,7)
    else:
        corner = end_panel(side,lambda x,z: 2151 - .24*(x-626) + .31*(z-455))
        corner.pad(trim,[(534,438),(702,438),(741,484),(589,480)],SEAL,13,31)
        corner.pad(bright,[(555,446),(699,446),(722,473),(588,471)],RED,16,6)


def head_depth(x, h, skyline):
    # Steeper roll-off where the clear covers return along the front wings.
    if skyline:
        return 2063 - .447*(x-655) - .31*(h-690) - .99*max(0, x-750)
    return 2003 - .44*(x-640) - .54*(h-690) - 1.57*max(0, x-712)


def seat_lamps(chassis, skyline):
    # The source has protruding, lumpy baked lenses. Compress only the high
    # spots into the new lamp pockets without changing any loops or atlas UVs.
    for vertex in chassis.data.vertices:
        x, y, h = vertex.co * 1000
        x = abs(x)
        if skyline:
            margin = min(x-425, 867-x, h-591, 789-h)
        else:
            margin = min(x-318, 829-x, h-599, 781-h)
        if margin <= 0 or y < 1650:
            continue
        excess = y - head_depth(x,h,skyline) + 22
        if excess > 0:
            vertex.co.y -= .00094 * excess * min(1, margin/25)


def headlights(trim, bright, skyline, side):
    if skyline:
        p = end_panel(side,lambda x,h: head_depth(x,h,True),True)
        path = [(439,610),(742,616),(852,653),(827,738),(795,765),(738,778),(500,750)]
        inner = [(466,624),(730,632),(830,663),(810,731),(777,752),(731,761),(514,736)]
        spots = [(557,682,49),(681,693,57)]
        amber = [(755,647),(812,669),(793,729),(758,740)]
        fog = end_panel(side,lambda x,h: 2146-.61*(x-700),True)
        fog.pad(trim,rect(700,468,159,70,10),SEAL,6,56)
        fog.pad(bright,rect(700,468,127,45,7),SILVER,10,8)
    else:
        p = end_panel(side,lambda x,h: head_depth(x,h,False),True)
        path = [(330,614),(586,611),(720,623),(796,644),(812,707),(773,757),
                (698,769),(370,715)]
        inner = [(349,625),(579,623),(719,638),(784,654),(794,702),(762,742),
                 (692,752),(383,703)]
        spots = [(460,669,40),(640,690,51)]
        amber = [(722,646),(774,662),(780,704),(744,728)]
    p.pad(trim,path,BLACK,-7,98)
    p.pad(bright,inner,STEEL,-4,5)
    p.pad(bright,amber,AMBER,0,6)
    for x,z,r in spots:
        p.disc(bright,x,z,[(r,-5),(r,2),(r*.80,5),(r*.69,3),(r*.56,7),(r*.33,10)],
               [SEAL,SILVER,CARBON,(.23,.36,.48),SILVER,ICE],16)
    if not skyline:
        p.pad(bright,rect(510,642,212,11,3),ICE,12,14)


def front_intakes(trim, bright, skyline):
    # Recessed cooler, horizontal tubes, two upright end plates and brake ducts.
    d,w,h,z = (2169,402,117,322) if skyline else (2041,318,143,356)
    cooler = end_panel(1,lambda x,z: d,True)
    cooler.pad(trim,rect(0,z,w*2+30,h+26),BLACK,0,30)
    for row in range(-3,4):
        cooler.pad(trim,rect(0,z+row*h/7,2*w,7),STEEL,7,9)
    for side in (-1,1):
        cooler.pad(trim,rect(side*(w-22),z,19,h),CARBON,10,12)
        duct = end_panel(side,lambda u,v: 2062-.46*(u-666) if skyline else 2004-.25*(u-604),True)
        a,b = (660,319) if skyline else (600,359)
        duct.pad(trim,rect(a,b,287,145,22),BLACK,0,36)
        for offset in (-29,18):
            duct.pad(trim,rect(a,b+offset,243,10),CARBON,17,21,STEEL)
    if not skyline:
        throat = end_panel(1,lambda x,z: 2105,True)
        throat.pad(trim,[(-290,673),(290,673),(337,708),(-337,708)],BLACK,4,50)
        for side in (-1,1):
            throat = end_panel(side,lambda x,z: 2192,True)
            throat.pad(trim,rect(232,513,100,38,5),SEAL,3,14)
    else:
        grille = end_panel(1, lambda x,z: 2188-.065*abs(x), True)
        grille.pad(trim,[(-367,629),(367,629),(423,746),(-423,746)],SEAL,0,39)
        for z in (651,685,719):
            for side in (-1,1):
                grille.pad(trim,rect(side*210,z,324,10),STEEL,9,13)
        grille.pad(bright,rect(0,677,90,81,8),SILVER,11,19)
        grille.pad(trim,rect(0,686,71,54,6),BLACK,13,6)
        grille.pad(bright,[(0,663),(29,705),(15,705),(0,686),(-15,705),(-29,705)],RED,16,6)


def coachlines(trim, chassis, skyline):
    # Sample the original panels to keep the fine shut lines seated even where
    # the left and right sides of the generated car differ.
    data = chassis.data
    tree = BVHTree.FromPolygons([v.co*1000 for v in data.vertices],
                                [tuple(f.vertices) for f in data.polygons])

    def seam(points, direction, width=7):
        a,b = [],[]
        for i,point in enumerate(points):
            hit = tree.ray_cast(point,direction)[0]
            prev, nxt = points[max(0,i-1)], points[min(len(points)-1,i+1)]
            delta = (nxt-prev).cross(direction).normalized() * (width*.5)
            center = hit - direction * 6
            a.append(center-delta)
            b.append(center+delta)
        trim.grid([a,b],[SEAL])

    for side in (-1,1):
        if skyline:
            door = [(-563,978),(-616,886),(-650,790),(-652,710),(-629,606),(-580,469),
                    (-535,395),(-483,359),(-362,351),(-165,350),(15,348),(210,346),
                    (400,344),(558,341),(633,357),(681,428),(710,564),(718,706),
                    (701,821),(656,921),(612,969)]
        else:
            door = [(-574,959),(-580,911),(-584,873),(-585,845),(-584,811),(-583,770),(-571,656),(-548,548),(-512,477),
                    (-450,447),(-327,444),(-131,443),(57,442),(208,444),(376,445),
                    (500,447),(575,472),(600,553),(604,681),(592,804),(564,867),(542,911),(521,937)]
        seam([Vector((side*1300,y,h)) for y,h in door],Vector((-side,0,0)))
        z = 717 if skyline else 679
        points = [0,100,200,300,400,500,600,675,729,767,789,802]
        seam([Vector((side*x,-2600,z)) for x in points],Vector((0,1,0)),9)
        sill = Panel(lambda y,h,x: (side*x,y,h),side<0)
        x = 938 if skyline else 907
        sill.pad(trim,[(-778,143),(772,143),(759,164),(531,177),(-551,181),(-770,218)],
                 CARBON,x,109,SEAL)


def fit_exterior(chassis, *, skyline):
    glass, trim, bright = Finish(), Finish(), Finish()
    seat_lamps(chassis,skyline)
    glazing(glass,trim,skyline)
    plate(trim,bright,skyline)
    coachlines(trim,chassis,skyline)
    front_intakes(trim,bright,skyline)
    if skyline:
        # Replace the blurred trunk emblems with a shield and two inset blades.
        badge = end_panel(1, lambda x,h: 2167 - .19*(h-958))
        badge.disc(bright,0,958,[(53,-18),(52,1),(46,5),(39,5)], [SEAL,STEEL,SILVER,BLACK],16)
        badge.pad(bright,[(-29,976),(0,941),(29,976),(15,976),(0,960),(-15,976)],SILVER,8,7)
        crest = end_panel(1, lambda x,h: 2186 - .165*(h-834) - .10*(x-263))
        crest.pad(trim,rect(263,834,120,88,10),SEAL,0,18)
        crest.pad(bright,rect(263,854,96,23,4),SILVER,3,7)
        crest.pad(bright,[(216,804),(278,804),(307,831),(244,831)],RED,4,8)
    else:
        fog = end_panel(1,lambda x,h: 2202)
        fog.pad(trim,rect(0,538,426,79,11),SEAL,0,39)
        fog.pad(bright,rect(0,538,238,34,8),RUBY,5,8)
        fog.pad(bright,rect(0,538,214,11,3),RED,8,4)
    for side in (-1,1):
        valance(trim,bright,skyline,side)
        headlights(trim,bright,skyline,side)
        (skyline_tail if skyline else silvia_tail)(trim,bright,side)
    glass.export('tinted_glass', .25, .16, glass=True)
    trim.export('satin_trim', .13, .45)
    bright.export('chrome_lenses', .46, .22)

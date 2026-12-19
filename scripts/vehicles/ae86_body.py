"""Original AE86 three-door body. Stations are (right, up, aft) in game metres.

Toyota GT APEX dimensions, wheelbase and silhouette reference:
https://www.toyota-global.com/company/history_of_toyota/75years/vehicle_lineage/car/id60009032/
Zenki front, back and quarter-window landmarks (no photographic textures):
https://commons.wikimedia.org/wiki/File:Toyota_SPRINTER_TRUENO_3door_GT_APEX_(E-AE86-FCMVF)_rear.jpg
https://commons.wikimedia.org/wiki/File:Toyota_SPRINTER_TRUENO_3door_GT_APEX_(E-AE86-FCMVF)_front.jpg
https://commons.wikimedia.org/wiki/File:Toyota_E-AE86_Sprinter_Trueno_3door_GT_APEX_(23122507233).jpg

The road car is 4205 x 1625 x 1335 mm, with 2400 mm between axles. Our
lowered car uses the game's 4.2 m length and rolled lips for the wider tires.
"""
import io
import math

import bmesh
import bpy
from PIL import Image, ImageDraw

from wheel_geometry import material, mesh

AXLES = {"F": (-1.285, .709), "R": (1.115, .704)}
TIRE_RADIUS = .301
SIDES = (-1, 1)
# The garage looks this material up by its historical name. Only paint and
# the protected lower part of the unibody use the new two-sided UV layout.
PAINT = "material_fd41c581-4839-4537-9de4-ec14a7e6dde8"


def lerp(a, b, t):
    return a + (b - a) * t


def steps(a, b, n):
    return [lerp(a, b, i / n) for i in range(n + 1)]


def smooth(t):
    t = min(1., max(0., t))
    return t * t * (3 - 2 * t)


def curve(*knots):
    """Piecewise Hermite profile, with horizontal tangents at extrema."""
    slopes = [(b[1]-a[1])/(b[0]-a[0]) for a, b in zip(knots, knots[1:])]
    tangents = [slopes[0], *(2*a*b/(a+b) if a*b > 0 else 0
                             for a, b in zip(slopes, slopes[1:])), slopes[-1]]

    def sample(z):
        if z <= knots[0][0]:
            return knots[0][1]
        for i, ((a, u), (b, v)) in enumerate(zip(knots, knots[1:])):
            if z <= b:
                t = (z - a) / (b - a)
                return lerp(u, v, smooth(t)) + (b-a)*t*(1-t)*((1-t)*tangents[i] - t*tangents[i+1])
        return knots[-1][1]
    return sample


def texture(mat, image):
    """Pack procedural artwork without sidecar images or external file paths."""
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    data = buffer.getvalue()
    color = bpy.data.images.new(mat.name + ".png", *image.size, alpha=False)
    color.pack(data=data, data_len=len(data))
    color.source = 'FILE'
    tree = mat.node_tree
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = color
    tree.links.new(tex.outputs["Color"], tree.nodes["Principled BSDF"].inputs["Base Color"])


def finishes():
    # Coordinates are shared with bake-ae86-wraps. Protected swatches below
    # the three projection strips keep the cladding and wheel tubs dark.
    paint = material(PAINT, (.93, .93, .91), .17, .30)
    stock = Image.new("RGB", (128, 128), "#f2f2ed")
    draw = ImageDraw.Draw(stock)
    draw.rectangle((0, 115, 63, 127), "#252930")
    draw.rectangle((64, 115, 127, 127), "#14161b")
    texture(paint, stock)
    glass = material("ae86_glass", (.042, .086, .119), .26, .145)
    glass.blend_method = "BLEND"
    glass.use_backface_culling = True
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = .425
    return dict(paint=paint, glass=glass,
                polymer=material("panda_graphite", (.019, .023, .030), .14, .39),
                seal=material("rubber_seals", (.006, .008, .012), 0, .64),
                black=material("recess", (.002, .003, .005), 0, .8),
                alloy=material("satin_nickel", (.47, .51, .55), .74, .255),
                cloth=material("oxblood_velour", (.15, .028, .023), 0, .82))


# UVs are glTF top-down. A dedicated paint sample is clear of the graphics.
PLAIN = (.5, .45)
CLADDING = (.25, .95)
LINER = (.75, .95)


def side_uv(x, h, z):
    return (.5 + (-z if x > 0 else z) / 4.4, (.203 if x < 0 else .423) - (h-.36)*.344)


def plan_uv(x, h, z):
    return (.5 + z / 4.4, .675 - x * .234)


class Part:
    """A batch of solids with the same finish and damage/attachment behavior."""
    def __init__(self, name, finish):
        self.name, self.finish = name, finish
        self.points, self.faces, self.uv = [], [], []
        self.ids = {}

    def face(self, points, uv=PLAIN):
        loop, texels = [], []
        for j, p in enumerate(points):
            key = tuple(round(v, 7) for v in p)
            if key not in self.ids:
                self.ids[key] = len(self.points)
                self.points.append(key)
            i = self.ids[key]
            if i not in loop:
                loop.append(i)
                texels.append(uv(*p) if callable(uv) else uv[j] if isinstance(uv, list) else uv)
        if len(loop) >= 3:
            self.faces.append(loop)
            self.uv.extend(texels)

    def skin(self, rows, uv=PLAIN, wrap=False):
        for a, b in zip(rows, rows[1:]):
            assert len(a) == len(b)
            for i in range(0 if wrap else 1, len(a)):
                self.face([a[i-1], a[i], b[i], b[i-1]], uv)

    def solid(self, rows, uv=PLAIN):
        """Join closed contours with quads. Start a fresh island for each solid."""
        self.ids.clear()
        self.skin(rows, uv, True)
        self.face(rows[0], uv)
        self.face(rows[-1], uv)

    def emit(self, mat):
        obj = mesh(self.name, None, [(x, -z, h) for x, h, z in self.points], self.faces, mat, True)
        data = obj.data
        if self.finish in ("paint", "lens"):
            layer = data.uv_layers.new(name="UVMap")
            for loop, (u, v) in zip(layer.data, self.uv):
                loop.uv = u, 1 - v
        bm = bmesh.new()
        bm.from_mesh(data)
        open_edges = [e for e in bm.edges if not e.is_manifold]
        assert not open_edges, (self.name, len(open_edges), [tuple(v.co) for v in open_edges[0].verts])
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.normal_update()
        for edge in bm.edges:
            edge.smooth = edge.calc_face_angle(0) < .64
        bm.to_mesh(data)
        bm.free()
        data.use_auto_smooth = True
        data.auto_smooth_angle = math.pi
        return obj


class Assembly:
    def __init__(self):
        self.parts = {}
        self.materials = finishes()

    def part(self, name, finish="paint"):
        if name not in self.parts:
            self.parts[name] = Part(name, finish)
        part = self.parts[name]
        assert part.finish == finish, name
        return part

    def emit(self):
        for part in self.parts.values():
            mat = self.materials[part.finish]
            mat.use_backface_culling = True
            part.emit(mat)


# The datum for every coordinate on the side skin is the waist at the foot
# of the windows. The swage line and the upper and lower folds of the rubbing
# strip can move independently of the bonnet and hatch.
waist = curve((-1.98,.619), (-1.85,.656), (-1.30,.744), (-.75,.802),
              (-.42,.813), (.5,.838), (1.5,.87), (1.8,.879), (1.94,.846), (1.984,.749))
width = curve((-1.98,.728), (-1.91,.775), (-1.65,.80), (-1.29,.808),
              (-.81,.80), (0,.795), (.65,.802), (1.15,.811), (1.69,.795),
              (1.92,.78), (1.984,.734))
base = curve((-1.98,.213), (-1.625,.178), (-.946,.156), (.78,.156), (1.447,.20), (1.984,.263))


def rail(z):
    return .505 + z*.017


def arch(z):
    axle = "F" if z < 0 else "R"
    return abs(z - AXLES[axle][0]), .332 if axle == "F" else .323


def flank(z, h):
    b = waist(z)
    d, radius = arch(z)
    gap = math.hypot(d, max(h-TIRE_RADIUS, 0)) - radius
    flare = smooth(1 - gap/.082)
    rocker = .035*smooth((.365-h)/.20)
    # Under the skirts of the detachable bumpers the envelope steps inward.
    tuck = .054 * max(smooth((-z-1.63)/.09), smooth((z-1.45)/.09))
    swage = .009*smooth((h-rail(z)-.04)/.029)
    shoulder = .023*smooth((h-b+.103)/.103) + .008*smooth((h-b+.018)/.018)
    return width(z) - shoulder + lerp(-rocker - swage, .023, flare) - tuck*smooth((rail(z)+.025-h)/.064)


def hood(z, t):
    """Transverse section of the hood, cabin floor and rear parcel deck."""
    t = abs(t)
    crown = (.022 + .014*smooth((z+2)/1.2)) * (1-t**3)
    crease = .011 * math.exp(-((t-.665)/.062)**2) * smooth((-z-.72)/.18)
    recess = smooth((z+.695)/.21)*smooth((1.66-z)/.41)*smooth((1-t)/.125)
    floor = .594 + .098*smooth((z-.55)/.30)
    return lerp(waist(z) + crown + crease, floor, recess)


def stations():
    last = -1.98
    yield last, 0
    for z, _ in AXLES.values():
        radius = arch(z)[1]
        start = z-radius-.008
        n = math.ceil((start-last)/.09)
        for q in steps(last, start, n)[1:]:
            yield q, 0
        for a in steps(-math.pi/2, math.pi/2, 20):
            yield z+radius*math.sin(a), TIRE_RADIUS+radius*math.cos(a)
        last = z+radius+.008
        yield last, 0
    for q in steps(last, 1.94, 6)[1:] + [1.971,1.984]:
        yield q, 0


def unibody(car):
    """One watertight stamping, including both returns of all four arches.

    At each axle the outer edge rises up and over the tire. The inner edge
    stays put. There is no wheel subtraction or border to bridge after export.
    """
    shell = car.part("chassis")
    grid = []
    across = [.30, .56, .675, .76, .866, .947, 1]
    for z, lip in stations():
        w, low, strip = waist(z), base(z), rail(z)
        y = max(low, lip)
        heights = [y, y+.009, y+.036, low+.11, strip-.074, strip-.066,
                   strip-.022, strip+.039, strip+.064, (w+strip+.06)/2, w-.054, w-.014, w]
        zs = [min(w, max(y, h)) for h in heights]
        # Fixed row indices on both sides of the lower paint break.
        zs[1:4] = [min(h, max(y, strip-.074)) for h in zs[1:4]]
        zs[:5] = sorted(zs[:5])
        zs[8:] = sorted(zs[8:])
        outer = [(flank(z, h), h, z) for h in zs]
        well = [(.428,low-.018,z), (.428,y,z), (outer[0][0]-.028,y,z)]
        half = well + outer
        top = [(flank(z,w)*t, hood(z,t), z) for t in across[:-1]]
        right = half + top[::-1]
        row = right + [(0, hood(z,0), z)] + [(-x,h,z) for x,h,z in right[::-1]]
        grid.append(row)

    for a,b in zip(grid, grid[1:]):
        z = (a[0][2]+b[0][2])/2
        for j in range(len(a)):
            k = min(j, len(a)-j)
            if k < 4:
                uv = LINER
            elif k <= 7:
                uv = CLADDING
            elif k <= len(half)-1:
                uv = side_uv
            elif -.64 < z < 1.61 and k > len(half):
                uv = LINER
            else:
                uv = plan_uv
            shell.face([a[j-1],a[j],b[j],b[j-1]], uv)
    # The tow panel remains closed even when a bumper is torn away.
    for row in (grid[0], grid[-1]):
        mid = (0, .447, row[0][2])
        for a,b in zip(row, row[1:] + row[:1]):
            shell.face([a,b,mid], PLAIN if mid[2] > 0 and min(a[1],b[1]) > .7 else CLADDING)


def bumper_path(end):
    """Plan-view sweep. The heel of each return ends just short of its wheel."""
    stop = 1.634 if end < 0 else 1.46
    corner = .722 if end < 0 else .734
    points = [(x, 2.097-.027*(x/corner)**2, .06*x, 1) for x in steps(0, corner, 10)]
    for a in steps(0, math.pi/2, 5)[1:]:
        points.append((corner+.076*math.sin(a), 1.976+.094*math.cos(a), math.sin(a), math.cos(a)))
    for z in steps(1.976, stop, 5 if end < 0 else 7)[1:]:
        points.append((corner+.076+.022*(1.976-z)/(1.976-stop), z, 1, 0))
    return [(-x,z,-dx,dz) for x,z,dx,dz in points[:0:-1]] + points


def bumpers(car):
    for end, name in ((-1,"front_bumper"), (1,"rear_bumper")):
        path = bumper_path(end)
        front = end < 0
        # Molded continuous urethane, a shallow parting groove, and lower lip.
        if front:
            profile = [(.119,.041),(.126,.022),(.141,.018),(.167,.024),(.176,.046),
                       (.254,.042),(.302,.034),(.32,.021),(.329,.009),(.349,.002),
                       (.405,0),(.46,0),(.488,.002),(.509,.012),(.518,.027),(.521,.062)]
        else:
            profile = [(.204,.067),(.222,.043),(.251,.031),(.265,.015),(.278,.010),
                       (.283,.016),(.294,.016),(.299,.008),(.322,.004),(.394,0),
                       (.44,0),(.477,.002),(.499,.009),(.510,.025),(.516,.056)]
        def sweep(h, inset):
            row = []
            for x,z,dx,dz in path:
                side = smooth((1.99-z)/.20)
                # The lower front lip extends to the arch without undercutting it.
                shift = lerp(inset, min(inset,.013) + .01*smooth((.245-h)/.10), side)
                row.append((x-dx*shift, h + side*(.01 if front else .011), end*(z-dz*shift)))
            return row

        body = car.part(name, "polymer")
        rows = [sweep(*p) for p in profile]
        # An inner U and two rows of cap quads keep the band a single manifold
        # solid even around the tight radii (no giant concave end n-gons).
        stop = path[0][1]
        inside = [(x*.925, lerp(z,stop,.34)) for x,z,dx,dz in path]
        for j in (0,-1):
            outer = rows[j]
            cap = [(ix, p[1], end*iz) for p,(ix,iz) in zip(outer,inside)]
            body.skin([outer,cap])
        inside_rows = [[(ix,p[1],end*iz) for p,(ix,iz) in zip(row,inside)]
                       for row in (rows[0], rows[len(rows)//2], rows[-1])]
        body.skin(rows)
        body.skin(inside_rows)
        for i in (0,-1):
            body.face([row[i] for row in rows] + [row[i] for row in reversed(inside_rows)])
        trim = car.part(name+"_trim")
        band = ([(.407,.002),(.411,-.003),(.451,-.003),(.455,.002),(.455,.012),(.407,.012)]
                if front else [(.436,.005),(.44,-.003),(.479,-.001),(.498,.007),(.509,.019),
                               (.515,.052),(.501,.063),(.436,.019)])
        rings = list(zip(*(sweep(*p) for p in band)))
        if front:
            # Front reflectors interrupt the painted stripe.
            for side in (rings[:9], rings[-9:]):
                trim.solid(side)
        else:
            trim.solid(rings)


def cabin_edge(s, t):
    """Continuous raked A-pillar / C-pillar surface. s runs fore to aft."""
    a = -.769 + .704*t - .016*math.sin(math.pi*t)
    b = 1.819 - .976*t + .018*math.sin(math.pi*t)
    z = lerp(a,b,s)
    ground = lerp(.795,.865,s)
    eave = 1.251 + .023*math.sin(math.pi*s) - .009*s
    h = lerp(ground,eave,t)
    x = lerp(.756+.013*math.sin(math.pi*s),.604+.026*math.sin(math.pi*s),t)
    return x+.016*math.sin(t*math.pi), h, z


def screen(rear, u, t):
    """Front and rear windscreens share edges with the pillars and roof."""
    x,h,z = cabin_edge(int(rear),t)
    curve = (1-u*u)
    return x*u, h+(.031+.007*math.sin(t*math.pi))*curve, z+(.047 if rear else -.087)*curve


def roof(u,s):
    x,h,z = cabin_edge(s,1)
    curve = (1-u*u)
    return u*x, h + .031*curve, z + lerp(-.087,.047,s)*curve


def canopy(car):
    # All four panes and the roof meet on the same perimeter grid. Border
    # ribbons have real returns, so tight seams stay dark at grazing angles.
    paint = car.part("roof_and_pillars")
    seal = car.part("window_surrounds", "seal")
    glass = car.part("cabin_glass", "glass")

    def panel(coords, us, ts, width, zones):
        # Split by finish after generating the common surface grid.
        for i,(u,v) in enumerate(zip(us,us[1:])):
            for j,(t,r) in enumerate(zip(ts,ts[1:])):
                part = zones(i,j,len(us)-1,len(ts)-1)
                uv = plan_uv if part == paint and width == "roof" else PLAIN
                part.face([coords(u,t),coords(v,t),coords(v,r),coords(u,r)], uv)

    us = [-1,-.974,-.943,-.916,-.88, *steps(-.74,.74,6),.88,.916,.943,.974,1]
    ts = [0,.054,.09,.119,.36,.62,.815,.90,.954,1]
    for rear in (False,True):
        def ends(i,j,n,m):
            k = min(i,n-1-i)
            if k < (2 if rear else 1) or j == m-1 or (rear and j < 2):
                return paint
            if k < (3 if rear else 2) or j < (3 if rear else 2) or j >= m-2:
                return seal
            return glass
        panel(lambda u,t:screen(rear,u,t), us, ts, "ends", ends)

    def side_stations(t):
        # The roof and the upper rail meet on exactly the same stations.
        z0,z1 = [cabin_edge(s,t)[2] for s in (0,1)]
        post = .492-.15*t
        last = z1-.149-.164*smooth((.29-t)/.25)
        first = z0+.082+.025*smooth((t-.815)/.12)
        zs = [z0,z0+.033,first-.027,first, *steps(first,post-.062,7)[1:],
              post-.039,post+.05,post+.074,*steps(post+.074,last,5)[1:],
              last+.021,z1-.053,z1]
        return [(z-z0)/(z1-z0) for z in zs]

    panel(roof, us, side_stations(1), "roof", lambda *_: paint)
    for sign in SIDES:
        def side(q,t):
            x,h,z = cabin_edge(side_stations(t)[q], t)
            return sign*x,h,z
        def sides(i,j,n,m):
            if i in (0,1,11,19,20) or j == m-1 or (j == 0 and i > 11):
                return paint
            if i in (2,10,12,18) or j in (0,m-2) or (i>11 and j == 1):
                return seal
            return glass
        panel(side,range(22),ts,"side",sides)


    def inner(p):
        x,h,z = p
        return x*.981, h-.013, .5+(z-.5)*.985

    for part in (paint, seal, glass):
        # Close the inner reveal of each sheet against its own cut boundary.
        # The same transformation on both sides of each seam keeps a tight fit.
        boundary = set()
        for loop in part.faces[:]:
            pts = [part.points[i] for i in loop]
            part.face([inner(p) for p in pts])
            for i,j in zip(loop,loop[1:]+loop[:1]):
                key = min(i,j),max(i,j)
                boundary.symmetric_difference_update([key])
        for i,j in sorted(boundary):
            a,b = part.points[i],part.points[j]
            part.face([a,b,inner(b),inner(a)])


def build_body():
    car = Assembly()
    unibody(car)
    bumpers(car)
    canopy(car)
    return car

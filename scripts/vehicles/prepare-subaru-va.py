"""Model the 2015–17 WRX STI VA and the trim visible in the supplied front-quarter photo.

Blender axes are X right, Y forward, Z up. Export maps these to X, -Z, Y.
Run with: blender -b --factory-startup --python-exit-code 1 --python scripts/vehicles/prepare-subaru-va.py
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wheel_geometry import lathe, material, mesh

OUTPUT = Path(__file__).resolve().parents[2] / "src/assets/vehicles2/subaru-va-rig.glb"
AXLES = {"F": (1.335, .765), "R": (-1.315, .770)}
ARCHES = {"F": .400, "R": .363}
RADIUS = .327

# Axle centers use factory wheelbase and track. The hood/fender stations closely
# follow the pre-facelift body, with the separate parts of the photo added below.
BODY = (
    (-2.280,.834,.809,.855), (-2.170,.865,.851,.897), (-2.015,.885,.905,.949),
    (-1.790,.895,.931,.979), (-1.555,.900,.943,.987), (-1.310,.898,.946,.986),
    (-1.022,.884,.942,.978), (-.709,.853,.934,.967), (-.285,.857,.924,.961),
    (.136,.867,.916,.958), (.610,.881,.911,.946), (.929,.891,.899,.933),
    (1.187,.896,.877,.918), (1.337,.900,.870,.904), (1.552,.899,.855,.892),
    (1.784,.890,.819,.865), (1.965,.882,.776,.829), (2.120,.875,.738,.802),
    (2.265,.864,.719,.764), (2.300,.866,.724,.770),
)
# y, glass bottom x and z, roof shoulder x and z.
CABIN = (
    (-1.650,.735,.957,.610,.950), (-1.472,.760,.956,.575,1.016),
    (-1.254,.779,.953,.555,1.126), (-1.047,.791,.951,.552,1.252),
    (-.832,.800,.949,.565,1.343), (-.645,.803,.949,.586,1.391),
    (-.383,.804,.946,.608,1.415), (-.101,.800,.942,.621,1.415),
    (.149,.791,.936,.629,1.390), (.323,.785,.931,.641,1.343),
    (.503,.775,.926,.655,1.265), (.674,.762,.922,.671,1.155),
    (.850,.749,.913,.684,1.042), (1.012,.735,.902,.702,.912),
)

# The upper fascia sweeps down at the center and rises around the headlamps.
# This contour also supplies the last row of the painted outer body skin.
NOSE_HALF = (
    (.777,.222), (.820,.239), (.853,.280), (.877,.374), (.878,.474),
    (.873,.563), (.866,.651), (.861,.721), (.854,.775), (.842,.802),
    (.756,.820), (.630,.797), (.523,.772), (.446,.755), (.315,.755),
    (.190,.764), (0,.772),
)
UPPER = [(-.322,.728),(.322,.728),(.409,.697),(.374,.594),(.310,.552),
         (-.310,.552),(-.374,.594),(-.409,.697)]
LOWER = [(-.386,.475),(.386,.475),(.365,.310),(.322,.272),(-.322,.272),(-.365,.310)]
FOG = [(.503,.488),(.679,.490),(.782,.470),(.801,.429),(.781,.343),(.739,.296),
       (.610,.280),(.533,.296),(.490,.329),(.475,.442)]
LAMP = [(.423,.693),(.474,.705),(.545,.735),(.625,.773),(.712,.799),(.784,.805),
        (.827,.795),(.841,.773),(.840,.744),(.826,.715),(.797,.684),(.751,.663),
        (.681,.640),(.609,.629),(.533,.628),(.466,.635),(.420,.652)]


def profiles_at(rows, y):
    for a, b in zip(rows, rows[1:]):
        if y <= b[0]:
            t = max(0, (y - a[0]) / (b[0] - a[0]))
            return tuple(v + (next_v - v) * t for v, next_v in zip(a[1:], b[1:]))
    return rows[-1][1:]


def group(name, parent=None, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent, obj.location = parent, location
    return obj


def recalc(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()


def chamfer(obj, width, segments=2):
    if width:
        bevel = obj.modifiers.new("Edge radius", "BEVEL")
        bevel.width, bevel.segments = width, segments
    return obj


def grid(name, rows, finish, *, smooth=True):
    n = len(rows[0])
    faces = [(a,a+1,a+n+1,a+n) for r in range(len(rows)-1) for i in range(n-1) for a in (r*n+i,)]
    return mesh(name, None, [p for row in rows for p in row], faces, finish, smooth)


def panel(name, points, offset, finish, *, parent=None, bevel=0):
    n = len(points)
    inner = [tuple(Vector(p)+Vector(offset)) for p in points]
    faces = [tuple(range(n)), tuple(range(2*n-1,n-1,-1))]
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    obj = mesh(name,parent,[*points,*inner],faces,finish)
    recalc(obj)
    return chamfer(obj,bevel,1 if bevel < .005 else 2)


def trim_curve(name, points, finish, radius=.003, parent=None):
    data = bpy.data.curves.new(name,"CURVE")
    data.dimensions = "3D"
    data.bevel_depth, data.bevel_resolution, data.use_fill_caps = radius, 0, True
    spline = data.splines.new("POLY")
    spline.points.add(len(points)-1)
    for vertex, point in zip(spline.points, points):
        vertex.co = (*point, 1)
    data.materials.append(finish)
    obj = bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return obj


def oval(x,z,rx,rz,n=22):
    return [(x+rx*math.cos(math.tau*i/n),z+rz*math.sin(math.tau*i/n)) for i in range(n)]


def side_outline(outline, side):
    return [(side*x,z) for x,z in outline]


def shrink(outline, sx, sz=None):
    sz = sx if sz is None else sz
    cx = sum(x for x,_ in outline)/len(outline)
    cz = sum(z for _,z in outline)/len(outline)
    return [(cx+(x-cx)*sx,cz+(z-cz)*sz) for x,z in outline]


def arch_height(y):
    base = .209 + .021 * max(0,(abs(y)-1.77)/.53)
    for axle,(center,_) in AXLES.items():
        radius = ARCHES[axle]
        if abs(y-center) < radius:
            base = max(base, RADIUS + math.sqrt(radius**2 - (y-center)**2))
    return base


def body_half(y):
    width,shoulder,top = profiles_at(BODY,y)
    arch = arch_height(y)
    span = shoulder - arch
    sill = width - (.072 if arch < .28 else .002)
    crease_strength = max(0,1-abs(y+.12)/1.34)
    # Reciprocating hard bends carry the fold in the door bottoms and the
    # shoulder line. The final rows transition into the complete front cap.
    points = [
        (sill-.030, arch), (sill-.010, arch+.009), (sill+.003, arch+.024),
        (width-.048-.029*crease_strength, arch+span*.235),
        (width-.036-.009*crease_strength, arch+span*.36),
        (width-.020+.015*crease_strength, arch+span*.405),
        (width-.019, arch+span*.535), (width, arch+span*.672),
        (width-.005, arch+span*.84), (width-.027, shoulder),
        (width-.074, shoulder+.010), (width*.785, shoulder*.73+top*.27),
        (width*.66, shoulder*.53+top*.47), (width*.54, shoulder*.35+top*.65),
        (width*.41, top-.013), (width*.25, top-.004), (0,top),
    ]
    blend = min(1,max(0,(y-2.070)/.230))**1.25
    return [(a+(c-a)*blend,b+(d-b)*blend) for (a,b),(c,d) in zip(points,NOSE_HALF)]


def front_y(x,z):
    lens_sweep = .305 * max(0,(abs(x)-.535)/.340)**1.55 * min(1,max(0,(z-.585)/.175))**.81
    return (2.300 - .218*(abs(x)/.875)**3.7 - .060*max(0,(z-.621)/.177)**1.45 - lens_sweep
            - .023*max(0,(.40-z)/.20)**2)


def back_y(x,z):
    return -2.280+.126*(abs(x)/.875)**4+.114*max(0,(.49-z)/.28)**2


def footprint(x,y,z):
    front = min(1,max(0,(y-1.670)/.630))**1.04
    back = min(1,max(0,(-y-1.920)/.360))**1.68
    return (x,y+(front_y(x,z)-2.300)*front+(back_y(x,z)+2.280)*back,z)


def fascia_surface(name, outline, holes, finish, depth=0, *, front=True, refine=False, match_edges=False):
    """Tessellate a continuous compound panel, retaining its cutout edges."""
    loops = [outline,*holes]
    projected = [[Vector((x,z,0)) for x,z in loop] for loop in loops]
    planar = [tuple(p) for loop in projected for p in loop]
    faces = tessellate_polygon(projected)
    sign = 1 if front else -1
    obj = mesh(name,None,planar,faces,finish)
    boundary = set()
    if refine:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.subdivide_edges(bm,edges=list(bm.edges),cuts=3,use_grid_fill=True)
        if match_edges:
            bm.verts.index_update()
            boundary = {v.index for edge in bm.edges if edge.is_boundary for v in edge.verts}
        bm.to_mesh(obj.data)
        bm.free()
    profile = front_y if front else back_y
    segments = [(a,b,profile(*a),profile(*b)) for loop in loops
                for a,b in zip(loop,loop[1:]+loop[:1])]
    for v in obj.data.vertices:
        x,z,_ = v.co
        y = profile(x,z)
        if v.index in boundary:
            # The panels joining the cap have straight edges between their
            # section vertices. Keep the cap's subdivided edges on those edges.
            for (ax,az),(bx,bz),start,end in segments:
                dx,dz = bx-ax,bz-az
                if abs((x-ax)*dz-(z-az)*dx) > .0000002:
                    continue
                mix = ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)
                if -.00001 <= mix <= 1.00001:
                    y = start+(end-start)*mix
                    break
        v.co = (x,y+sign*depth,z)
    obj.data.update()
    for p in obj.data.polygons:
        if p.normal.y*sign < 0:
            p.flip()
        p.use_smooth = True
    obj.data.update()
    return obj


def outer_shell(mat):
    stations = {point[0] for point in BODY}
    stations.update(i/15 for i in range(-34,35))
    for axle,(loc,_) in AXLES.items():
        r = ARCHES[axle]
        stations.update(loc+r*math.sin(math.pi*i/38) for i in range(-18,19))
        stations.update((loc-r-.004,loc-r+.002,loc+r-.002,loc+r+.004))
    rows = []
    for y in sorted(stations):
        half = body_half(y)
        side = [(-x,z) for x,z in half[:-1]]+list(reversed(half))
        rows.append([footprint(x,y,z) for x,z in side])
    chassis = grid("chassis",rows,mat["paint"])
    stride = len(rows[0])
    ridge = {5,9,12,14}
    both_ridges = ridge|{stride-1-j for j in ridge}
    chassis.data.use_auto_smooth = True
    for edge in chassis.data.edges:
        a,b = edge.vertices
        if abs(a-b) == stride and a%stride in both_ridges:
            edge.use_edge_sharp = True

    front = [(x,z) for x,_,z in rows[-1]]+[(.51,.218),(.23,.215),(0,.214),(-.23,.215),(-.51,.218)]
    holes = [UPPER, LOWER, FOG, side_outline(FOG,-1), LAMP, side_outline(LAMP,-1)]
    fascia_surface("Continuous front bumper and fender panels",front,holes,mat["paint"],refine=True,match_edges=True)
    rear = [(x,z) for x,_,z in rows[0]]+[(.49,.222),(0,.215),(-.49,.222)]
    fascia_surface("Rear bumper panel",rear,[],mat["paint"],front=False,refine=True,match_edges=True)
    panel("Underfloor",[(-.53,-2.14,.229),(.53,-2.14,.229),(.53,2.13,.229),(-.53,2.13,.229)],
          (0,0,.160),mat["liner"])
    for axle,(y,track) in AXLES.items():
        for label,sign in (("L",-1),("R",1)):
            radius = ARCHES[axle]
            rows = [[(sign*x,y+r*math.sin(angle),RADIUS+r*math.cos(angle))
                     for angle in (math.radians(index*5) for index in range(-22,23))]
                    for x,r in ((.462,radius+.025),(track-.031,radius+.014),(.876,radius-.010))]
            grid(f"wheelhouse_{axle}{label}",rows if sign<0 else rows[::-1],mat["liner"])
            backing = [(sign*.439,y+radius*math.sin(angle),RADIUS+radius*math.cos(angle))
                       for angle in (math.radians(index*5) for index in range(-23,24))]
            panel("Dark wheel tub inner floor",backing,(-sign*.022,0,0),mat["liner"])


def greenhouse(mat):
    glass,paint,black = (mat[k] for k in ("glass","paint","black"))
    roof = (-1,-.82,-.63,-.37,0,.37,.63,.82,1)

    def shell(y,t):
        _,_,x,z = profiles_at(CABIN,y)
        crown = .032+.017*max(0,1-abs(y+.24)/.99)
        bow = .063*max(0,1-abs(y-.78)/.58)-.044*max(0,1-abs(y+1.31)/.50)
        return (x*t,y+bow*(1-t*t),z+crown*(1-t*t))

    def band(name,stations,lo,hi,finish):
        grid(name,[[shell(y,a+(b-a)*t) for t in (0,.13,.25,.38,.50,.62,.75,.87,1)]
                   for y,a,b in zip(stations,lo,hi)],finish)

    front = ((.256,.881),(.323,.913),(.503,.945),(.674,.962),(.850,.966),(.954,.952))
    rear = ((-1.583,.925),(-1.472,.936),(-1.254,.924),(-1.047,.894),(-.894,.858))
    for name,stops in (("Curved windshield",front),("Swept rear backlight",rear)):
        ys = [y for y,_ in stops]
        ws = [w for _,w in stops]
        band(name,ys,[-w for w in ws],ws,glass)
        band(name+" painted left pillar",ys,[-1]*len(ys),[-w for w in ws],paint)
        band(name+" painted right pillar",ys,ws,[1]*len(ys),paint)
        for side in (-1,1):
            trim_curve(name+" molded seal",[shell(y,w*side) for y,w in stops],black,.006)
        for y,w in (stops[0],stops[-1]):
            trim_curve(name+" horizontal seal",[shell(y,w*t) for t in roof],black,.005)
    for name,start,end in (("Roof",rear[-1][0],front[0][0]),
                           ("Front cowl",front[-1][0],CABIN[-1][0]),
                           ("Rear deck window base",CABIN[0][0],rear[0][0])):
        ys = [start,*[y for y,*_ in CABIN if start<y<end],end]
        if name == "Front cowl":
            band("Black windscreen cowl",ys,[-.950]*len(ys),[.950]*len(ys),black)
            band("Painted left cowl edge",ys,[-1]*len(ys),[-.950]*len(ys),paint)
            band("Painted right cowl edge",ys,[.950]*len(ys),[1]*len(ys),paint)
        else:
            band(name,ys,[-1]*len(ys),[1]*len(ys),paint)

    def side_point(y,t,side,offset=0):
        xb,zb,xt,zt = profiles_at(CABIN,y)
        return (side*(xb+(xt-xb)*t+offset),y,zb-.018+(zt-zb+.018)*t)

    for side in (-1,1):
        def side_band(name,stops,finish,offset=0):
            rows = [[side_point(y,t,side,offset) for t in (a,b)] for y,a,b in stops]
            grid(f"{name} {side}",rows if side<0 else rows[::-1],finish)
        panels = (
            ("Rear quarter glass",((-1.218,.069,.083),(-1.150,.057,.408),(-1.034,.046,.668),
                                  (-.864,.043,.804),(-.690,.04,.858))),
            ("Rear door glass",((-.655,.038,.885),(-.461,.034,.944),(-.247,.032,.955),(-.155,.032,.955))),
            ("Front door glass",((-.106,.034,.955),(.149,.036,.944),(.323,.043,.924),
                                 (.503,.054,.860),(.674,.070,.694),(.819,.084,.370),(.881,.10,.135))),
        )
        for name,stops in panels:
            side_band(name+" painted belt",[(y,0,a) for y,a,_ in stops],paint)
            side_band(name+" painted roof rail",[(y,b,1) for y,_,b in stops],paint)
            side_band(name,stops,glass,.001)
            for i in (1,2):
                trim_curve(name+" edge",[side_point(item[0],item[i],side,.002) for item in stops],black,.004)
        spans = (
            ("C pillar",CABIN[0][0],panels[0][1][0][0],paint),
            ("Rear quarter mullion",-.690,-.655,black),
            ("B pillar",-.155,-.106,black),
            ("A pillar foot",.881,CABIN[-1][0],paint),
        )
        for name,start,end,finish in spans:
            ys = [start,*[y for y,*_ in CABIN if start<y<end],end]
            side_band(name,[(y,0,1) for y in ys],finish,.001)

        def vent_top(y):
            return .899+.063*min(1,max(0,(y+.662)/.34))

        # A small slotted insert follows the upper edge of the rear side glass.
        side_band("Rear window vent insert",
                  [(y,vent_top(y)-.135,vent_top(y)) for y in
                   (-.642,-.600,-.513,-.439,-.354,-.263,-.203)],
                  mat["vent"],.003)
        for index in range(8):
            y = -.610+index*.053
            slot = oval(y,vent_top(y)-.068,.010,.047,12)
            panel("Rear window oval vent opening",
                  [side_point(a,b,side,.005) for a,b in slot],
                  (-side*.004,0,0),black)

    panel("Dark dashboard",[(-.652,.814,.928),(.652,.814,.928),(.578,.395,.959),
                            (-.578,.395,.959)],(0,0,-.12),mat["cabin"],bevel=.024)
    panel("Rear parcel tray",[(-.619,-1.354,.980),(.619,-1.354,.980),
          (.586,-.79,.941),(-.586,-.79,.941)],(0,0,-.12),mat["cabin"],bevel=.025)

    for sign in (-1,1):
        cx = .309*sign
        outline = [(cx+x,y,z) for x,y,z in
                   ((-.221,-.252,.885),(.221,-.252,.885),(.202,-.364,1.154),
                    (.142,-.414,1.198),(.088,-.435,1.227),(.075,-.471,1.302),
                    (-.075,-.471,1.302),(-.088,-.435,1.227),(-.142,-.414,1.198),(-.202,-.364,1.154))]
        panel("STI sport bucket seat",outline,(0,.127,-.026),mat["cabin"],bevel=.017)
        handle = .224*sign
        trim_curve("Parked windscreen wiper",[(handle,.982,.956),(.46*sign,.948,.948),(.630*sign,.936,.947)],black,.0045)


def nose_details(mat):
    black,paint,metal,bright = (mat[k] for k in ("black","paint","graphite","lamp"))
    def pos(x,z,d=0):
        return (x,front_y(x,z)+d,z)

    def cutout(name,outer,depth,wall,back):
        inner = shrink(outer,.957)
        points = [pos(x,z) for x,z in outer]+[pos(x,z,-depth) for x,z in inner]
        n = len(outer)
        obj = mesh(name+" folded perimeter",None,points,
                   [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],wall,True)
        fascia_surface(name+" recessed face",inner,[],back,-depth,refine=True)
        return inner

    def trace(name,outline,finish,d=0,radius=.004):
        trim_curve(name,[pos(x,z,d) for x,z in outline],finish,radius)

    def honeycomb(name,outline,depth):
        def inside(x,z):
            crossed = False
            for (a,b),(c,d) in zip(outline,outline[1:]+outline[:1]):
                if (b>z)!=(d>z) and x < a+(c-a)*(z-b)/(d-b):
                    crossed = not crossed
            return crossed

        points,faces = [],[]
        radius = .019
        for line in range(12):
            z = .270+line*math.sqrt(3)*radius
            for col in range(-16,17):
                x = col*1.5*radius
                cz = z + (math.sqrt(3)*radius/2 if col%2 else 0)
                edge = oval(x,cz,radius*.98,radius*.98,6)
                if not all(inside(a,b) for a,b in edge):
                    continue
                inner = oval(x,cz,radius*.86,radius*.86,6)
                base = len(points)
                points.extend(pos(a,b,depth) for a,b in edge+inner)
                faces.extend((base+i,base+(i+1)%6,base+6+(i+1)%6,base+6+i) for i in range(6))
        mesh(name,None,points,faces,metal)

    upper = cutout("Hexagonal upper intake",UPPER,.058,black,mat["void"])
    trace("Graphite upper grille perimeter",UPPER+[UPPER[0]],metal,-.006,.010)
    underline = [(-.368,.591),(-.311,.557),(-.13,.554),(.13,.554),(.311,.557),(.368,.591)]
    trace("Red hex-grille trim",underline,mat["red"],-.002,.006)
    trace("Silver lower grille surround",[(x,z-.018) for x,z in underline],mat["carbon_edge"],.002,.005)
    honeycomb("Upper hexagonal wire insert",upper,-.055)
    lower = cutout("Wide lower intercooler opening",LOWER,.068,black,mat["void"])
    honeycomb("Lower hexagonal wire insert",lower,-.064)

    fascia_surface("Subaru grille badge bevel",oval(0,.633,.041,.020),[],mat["chrome"],-.030)
    fascia_surface("Blue grille badge",oval(0,.633,.036,.016),[],mat["badge"],-.026)
    for x,z,size in ((-.017,.633,.011),(.005,.639,.004),(.015,.634,.004),(.024,.632,.003),
                     (.011,.628,.004),(.017,.625,.003)):
        trace("Badge star",[(x-size,z),(x,z+size*.50),(x+size,z),(x,z-size*.5),(x-size,z)],bright,-.024,.0012)

    def letter(name,content,x,z,size,finish,d):
        curve = bpy.data.curves.new(name,"FONT")
        curve.body, curve.align_x, curve.align_y, curve.size = content,"CENTER","CENTER",size
        curve.extrude = .00055
        curve.materials.append(finish)
        ob = bpy.data.objects.new(name,curve)
        bpy.context.collection.objects.link(ob)
        ob.location = pos(x,z,d)
        ob.rotation_euler = (math.pi/2,0,math.pi)
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.convert(target="MESH")
    letter("Small red grille STI badge","STI",-.273,.626,.033,mat["red"],-.039)

    for side in (-1,1):
        fog = side_outline(FOG,side)
        cutout("Deep black fog inlet",fog,.055,paint,mat["void"])
        trace("Piano black fog rim",shrink(fog,.958)+[shrink(fog,.958)[0]],black,-.013,.0035)
        for label,x,z,rx,rz in (("Main fog projector",.684,.378,.048,.045),
                                ("Low auxiliary position light",.713,.332,.032,.011)):
            face = oval(side*x,z,rx,rz)
            fascia_surface(label+" graphite trim",face,[],metal,-.039,refine=True)
            fascia_surface(label+" silver reflector",shrink(face,.82),[],mat["chrome"],-.037)
            fascia_surface(label+" polished glass",shrink(face,.65),[],mat["fog"],-.034)
        fascia_surface("Black triangular fog splitter",side_outline([(.513,.407),(.584,.454),(.640,.459),
                        (.605,.399),(.565,.348),(.527,.327)],side),[],metal,-.019,refine=True)

        optics = side_outline(LAMP,side)
        cutout("Swept headlamp pocket",optics,.023,black,mat["optics"])
        trace("Headlamp outer dark seal",optics+[optics[0]],black,-.004,.003)
        upper_edge = side_outline([(.435,.684),(.477,.696),(.551,.727),(.630,.767),(.722,.793),(.788,.799),
                     (.825,.785),(.832,.765),(.833,.745),(.819,.716),(.789,.686)],side)
        trace("Clear swept silver headlight rim",upper_edge,mat["carbon_edge"],-.007,.0031)
        fascia_surface("Amber outer corner",side_outline([(.742,.782),(.794,.796),(.822,.786),(.828,.767),
                       (.829,.746),(.817,.720),(.798,.704),(.778,.727),(.770,.752)],side),
                       [],mat["amber"],-.009,refine=True)
        drl = [(side*x,z) for x,z in ((.687,.755),(.725,.771),(.755,.775),(.772,.767),(.774,.748),
                                     (.765,.728),(.750,.706),(.735,.687),(.709,.673),(.670,.658))]
        trace("C-shaped LED signature",drl,bright,-.006,.010)
        for x,z,rx,rz in ((.693,.712,.056,.043),(.688,.708,.034,.031)):
            oval0 = oval(x*side,z,rx,rz,22)
            fascia_surface("Satin projector bezel",oval0,[],metal,-.012)
            fascia_surface("Optical projector silver",shrink(oval0,.76),[],mat["chrome"],-.010)
            fascia_surface("Optical projector dark core",shrink(oval0,.55),[],mat["projector"],-.006)
        for i in range(5):
            x = .476+i*.030
            trace("Individual inner running-light segment",[(side*x,.643),(side*(x-.016),.684+i*.008)],
                  bright,-.006,.005)
        fascia_surface("Headlight upper chamber trim",side_outline([(.482,.688),(.551,.713),(.626,.735),
                       (.645,.729),(.562,.701),(.492,.681)],side),[],metal,-.006)
        fascia_surface("Body-color washer cover",side_outline([(.573,.604),(.650,.609),(.676,.600),(.655,.588),
                       (.590,.582),(.571,.590)],side),[],paint,.004,refine=True)
        trace("Washer-cover seam",side_outline([(.573,.604),(.650,.609),(.676,.600),(.655,.588),
                       (.590,.582),(.571,.590),(.573,.604)],side),mat["seam"],.004,.0010)

    plate = [(-.271,.456),(.270,.456),(.254,.352),(-.253,.352)]
    fascia_surface("Dark rectangular plate holder",plate,[],black,.011)
    fascia_surface("White number plate",shrink(plate,.928,.84),[],mat["plate"],.014)
    letter("Front plate lettering","VA 2015",-.020,.406,.050,mat["black"],.016)
    letter("Plate region marking","32",-.205,.412,.043,mat["black"],.016)

    x,z = .421,.380
    mounting = oval(x,z,.027,.028)
    fascia_surface("Inset rubber tow mount",mounting,[],black,.012)
    hook = [(x-.026,z-.016),(x-.016,z+.019),(x+.003,z+.033),(x+.027,z+.027),
            (x+.036,z+.011),(x+.024,z-.027),(x+.005,z-.036),(x-.016,z-.027),(x-.026,z-.016)]
    trace("Red steel front tow hook",hook,mat["red"],.032,.008)
    fascia_surface("Tow-hook stalk",oval(x-.014,z+.017,.011,.014,12),[],mat["red"],.031)


def hood_lip_and_side(mat):
    paint,black,satin = (mat[k] for k in ("paint","black","carbon"))
    def scoop_row(y,width,base,top):
        return [(width*t,y,base+(top-base)*(max(0,1-t*t)**.48))
                for t in (-1,-.94,-.79,-.56,0,.56,.79,.94,1)]
    scoop = (
        (1.020,.269,.912,.916),(1.142,.286,.903,.943),(1.315,.310,.892,.975),
        (1.479,.324,.882,.991),(1.618,.323,.879,.977),
    )
    grid("Formed turbo scoop on hood", [scoop_row(*row) for row in scoop],paint)
    x,y,z = .299,1.623,.901
    slot = [(-x,y,z),(-.295,y,z+.035),(-.266,y,z+.052),(-.187,y,z+.056),
            (.187,y,z+.056),(.266,y,z+.052),(.295,y,z+.035),(x,y,z)]
    panel("Recessed black hood scoop mouth",slot,(0,-.074,0),black,bevel=.004)
    trim_curve("Hood scoop lower leading edge",[(-.299,1.624,.899),(0,1.631,.893),(.299,1.624,.899)],paint,.006)

    # The car in the photo has two carbon edges below the painted bumper.
    lip_outline = [(-.873,1.890),(-.884,2.038),(-.827,2.150),(-.748,2.210),(-.522,2.311),
                   (-.271,2.347),(0,2.343),(.271,2.347),(.522,2.311),(.748,2.210),
                   (.827,2.150),(.884,2.038),(.873,1.890),(.790,1.904),(.766,2.006),
                   (.695,2.077),(.460,2.222),(0,2.255),(-.460,2.222),(-.695,2.077),
                   (-.766,2.006),(-.790,1.904)]
    panel("Upper molded carbon front lip",[(x,y,.221+.011*(abs(x)/.884)) for x,y in lip_outline],
          (0,0,-.030),satin,bevel=.010)
    panel("Lower stepped carbon splitter",[(x*1.027,2.11+(y-2.11)*1.072,.174+.012*(abs(x)/.884))
                                           for x,y in lip_outline],
          (0,0,-.022),satin,bevel=.009)
    trim_curve("Front splitter edge highlight",[(x*1.027,2.11+(y-2.11)*1.072,.174+.012*(abs(x)/.884))
                                                for x,y in lip_outline[:13]],mat["carbon_edge"],.0025)

    def side_skin(side,y,z,lift=0):
        half = body_half(y)
        for (x,a),(nx,b) in zip(half,half[1:]):
            if a <= z <= b and b-a>.0001:
                return footprint(side*(x+(nx-x)*(z-a)/(b-a)+lift),y,z)
        x,min_z = half[0]
        if z>min_z:
            x = half[9][0]
        return footprint(side*(x+lift),y,z)

    for side in (-1,1):
        for label,outline in [
            ("Front door",((.808,.903),(.782,.842),(.753,.662),(.769,.455),(.803,.256),(.408,.222),
                           (-.081,.225),(-.120,.302),(-.114,.615),(-.122,.905))),
            ("Rear door",((-.122,.905),(-.129,.714),(-.120,.302),(-.219,.225),(-.802,.228),(-.887,.286),
                          (-.894,.467),(-.982,.661),(-1.043,.789),(-1.071,.912))),
        ]:
            trim_curve(label+" shut line",[side_skin(side,y,z,.002) for y,z in outline],mat["seam"],.0018)
        for label,y,z in (("Front",.022,.833),("Rear",-.809,.852)):
            cut = [(y+a,z+b) for a,b in oval(0,0,.058,.020,18)]
            panel(label+" stamped handle pocket",[side_skin(side,q,r,.004) for q,r in cut],(-side*.012,0,0),
                  mat["handle"],bevel=.002)
            grip = [(y+a,z+.004+b) for a,b in oval(0,0,.053,.008,14)]
            panel(label+" low body-color handle",[side_skin(side,q,r,.010) for q,r in grip],(-side*.025,0,0),
                  paint,bevel=.003)
        skirt = [(side*x,y,z) for x,y,z in ((.798,-.877,.259),(.818,-.802,.258),(.838,.786,.256),
                  (.801,.861,.231),(.804,.834,.196),(.814,-.800,.177),(.794,-.873,.186))]
        panel("Sculpted blue side skirt",skirt,(-side*.055,0,0),paint,bevel=.008)
        edge = [(side*x,y,z) for x,y,z in ((.815,-.835,.178),(.843,-.783,.172),(.854,.796,.185),
                (.834,.848,.199),(.812,.777,.196),(.810,-.803,.190))]
        panel("Satin carbon side skirt extension",edge,(0,0,-.014),satin,bevel=.004)
        # Fender molding runs behind the front arch toward the door.
        gill = [(.845,.703),(.931,.717),(.974,.746),(.974,.790),(.938,.819),(.875,.807)]
        panel("Small front fender vent",[side_skin(side,y,z,.004) for y,z in gill],(-side*.008,0,0),
              mat["handle"],bevel=.004)
        trim_curve("Thin STI fender brightwork",[side_skin(side,y,z,.007) for y,z in ((.877,.802),(.931,.812),
                   (.958,.791))],mat["graphite"],.003)

        mirror = [(side*x,.814,z) for x,z in ((.815,.963),(.838,1.021),(.885,1.044),(.981,1.046),
                   (1.029,1.032),(1.045,1.008),(1.040,.977),(1.003,.951),(.882,.945),(.834,.947))]
        panel("Dark gloss mirror housing",mirror,(0,-.145,0),black,bevel=.014)
        cx,cz = .928*side,.992
        mirror_face = [(cx+(x-cx)*.90,y-.147,cz+(z-cz)*.82) for x,y,z in mirror]
        panel("Inset door mirror glass",mirror_face,(0,.010,0),mat["mirror"],bevel=.004)
        mount = [(side*x,y,z) for x,y,z in ((.745,.780,.944),(.822,.786,.948),(.868,.740,.958),
                  (.862,.682,.951),(.746,.713,.938))]
        panel("Mirror base on front door",mount,(0,0,.032),black,bevel=.009)


def tail_and_wing(mat):
    black,paint,red = (mat[k] for k in ("black","paint","rear_red"))
    for side in (-1,1):
        outline = [(side*x,z) for x,z in ((.373,.731),(.448,.787),(.566,.822),(.687,.845),
                    (.793,.858),(.830,.840),(.833,.795),(.809,.736),(.760,.694),(.666,.669),
                    (.581,.670),(.477,.688),(.401,.701))]
        fascia_surface("Swept rear combination lamp seal",outline,[],black,.006,front=False,refine=True)
        fascia_surface("VA red angular rear lamp",shrink(outline,.964),[],red,.010,front=False,refine=True)
        white = [(.401,.730),(.475,.771),(.580,.802),(.721,.830),(.800,.845),
                 (.815,.832),(.800,.806),(.706,.780),(.597,.761),(.492,.735)]
        fascia_surface("Clear rear lamp stripe",side_outline(white,side),[],mat["lamp"],.014,front=False,refine=True)
        centerline = [(.498,.701),(.574,.690),(.665,.691),(.743,.712),(.783,.744)]
        trim_curve("Dark red rear lens optical strip",[(side*x,back_y(x,z)-.014,z) for x,z in centerline],
                   mat["rear_dark"],.005)
        for radius_x in (.517,.682):
            x = side*radius_x
            points = [(a,back_y(a,z)-.049,z) for a,z in oval(x,.208,.045,.045,24)]
            trim_curve("Stainless exhaust pipe edge",points+[points[0]],mat["chrome"],.005)
            panel("Dark open exhaust bore",points,(0,.059,0),black)
    outline = [(-.307,.615),(.307,.615),(.286,.468),(-.286,.468)]
    fascia_surface("Rear plate recess",outline,[],black,.004,front=False)
    fascia_surface("Rear plate white insert",shrink(outline,.86,.64),[],mat["plate"],.007,front=False)
    diffuser = [(-.712,.316),(-.594,.327),(0,.311),(.594,.327),(.712,.316),(.727,.263),
                (.620,.220),(0,.235),(-.620,.220),(-.727,.263)]
    fascia_surface("Satin rear lower valance",diffuser,[],mat["carbon"],.009,front=False,refine=True)
    trim_curve("Trunk closure line",[(x,back_y(x,z)-.003,z) for x,z in
               ((-.530,.883),(-.465,.840),(-.384,.722),(-.345,.667),(0,.651),
                (.345,.667),(.384,.722),(.465,.840),(.530,.883))],mat["seam"],.0019)

    wing = group("rear wing")
    blade = [(-.748,-2.047,1.321),(-.716,-1.815,1.309),(-.516,-1.758,1.313),(0,-1.744,1.317),
             (.516,-1.758,1.313),(.716,-1.815,1.309),(.748,-2.047,1.321),(.466,-2.071,1.322),
             (0,-2.082,1.328),(-.466,-2.071,1.322)]
    panel("Dark VA wing upper airfoil",blade,(0,0,-.038),mat["carbon"],parent=wing,bevel=.010)
    end = [(-2.082,.954),(-2.125,1.003),(-2.122,1.087),(-2.081,1.240),(-2.045,1.307),
           (-1.815,1.312),(-1.831,1.250),(-1.891,1.107),(-1.906,.971),(-1.832,.944)]
    for side in (-1,1):
        silhouette = [(side*(.713-.07*(z-.944)),y,z) for y,z in end]
        panel("Sculpted blue wing support",silhouette,(-side*.061,0,0),paint,parent=wing,bevel=.018)
    panel("Blue wing trunk pedestal",[(-.719,-2.079,.954),(-.713,-1.902,.966),(.713,-1.902,.966),
          (.719,-2.079,.954)],(0,0,-.044),paint,parent=wing,bevel=.010)


def assemble_wheel(axle,corner,side,mat):
    y,track = AXLES[axle]
    code = axle+corner
    carrier = group("wheel_carrier_"+code,location=(side*track,y,RADIUS))
    hub = group("hub_center_"+code,carrier)
    lathe("tire_"+code,hub,[(-.120,.254),(-.122,.278),(-.108,.313),(-.085,.325),(-.065,RADIUS),
                           (.069,RADIUS),(.089,.324),(.109,.313),(.122,.280),(.120,.251),
                           (.103,.235),(-.104,.235)],mat["tire"])

    def ring(name,parent,section,finish):
        lathe(name,parent,[(side*x,r) for x,r in section],finish)

    ring("Ventilated rotor "+code,hub,[(.023,.039),(.023,.167),(.052,.167),(.052,.039)],mat["rotor"])
    points = [(side*.079,y,z) for y,z in ((.041,.133),(.101,.099),(.149,.067),
              (.174,.124),(.107,.174),(.066,.177))]
    panel("Fixed yellow Brembo caliper "+code,points,(-side*.065,0,0),mat["caliper"],parent=carrier,bevel=.007)
    for ident,finish,count in (("factory",mat["rim"],10),("mesh",mat["sport_rim"],7)):
        rim = group(f"rim_{ident}_{code}",hub)
        ring("Dark spoke barrel",rim,[(-.102,.224),(-.106,.243),(.099,.245),(.118,.249),
             (.123,.242),(.111,.235),(.069,.233),(-.092,.224)],finish)
        ring("Satin center lock cover",rim,[(.101,.007),(.104,.046),(.095,.065),(.081,.064),(.085,.006)],finish)
        for i in range(count):
            angle = i*math.tau/count
            if ident == "factory":
                corners = [(.053,-.167),(.053,.169),(.126,.102),(.236,.063),
                           (.239,.020),(.145,-.013),(.239,-.031),(.236,-.077),(.126,-.081)]
            else:
                corners = [(.051,-.213),(.052,.205),(.124,.116),(.237,.043),(.239,-.075),(.124,-.101)]
            blade = [(side*(.108-.018*(r-.05)/.19),r*math.cos(angle+a),r*math.sin(angle+a))
                     for r,a in corners]
            panel("Machined split spoke",blade,(-side*.033,0,0),finish,parent=rim,bevel=.004)


def consolidate(paint):
    groups = {}
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or obj.name == "chassis" or obj.name.startswith("wheelhouse_"):
            continue
        groups.setdefault((obj.parent,obj.data.materials[0]),[]).append(obj)
    for (parent,finish), objects in groups.items():
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            for mod in list(obj.modifiers):
                bpy.ops.object.modifier_apply(modifier=mod.name)
        if len(objects)>1:
            bpy.context.view_layer.objects.active = objects[0]
            bpy.ops.object.join()
            objects[0].name = f"{parent.name if parent else 'Subaru VA'} {finish.name}"
    bpy.ops.object.select_all(action="DESELECT")
    objects = [obj for obj in bpy.context.scene.objects
               if obj.type == "MESH" and paint in list(obj.data.materials)]
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=.012)
    bpy.ops.object.mode_set(mode="OBJECT")


def prepare():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    recipes = {
        "paint":("subaru_bodypaint",(.013,.072,.336),.48,.28),
        "black":("low sheen trim",(.021,.028,.034),.22,.31),
        "void":("air inlet depth",(.009,.013,.018),.08,.75),
        "graphite":("dark graphite trim",(.051,.056,.063),.51,.35),
        "seam":("stamped joint shade",(.021,.031,.047),.16,.60),
        "handle":("black stamped recess",(.017,.030,.050),.34,.41),
        "glass":("lightly smoked glass",(.046,.070,.103),.05,.17),
        "mirror":("silver mirror glass",(.19,.224,.252),.69,.20),
        "vent":("smoked polycarbonate window vent",(.116,.130,.153),.47,.40),
        "cabin":("graphite cabin fabric",(.020,.022,.028),.03,.86),
        "carbon":("satin carbon aero",(.033,.043,.053),.45,.32),
        "carbon_edge":("polished carbon edge",(.073,.089,.111),.46,.30),
        "liner":("wheel well liner",(.012,.017,.024),.08,.91),
        "tire":("sidewall rubber",(.016,.020,.023),.03,.76),
        "rim":("machined gunmetal wheel",(.150,.160,.172),.69,.27),
        "sport_rim":("alternate graphite rim",(.086,.090,.100),.65,.32),
        "rotor":("brake disc steel",(.206,.220,.242),.72,.49),
        "caliper":("gold yellow caliper",(.613,.349,.042),.38,.33),
        "chrome":("optic and badge polished metal",(.67,.707,.762),.82,.20),
        "lamp":("clear LED insert",(.685,.748,.815),.24,.24),
        "fog":("fog optic smoke",(.185,.222,.263),.22,.24),
        "optics":("headlamp graphite housing",(.046,.058,.068),.33,.23),
        "projector":("projector glass",(.19,.245,.313),.31,.16),
        "amber":("upper amber signal",(.71,.289,.067),.24,.35),
        "badge":("deep blue badge enamel",(.019,.046,.138),.44,.22),
        "red":("red anodized accent",(.51,.029,.028),.56,.31),
        "rear_red":("red molded tail lamp",(.49,.019,.027),.24,.30),
        "rear_dark":("rear lens internal red",(.281,.008,.015),.35,.32),
        "plate":("matte silver number plate",(.52,.56,.58),.17,.54),
    }
    mat = {name:material(*recipe) for name,recipe in recipes.items()}
    mat["glass"].blend_method = "BLEND"
    mat["glass"].node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = .52
    outer_shell(mat)
    greenhouse(mat)
    nose_details(mat)
    hood_lip_and_side(mat)
    tail_and_wing(mat)
    for axle in AXLES:
        for side,corner in ((-1,"L"),(1,"R")):
            assemble_wheel(axle,corner,side,mat)
    consolidate(mat["paint"])
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT),export_format="GLB",
                              export_apply=True,export_yup=True,export_animations=False)


if __name__ == "__main__":
    prepare()

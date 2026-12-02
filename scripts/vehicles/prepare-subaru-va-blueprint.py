"""Build the WRX STI VA from the factory four-view drawing and photo dimensions.

Blender +Y is the nose, +Z up. CAD stations control separate hood, flank,
greenhouse, deck, and bumper panels. No existing vehicle mesh is imported.
"""
from collections import defaultdict
from pathlib import Path
import math
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt, tessellate_polygon

sys.path.insert(0,str(Path(__file__).parent))
from wheel_geometry import lathe, material, mesh
from subaru_va_blueprint import (
    ARCH_FRONT, ARCH_REAR, AXLES, BELT, GROUND_Z, ORIGIN_X, PLAN_HALF,
    ROOF_RAIL, SCALE, SIDE_BOTTOM, SIDE_TOP, TIRE,
)

OUT = Path(__file__).resolve().parents[2]/"src/assets/vehicles2/subaru-va-rig.glb"
TRACKS = (.765,.770)
FRONT_JOIN = 138
REAR_JOIN = 897
BACKLIGHT_BASE = 858
COWL = 312


def curve(samples):
    """Cubic interpolation without overshooting measured station slopes."""
    slopes = [(b[1]-a[1])/(b[0]-a[0]) for a,b in zip(samples,samples[1:])]
    tangents = [slopes[0],*(2*a*b/(a+b) if a*b>0 else 0 for a,b in zip(slopes,slopes[1:])),slopes[-1]]
    def evaluate(x):
        if x <= samples[0][0]:
            return samples[0][1]
        if x >= samples[-1][0]:
            return samples[-1][1]
        for j,((ax,ay),(bx,by)) in enumerate(zip(samples,samples[1:])):
            if x <= bx:
                h = bx-ax
                t = (x-ax)/h
                m,n = tangents[j:j+2]
                return ((2*t**3-3*t*t+1)*ay+(t**3-2*t*t+t)*h*m
                        +(-2*t**3+3*t*t)*by+(t**3-t*t)*h*n)
    return evaluate


def mix(a,b,t):
    return a+(b-a)*t


def clamp(t):
    return min(1,max(0,t))


def slow(t):
    t = clamp(t)
    return t*t*(3-2*t)


def station(px):
    return (ORIGIN_X-px)/SCALE


def z_at(px):
    return (GROUND_Z-px)/SCALE


top = curve(SIDE_TOP)
low = curve(SIDE_BOTTOM)
width = curve(PLAN_HALF)
front_arch = curve(ARCH_FRONT)
rear_arch = curve(ARCH_REAR)
roof_rail = curve(ROOF_RAIL)

# The side silhouette already follows the windscreen above the rear of the
# hood. Trace the rear hood edge independently from the cowl line on the CAD.
BONNET_TRACE_START = 233
COWL_HEIGHT = z_at(129)
bonnet_center = curve([
    (BONNET_TRACE_START,z_at(top(BONNET_TRACE_START))),
    (256,.972),(285,.980),(COWL,COWL_HEIGHT),
])
cowl_drop = z_at(top(COWL))-COWL_HEIGHT

# The upper door shoulder and the transverse roof shoulder meet the side CAD
# below the silhouette. Hood and trunk heights use separate transverse crowns.
shoulder = curve([
    (FRONT_JOIN,.781),(173,.822),(234,.889),(288,.919),(COWL,.931),
    (365,.930),(470,.933),(570,.944),(679,.952),(774,.975),(838,1.015),
    (REAR_JOIN,1.015),
])
cab_waist = curve([(COWL,.694),(355,.738),(445,.761),(565,.774),(686,.777),(773,.758),
                   (BACKLIGHT_BASE,.696)])
low_arches = ((149,313,front_arch),(694,850,rear_arch))


def curve_points(points,count):
    """Subdivide outline edges to fit the same curved flange as the underlying panel."""
    return [tuple(mix(a,b,i/count) for a,b in zip(p,q))
            for p,q in zip(points,points[1:]+points[:1]) for i in range(count)]


def group(name,parent=None,location=(0,0,0)):
    obj = bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(obj)
    obj.parent,obj.location = parent,location
    return obj


def apply(obj,modifier):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def solid(name,contour,offset,finish,parent=None,bevel=0):
    offset = Vector(offset)
    points = [*contour,*(tuple(Vector(v)+offset) for v in contour)]
    size = len(contour)
    faces = [tuple(range(size)),tuple(range(2*size-1,size-1,-1))]
    faces.extend((i,(i+1)%size,(i+1)%size+size,i+size) for i in range(size))
    obj = mesh(name,parent,points,faces,finish)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(obj.data)
    bm.free()
    if bevel:
        mod = obj.modifiers.new("Edge roll","BEVEL")
        mod.width,mod.segments = bevel,2
        apply(obj,mod)
    return obj


def loft(name,rows,finish,outward):
    points = [point for row in rows for point in row]
    n = len(rows[0])
    faces = [(a,a+1,a+n+1,a+n) for u in range(len(rows)-1) for i in range(n-1) for a in (u*n+i,)]
    obj = mesh(name,None,points,faces,finish,True)
    normal = Vector(outward)
    for face in obj.data.polygons:
        if face.normal.dot(normal) < 0:
            face.flip()
    obj.data.update()
    return obj


def inside(loop,x,y):
    crossed = False
    for (a,b),(c,d) in zip(loop,loop[1:]+loop[:1]):
        if (b>y)!=(d>y) and x<a+(c-a)*(y-b)/(d-b):
            crossed = not crossed
    return crossed


def region_has(outlines,x,y):
    return inside(outlines[0],x,y) and not any(inside(loop,x,y) for loop in outlines[1:])


def projected(name,outlines,place,finish,normal,subdivide=2,uniform=False):
    shape = [[Vector((x,y,0)) for x,y in loop] for loop in outlines]
    if uniform:
        points = [Vector((x,y)) for loop in outlines for x,y in loop]
        edges = []
        first = 0
        for loop in outlines:
            edges.extend((first+i,first+(i+1)%len(loop)) for i in range(len(loop)))
            first += len(loop)
        points.extend(Vector((x*.043,y*.043)) for x in range(-20,21) for y in range(4,27)
                      if region_has(outlines,x*.043,y*.043))
        vert,_,tris,_,_,_ = delaunay_2d_cdt(points,edges,[],0,.00001)
        faces = [f for f in tris if len(f)==3 and region_has(outlines,
                 sum(vert[i].x for i in f)/3,sum(vert[i].y for i in f)/3)]
        obj = mesh(name,None,[(p.x,p.y,0) for p in vert],faces,finish)
    else:
        obj = mesh(name,None,[tuple(p) for loop in shape for p in loop],tessellate_polygon(shape),finish)
    if subdivide:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.subdivide_edges(bm,edges=list(bm.edges),cuts=subdivide,use_grid_fill=True)
        bm.to_mesh(obj.data)
        bm.free()
    normal = Vector(normal)
    for v in obj.data.vertices:
        x,y,_ = v.co
        v.co = place(x,y)
    obj.data.update()
    for face in obj.data.polygons:
        if face.normal.dot(normal)<0:
            face.flip()
        face.use_smooth = True
    obj.data.update()
    return obj


def line(name,points,finish,radius,parent=None):
    data = bpy.data.curves.new(name,"CURVE")
    data.dimensions,data.bevel_depth,data.bevel_resolution = "3D",radius,0
    data.use_fill_caps = True
    spline = data.splines.new("POLY")
    spline.points.add(len(points)-1)
    for item,point in zip(spline.points,points):
        item.co = (*point,1)
    data.materials.append(finish)
    obj = bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return obj


def oval(cx,cz,rx,rz,segs=22):
    return [(cx+rx*math.cos(i*math.tau/segs),cz+rz*math.sin(i*math.tau/segs)) for i in range(segs)]


def inset(outline,ratio):
    mx = sum(x for x,_ in outline)/len(outline)
    mz = sum(z for _,z in outline)/len(outline)
    return [(mix(mx,x,ratio),mix(mz,z,ratio)) for x,z in outline]


def mirrored(outline,side):
    return [(side*x,z) for x,z in outline]


def front_end(x,z):
    # Plan taper and the side view's setback at the upper and lower surfaces.
    t = abs(x)/.8975
    return (2.282-.408*t**4.35-.137*max(0,(z-.652)/.24)**1.54
            -.045*max(0,(.405-z)/.20)**2
            -.195*slow((t-.52)/.48)*slow((z-.57)/.25))


def rear_end(x,z):
    # The trunk crown and the lower valance both retreat ahead of the center
    # bumper line. The outside corner retracts further than the center.
    t = abs(x)/.8975
    return (-2.293+.220*t**4+.174*max(0,(z-.79)/.32)**1.42
            +.113*max(0,(.48-z)/.30)**1.87)


def end_place(front,x,z,offset=0):
    if front:
        return (x,front_end(x,z)+offset,z)
    return (x,rear_end(x,z)-offset,z)


def side_cut(px):
    base = z_at(low(px))
    opening = max((z_at(f(px)) for a,b,f in low_arches if a<=px<=b),default=base)
    return max(base,opening)


def flank_point(px,t,side):
    half = width(px)*.8975/185
    top_z = shoulder(px)
    bottom = side_cut(px)
    y = station(px)
    arch = slow((bottom-z_at(low(px)))/.275)
    center_swage = slow((px-302)/92)*(1-slow((px-725)/87))
    trim = curve([(0,mix(.891,.979,arch)),(.11,mix(.931,.999,arch)),
                  (.23,.966-.034*center_swage+.008*arch),(.43,.955-.033*center_swage),(.61,.983),
                  (.77,1),(.89,.992),(1,.930)])(t)
    x,z = side*trim*half,mix(bottom,top_z,t)
    if px<149:
        y = mix(y,front_end(x,z),slow((149-px)/(149-FRONT_JOIN)))
    if px>853:
        y = mix(y,rear_end(x,z),slow((px-853)/(REAR_JOIN-853)))
    return (x,y,z)


def top_edge(px,side):
    return flank_point(px,1,side)


def horizontal_patch(name,a,b,columns,point_at,finish):
    rows = [[point_at(px,t) for t in columns] for px in range(a,b,6)]
    rows.append([point_at(b,t) for t in columns])
    return loft(name,rows,finish,(0,0,1))


def bonnet(px,t):
    side = 1 if t>=0 else -1
    edge_x,edge_y,edge_z = top_edge(px,side)
    unit = abs(t)
    x = edge_x*unit
    leading = px-84*(1-slow((px-FRONT_JOIN)/95))
    center_z = bonnet_center(px) if px>BONNET_TRACE_START else z_at(top(leading))
    crown = (center_z-edge_z)*max(0,1-unit**2)
    creases = .016*slow((px-162)/50)*(1-slow((px-271)/45))
    crest = creases*math.exp(-((unit-.72)/.115)**2)
    z = edge_z+crown+crest
    y = mix(station(px),front_end(x,z),slow((222-px)/(222-FRONT_JOIN)))
    boundary = slow((222-px)/(222-FRONT_JOIN))*unit**2
    return (x,mix(y,edge_y,unit**6 if px>FRONT_JOIN else 0),z)

def deck(px,t):
    side = 1 if t>=0 else -1
    edge_x,edge_y,edge_z = top_edge(px,side)
    unit = abs(t)
    x = edge_x*unit
    z = edge_z+(z_at(top(px))-edge_z)*(1-unit**2)
    y = mix(station(px),rear_end(x,z),slow((px-853)/(REAR_JOIN-853)))
    return (x,y,z)


def painted_skin(mat):
    paint = mat["paint"]
    bands = (0,.075,.15,.25,.35,.45,.56,.67,.77,.84,.91,.96,1)
    pieces = []
    for side in (-1,1):
        for name,a,b in (("Front wing",FRONT_JOIN,319),("Front door",319,554),
                         ("Rear door",554,742),("Rear quarter",742,REAR_JOIN)):
            stations = sorted({a,b,*range(a,b,6),*(p for profile in (ARCH_FRONT,ARCH_REAR)
                                                   for p,z in profile if a<p<b)})
            shell = loft(f"{name} {side}",[[flank_point(p,t,side) for t in bands] for p in stations],
                         paint,(side,0,0))
            pieces.append(shell)
    top_ribs = (-1,-.89,-.77,-.65,-.54,-.40,-.22,0,.22,.40,.54,.65,.77,.89,1)

    pieces.append(horizontal_patch("Crowned bonnet",FRONT_JOIN,COWL,top_ribs,bonnet,paint))
    pieces.append(horizontal_patch("Trunk top and shoulders",BACKLIGHT_BASE,REAR_JOIN,top_ribs,deck,paint))

    shoulder_ribs = (0,.26,.56,.82,1)
    for side in (-1,1):
        def sill(px,t):
            x,y,z = top_edge(px,side)
            return (mix(x,side*cab_waist(px),t),y,z+(.015+.018*slow((px-322)/95))*t)
        pieces.append(horizontal_patch("Upper shoulder to window line",COWL,BACKLIGHT_BASE,shoulder_ribs,sill,paint))

    def outline_at(px,upper):
        right = [flank_point(px,t,1) for t in bands]
        roof = [upper(px,t) for t in reversed(top_ribs[1:-1])]
        contour = right+roof+[flank_point(px,t,-1) for t in reversed(bands)]
        return [(x,z) for x,_,z in contour]
    return pieces,outline_at(FRONT_JOIN,bonnet),outline_at(REAR_JOIN,deck)


UPPER_INTAKE = [(-.337,.712),(.337,.712),(.414,.665),(.373,.565),(.312,.501),
                (-.312,.501),(-.373,.565),(-.414,.665)]
LOWER_INTAKE = [(-.364,.422),(.364,.422),(.451,.286),(.429,.252),
                (-.429,.252),(-.451,.286)]
FRONT_FOG = [(.538,.472),(.686,.483),(.790,.474),(.823,.447),(.812,.349),
             (.775,.292),(.677,.276),(.622,.295),(.572,.358)]
FRONT_LAMP = [(.463,.608),(.488,.651),(.532,.686),(.604,.716),(.710,.745),
              (.782,.762),(.810,.756),(.827,.733),(.819,.703),(.790,.672),
              (.742,.648),(.692,.621),(.632,.600),(.564,.587),(.504,.586)]
TAIL_LAMP = [(.502,.806),(.521,.886),(.570,.950),(.658,.980),(.746,.998),
             (.797,.983),(.817,.943),(.817,.884),(.798,.837),(.746,.807),
             (.668,.786),(.570,.789)]
PLATE_HOLE = [(-.358,.968),(.358,.968),(.335,.934),(.274,.736),
              (-.274,.736),(-.335,.934)]
DIFFUSER_HOLE = [(-.715,.437),(-.571,.444),(0,.437),(.571,.444),(.715,.437),
                 (.734,.364),(.697,.294),(.540,.274),(0,.278),(-.540,.274),(-.697,.294)]


def roof_point(px,t):
    edge = cab_waist(px)
    x = mix(roof_rail(px)*.8975/185,edge,.57*max(0,abs(px-560)/302)**3)
    y = station(px)
    crown = .035*max(.16,1-.34*abs(px-539)/302)
    center = z_at(top(px))
    center -= cowl_drop*(1-slow((px-COWL)/(399-COWL)))
    edge_z = max(shoulder(px)+.033,center-crown)
    return (t*x,y+.037*(1-t*t)*(1-slow((px-316)/126))-.030*(1-t*t)*slow((px-735)/123),
            mix(edge_z,center,1-t*t))


def cabin(mat,body_only):
    paint,glass,seal = (mat[k] for k in ("paint","glass","seal"))
    panels = []
    strips = (-1,-.89,-.77,-.65,-.54,-.40,-.22,0,.22,.40,.54,.65,.77,.89,1)
    for name,p,neighbor in (("Continuous windshield cowl",COWL,bonnet),
                           ("Backlight lower deck flange",BACKLIGHT_BASE,deck)):
        rows = [[tuple(mix(a,b,t) for a,b in zip(neighbor(p,u),roof_point(p,u)))
                 for u in strips] for t in (0,.25,.50,.75,1)]
        panels.append(loft(name,rows,paint,(0,0,1)))

    def center_scrn(p,t,span):
        return roof_point(p,t*span(p))

    for label,a,b,spans in (("Windshield",COWL,454,((COWL,.960),(395,.955),(454,.889))),
                            ("Rear backlight",745,BACKLIGHT_BASE,((745,.887),(796,.936),
                                                                   (BACKLIGHT_BASE,.897)))):
        glass_width = curve(spans)
        if body_only:
            panels.append(horizontal_patch(label,a,b,strips,roof_point,paint))
            continue
        roof_side = (0,.26,.56,.81,1)
        glazing = horizontal_patch(label,a,b,strips,
                                   lambda p,t:center_scrn(p,t,glass_width),glass)
        edge = []
        for side in (-1,1):
            panels.append(horizontal_patch(label+" pillar",a,b,roof_side,
                                           lambda p,t:roof_point(p,side*mix(glass_width(p),1,t)),paint))
            edge = [roof_point(p,glass_width(p)*side) for p in [*range(a,b,6),b]]
            line(label+" side surround",edge,seal,.0048)
        for p in (a,b):
            line(label+" end surround",[roof_point(p,glass_width(p)*t) for t in strips],seal,.0045)
    panels.append(horizontal_patch("Central crowned roof",454,745,strips,roof_point,paint))

    def side_roof(p,t,side):
        tx,y1,z1 = roof_point(p,side)
        end_z = shoulder(p)+(.015+.018*slow((p-322)/95))
        arch = .012*math.sin(math.pi*t)
        return (mix(cab_waist(p)*side,tx,t)+side*arch,mix(station(p),y1,t),mix(end_z,z1,t))

    for sign in (-1,1):
        for label,p,neighbor in (("Windshield corner crease",COWL,bonnet),
                                 ("Backlight lower C-pillar",BACKLIGHT_BASE,deck)):
            outer = neighbor(p,sign)
            lower = side_roof(p,0,sign)
            upper = side_roof(p,1,sign)
            tip = Vector(lower)+(Vector(upper)-Vector(lower))*.20
            solid(label,[outer,lower,tuple(tip),upper],(0,-.008,0),paint,bevel=.001)

    belt_cuts = (
        [(326,.036),(342,.253),(373,.507),(408,.727),(446,.857),(487,.927),(538,.927),
         (548,.919),(548,.061),(471,.052),(394,.044)],
        [(567,.075),(568,.925),(615,.939),(662,.930),(704,.889),(736,.785),
         (723,.082),(650,.079)],
        [(746,.095),(761,.710),(780,.613),(797,.485),(811,.348),
         (822,.213),(823,.101),(791,.096)],
    )
    silhouette = [(COWL,0),(BACKLIGHT_BASE,0),(BACKLIGHT_BASE,1),(COWL,1)]
    for side in (-1,1):
        lookup = lambda p,t:side_roof(p,t,side)
        if body_only:
            panels.append(horizontal_patch("Side greenhouse",COWL,BACKLIGHT_BASE,(0,.2,.4,.6,.8,1),
                                           lookup,paint))
            continue
        # The side windows are physical openings in their frame and follow the
        # same curved surface as the independent glass sheets.
        quadrants = [curve_points(silhouette,58)]+[curve_points(loop,4) for loop in belt_cuts]
        panels.append(projected("Side window frame",quadrants,lookup,paint,(side,0,0),subdivide=1))
        for loop in belt_cuts:
            trace = curve_points(loop,4)
            projected("Smoked side glass",[trace],lookup,glass,(side,0,0),subdivide=3)
            rim = [lookup(p,t) for p,t in trace]
            line("Side window black surround",rim+[rim[0]],seal,.0044)
    if not body_only:
        for side in (-1,1):
            cx = side*.333
            shape = [(cx+x,y,z) for x,y,z in
                     ((-.205,-.239,.901),(.205,-.239,.901),(.204,-.332,1.128),
                      (.139,-.421,1.193),(.080,-.501,1.213),(.080,-.520,1.296),
                      (-.080,-.520,1.296),(-.080,-.501,1.213),(-.139,-.421,1.193),
                      (-.204,-.332,1.128))]
            solid("Bucket seat pad",shape,(0,.124,-.026),mat["interior"],bevel=.020)
        dash_front = roof_point(333,1)[2]-.044
        solid("Instrument panel",[(-.644,station(333),dash_front),(.644,station(333),dash_front),
              (.612,station(428),1.061),(-.612,station(428),1.061)],(0,0,-.18),mat["interior"],bevel=.025)
        solid("Rear materials tray",[(-.580,station(814),1.072),(.580,station(814),1.072),
              (.621,station(716),1.045),(-.621,station(716),1.045)],(0,0,-.12),mat["interior"],bevel=.019)
    return panels


def bumper_shell(mat,outlines,body_only):
    front,back = outlines
    paint = mat["paint"]
    ends = []
    # Each intake and optical opening is tessellated as part of the actual
    # bumper, so the adjacent painted surface has an explicit common boundary.
    for is_front,border,cuts in (
        (True,front,[UPPER_INTAKE,LOWER_INTAKE,FRONT_FOG,mirrored(FRONT_FOG,-1),
                     FRONT_LAMP,mirrored(FRONT_LAMP,-1)]),
        (False,back,[TAIL_LAMP,mirrored(TAIL_LAMP,-1),PLATE_HOLE,DIFFUSER_HOLE]),
    ):
        sign = 1 if is_front else -1
        contours = [curve_points(border,3)]
        if not body_only:
            contours.extend(curve_points(loop,4) for loop in cuts)
        ends.append(projected(("Front" if is_front else "Rear")+" independent bumper",
                              contours,lambda x,z:end_place(is_front,x,z),
                              paint,(0,sign,0),subdivide=0,uniform=True))
    return ends


def wheel_pairs(mat,body_only):
    for axle,(y,track) in enumerate(zip(AXLES,TRACKS)):
        for side,letter in ((1,"R"),(-1,"L")):
            corner = "FR"[axle]+letter
            carrier = group(f"wheel_carrier_{corner}",location=(side*track,y,TIRE))
            hub = group(f"hub_center_{corner}",carrier)
            lathe(f"tire_{corner}",hub,[(-.118,.245),(-.120,.285),(-.101,.310),(-.077,.324),
                (-.050,TIRE),(.055,TIRE),(.090,.321),(.108,.308),(.119,.279),
                (.116,.246),(.099,.236),(-.099,.236)],mat["tire"])
            if body_only:
                p = [(side*.117,r*math.cos(i*math.tau/36),r*math.sin(i*math.tau/36))
                     for i in range(36) for r in (.241,)]
                solid("Wheel envelope card",p,(-side*.215,0,0),mat["tire"],parent=hub)
                continue
            wheel_details(mat,carrier,hub,side,corner)


def join_paint(name,pieces):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in pieces:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    chassis = bpy.context.view_layer.objects.active
    chassis.name = name
    # Only coincident panel boundaries merge. Intentional flare/shut lines
    # retain their authored spacing and independent normal directions.
    bm = bmesh.new()
    bm.from_mesh(chassis.data)
    bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00020)
    bm.to_mesh(chassis.data)
    bm.free()
    return chassis


def export_uv(mat):
    bpy.ops.object.select_all(action="DESELECT")
    objs = [obj for obj in bpy.context.scene.objects if obj.type=="MESH" and mat in list(obj.data.materials)]
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(island_margin=.013)
    bpy.ops.object.mode_set(mode="OBJECT")


def palette(clay):
    colors = {
        "paint":("subaru_bodypaint",(.012,.077,.329),.43,.30),
        "glass":("Smoke and clear automotive glass",(.041,.060,.083),.12,.19),
        "seal":("Rubber window and panel seals",(.019,.023,.027),.15,.59),
        "interior":("Graphite interior trim",(.021,.027,.039),.02,.85),
        "tire":("Tire sidewalls",(.020,.025,.030),.05,.82),
        "liner":("Matte wheel well backing",(.013,.019,.027),.10,.88),
        "graphite":("Wheel spokes dark machined alloy",(.164,.176,.182),.72,.28),
        "sport":("Alternate anthracite rims",(.099,.108,.122),.70,.29),
        "steel":("Brushed reflector and metal fittings",(.52,.56,.62),.74,.26),
        "caliper":("Yellow brake calipers",(.70,.455,.047),.43,.34),
        "slat":("Grille slate honeycomb",(.060,.067,.077),.48,.46),
        "black":("Recess liner and intake depth",(.010,.015,.022),.18,.56),
        "carbon":("Satin carbon aero",(.033,.039,.047),.55,.31),
        "red":("Red STI accents",(.62,.021,.028),.34,.31),
        "tail":("Molded rear lamp acrylic",(.477,.018,.028),.22,.27),
        "smoked":("Smoked headlamp surround",(.034,.042,.054),.44,.27),
        "led":("Clear LED lightbar",(.72,.79,.84),.21,.23),
        "amber":("Retroreflective amber turn optic",(.78,.32,.060),.23,.31),
        "optic":("Projector glass and fog lenses",(.213,.288,.345),.29,.19),
        "white":("White numberplate ceramic",(.641,.669,.675),.14,.47),
        "blue":("Grille badge enamel",(.018,.051,.157),.45,.29),
    }
    if clay:
        colors["paint"] = ("Neutral sectional clay",(.41,.414,.421),.02,.59)
        colors["tire"] = ("Wheel envelope proxy",(.133,.144,.157),.05,.72)
    mat = {name:material(*values) for name,values in colors.items()}
    glass = mat["glass"]
    glass.blend_method = "BLEND"
    glass.node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value = .74
    return mat


def bumper_details(mat):
    dark,metal = mat["black"],mat["steel"]

    def face(name,outline,finish,depth=0,front=True):
        return projected(name,[curve_points(outline,3)],lambda x,z:end_place(front,x,z,depth),
                         finish,(0,1 if front else -1,0),subdivide=1)

    def trace(name,outline,finish,depth=0,r=.004,front=True,closed=False):
        points = [end_place(front,x,z,depth) for x,z in outline]
        line(name,points+[points[0]] if closed else points,finish,r)

    def well(name,outer,depth,wall,rear,front=True):
        inner = inset(outer,.969)
        a,b = curve_points(outer,4),curve_points(inner,4)
        verts = [end_place(front,x,z) for x,z in a]+[end_place(front,x,z,-depth) for x,z in b]
        n = len(a)
        faces = [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        mesh(name+" cut edge",None,verts,faces,wall,True)
        face(name+" recessed floor",inner,rear,-depth,front)
        return inner

    def honey(name,border,depth):
        verts,faces = [],[]
        pitch = .022
        for row in range(25):
            for col in range(-16,17):
                x = col*1.5*pitch
                z = .255+row*pitch*math.sqrt(3)+(col%2)*pitch*.87
                ring = oval(x,z,pitch,pitch,6)
                if not all(inside(border,a,b) for a,b in ring):
                    continue
                start = len(verts)
                verts += [end_place(True,a,b,depth) for a,b in ring+inset(ring,.849)]
                faces += [(start+i,start+(i+1)%6,start+(i+1)%6+6,start+i+6) for i in range(6)]
        mesh(name,None,verts,faces,mat["slat"])

    top_grille = well("Swept hexagonal radiator intake",UPPER_INTAKE,.045,mat["smoked"],dark)
    trace("Satin silver grille surround",curve_points(UPPER_INTAKE,5),mat["slat"],.001,.0075,closed=True)
    red = [(-.395,.647),(-.367,.557),(-.311,.511),(0,.509),(.311,.511),(.367,.557),(.395,.647)]
    trace("Scarlet grille accent",curve_points(red,4)[:-4],mat["red"],.002,.004)
    honey("Black honeycomb front grille",top_grille,-.040)
    lower_grille = well("Lower intercooled intake",LOWER_INTAKE,.066,mat["smoked"],dark)
    honey("Lower wire grate",lower_grille,-.062)
    face("Grille oval chrome mount",oval(0,.622,.045,.022),metal,-.025)
    face("Subaru blue badge",oval(0,.622,.037,.016),mat["blue"],-.019)
    for x,z,r in ((-.016,.622,.011),(.009,.628,.004),(.022,.625,.004),
                  (.012,.620,.003),(.019,.616,.003),(.005,.616,.003)):
        trace("Badge inset star",[(x-r,z),(x,z+.004),(x+r,z),(x,z-.004),(x-r,z)],mat["led"],-.017,.0012)

    for sign in (-1,1):
        fog = mirrored(FRONT_FOG,sign)
        well("Deep outer fog pocket",fog,.044,mat["smoked"],dark)
        trace("Roll around fog pocket",curve_points(fog,3),mat["carbon"],.003,.003,closed=True)
        for x,z,rx,rz in ((.733,.341,.052,.045),(.673,.380,.032,.015)):
            a = oval(x*sign,z,rx,rz)
            face("Fog bright reflector cup",a,metal,-.027)
            face("Fog optical lens",inset(a,.77),mat["optic"],-.024)
            trace("Fog upper reflector line",curve_points(a,2)[:10],mat["led"],-.024,.002)
        path = mirrored([(.559,.456),(.644,.461),(.674,.444),(.613,.368),(.588,.362)],sign)
        face("Fog pocket diagonal bridge",path,mat["smoked"],-.017)

        h = mirrored(FRONT_LAMP,sign)
        well("Swept headlight shell",h,.016,mat["seal"],mat["smoked"])
        trace("Clear headlamp optical contour",curve_points(h,4),mat["smoked"],.002,.004,closed=True)
        amber = mirrored([(.759,.750),(.784,.756),(.806,.746),(.813,.727),(.793,.713),(.767,.724)],sign)
        face("Amber reflector insert",amber,mat["amber"],-.007)
        c = mirrored([(.691,.713),(.733,.728),(.757,.721),(.771,.701),(.759,.673),
                       (.741,.653),(.701,.642),(.660,.635)],sign)
        trace("C-shaped light guide",curve_points(c,4)[:-4],mat["led"],-.006,.0074)
        p = oval(.703*sign,.674,.046,.034)
        face("Main polished projector rim",p,metal,-.009)
        face("Curved main headlamp projector",inset(p,.78),mat["optic"],-.005)
        for i in range(5):
            x = .502+i*.025
            trace("Angled inner lamp plate",mirrored([(x,.603),(x-.012,.640+i*.009)],sign),
                  mat["led"],-.004,.0038)

        h = mirrored(TAIL_LAMP,sign)
        well("Rear cutout and red optic",h,.012,mat["seal"],mat["tail"],False)
        trace("Rear light dark seal",curve_points(h,3),mat["seal"],.001,.0035,False,True)
        r = mirrored([(.532,.840),(.568,.881),(.652,.911),(.716,.940),(.790,.958),
                      (.805,.937),(.803,.910),(.760,.886),(.678,.865),(.594,.841)],sign)
        face("Clear rear turn-and-reverse band",r,mat["led"],-.007,False)
        for x,z in ((.626,.837),(.741,.846)):
            ring = oval(x*sign,z,.036,.025)
            face("Rear reflectors beneath the cover",ring,mat["tail"],-.004,False)

    plate = [(-.262,.447),(.263,.447),(.251,.347),(-.252,.347)]
    face("Front number plate inset",plate,dark,-.023)
    face("Front number plate face",inset(plate,.92),mat["white"],-.020)
    tow = [(.474,.410),(.493,.414),(.508,.399),(.506,.378),(.490,.365),
           (.469,.370),(.459,.390),(.474,.410)]
    trace("Red screw-in tow hook",tow,mat["red"],.031,.0078)
    face("Tow hook body mount",oval(.477,.396,.021,.022),dark,.008)

    well("Stamped rear plate pocket",PLATE_HOLE,.056,mat["paint"],mat["smoked"],False)
    pocket_handle = [(-.249,.947),(-.183,.953),(0,.955),(.183,.953),(.249,.947)]
    trace("Recessed trunk handle strip",pocket_handle,mat["seal"],-.031,.0055,False)
    rear_plate = [(-.232,.894),(.232,.894),(.212,.789),(-.212,.789)]
    face("Rear number plate gasket",rear_plate,mat["seal"],-.041,False)
    face("Rear number plate",inset(rear_plate,.915),mat["white"],-.036,False)
    face("Rear hatch chrome mark",oval(0,1.016,.043,.020),metal,.004,False)
    face("Rear hatch enamel mark",oval(0,1.016,.034,.014),mat["blue"],.006,False)
    diffuser = well("Rear inset extractor channel",DIFFUSER_HOLE,.026,mat["carbon"],dark,False)
    face("Rear diffuser satin panel",inset(diffuser,.975),mat["carbon"],-.019,False)
    trunk = [(-.542,.982),(-.508,.878),(-.464,.759),(-.438,.688),(-.308,.670),(0,.658),
             (.308,.670),(.438,.688),(.464,.759),(.508,.878),(.542,.982)]
    trace("Deck lid shut line",curve_points(trunk,3)[:-3],mat["seal"],.002,.0017,False)
    face("Central diffuser rear light",[(-.038,.374),(.036,.374),(.036,.327),(-.038,.327)],
         mat["red"],.004,False)
    for sign in (-1,1):
        for x in (.475,.571):
            tube = oval(x*sign,.305,.043,.041,26)
            rim = [(a,rear_end(a,b)-.051,b) for a,b in tube]
            line("Polished quad exhaust edge",rim+[rim[0]],metal,.005)
            solid("Black exhaust tube depth",rim,(0,.151,0),dark,bevel=.004)
        for x in (.200,.316,.383):
            x *= sign
            pts = [(x-.008,-2.163,.298),(x+.008,-2.163,.298),
                   (x+.008,-2.317,.275),(x-.008,-2.317,.275)]
            solid("Rear valance fin",pts,(0,0,.063),mat["carbon"],bevel=.003)


def dress_exterior(mat):
    paint,seal,carbon = (mat[k] for k in ("paint","seal","carbon"))
    def hood_station(px,x,lift):
        edge,_,_ = top_edge(px,1)
        p,y,z = bonnet(px,x/edge)
        return (p,y,z+lift)
    rows = []
    for p,w,rise in ((177,.334,.064),(197,.334,.068),(219,.321,.046),
                      (243,.297,.022),(264,.268,.003)):
        rows.append([hood_station(p,w*t,rise*(1-t*t)**.52-.003)
                     for t in (-1,-.94,-.77,-.56,0,.56,.77,.94,1)])
    loft("Molded bonnet air scoop",rows,paint,(0,0,1))
    opening = [hood_station(176,x,r) for x,r in ((-.304,.008),(-.282,.044),(-.213,.054),(-.12,.059),
              (.12,.059),(.213,.054),(.282,.044),(.304,.008))]
    solid("Dark inset bonnet scoop aperture",opening,(0,-.074,0),mat["black"],bevel=.004)
    line("Front scoop lower rim",[hood_station(176,x,.007) for x in (-.318,-.23,-.13,0,.13,.23,.318)],paint,.005)

    xs = (-.854,-.786,-.697,-.521,-.297,0,.297,.521,.697,.786,.854)
    for label,z,extend in (("Main front carbon lip",.192,.048),("Stepped lower splitter",.161,.081)):
        edge = [(x,front_end(x,.247)+extend,z+.021*(abs(x)/.85)**2) for x in xs]
        back = [(x,y-.182,a+.007) for x,y,a in edge[::-1]]
        solid(label,edge+back,(0,0,-.022),carbon,bevel=.008)
        line(label+" polished front edge",edge,mat["slat"],.0023)

    for sign in (-1,1):
        for p,end in ((319,554),(554,742)):
            for station_px in (p,end):
                pts = [flank_point(station_px,t,sign) for t in (0,.12,.26,.41,.58,.75,.9,1)]
                line("Stamped door gap",[(x+sign*.0008,y,z) for x,y,z in pts],seal,.0014)
        for p in (509,703):
            contour = oval(p,.888,12.7,.024,18)
            position = [flank_point(b,t,sign) for b,t in contour]
            solid("Inset door handle shadow",position,(-sign*.010,0,0),seal,bevel=.002)
            grip = [flank_point(b,t,sign) for b,t in oval(p,.890,10.4,.011,14)]
            solid("Stamped blue door handle",[(x+sign*.006,y,z) for x,y,z in grip],
                  (-sign*.014,0,0),paint,bevel=.002)
        sill = []
        for p in (325,345,391,465,545,610,670,686):
            x,y,z = flank_point(p,.015,sign)
            sill.append((x+sign*.021,y,z-.015))
        solid("Swept satin rocker lip",sill+[(x-sign*.063,y,z+.004) for x,y,z in sill[::-1]],
              (0,0,-.018),carbon,bevel=.005)
        x,y,z = flank_point(323,1,sign)
        shell = [(sign*a,y+.012,b) for a,b in
                 ((.808,z+.016),(.823,z+.082),(.867,z+.115),(.956,z+.119),
                  (.997,z+.103),(1.028,z+.075),(1.018,z+.038),(.971,z+.010),
                  (.875,z+.001))]
        solid("Black door mirror housing",shell,(0,-.123,0),carbon,bevel=.014)
        center_x,center_z = .921*sign,z+.062
        glass = [(mix(center_x,a,.890),b-.128,mix(center_z,c,.81)) for a,b,c in shell]
        solid("Mirror glass",glass,(0,.009,0),mat["steel"],bevel=.004)
        solid("Door mirror stem",[(x,y,z+.006),(sign*.874,y,z+.028),
              (sign*.871,y-.058,z+.024),(x,y-.062,z+.002)],(0,0,-.018),seal,bevel=.006)

    wing = group("rear wing")
    def rake(points):
        return [(x,y-.041*max(0,(z-1.10)/.36),1.10+(z-1.10)*.80) for x,y,z in points]
    blade = [(-.754,-2.081,1.452),(-.725,-1.880,1.434),(-.53,-1.834,1.435),(0,-1.824,1.442),
             (.53,-1.834,1.435),(.725,-1.880,1.434),(.754,-2.081,1.452),(.53,-2.102,1.457),
             (0,-2.117,1.461),(-.53,-2.102,1.457)]
    solid("Gently crowned rear wing airfoil",rake(blade),(0,0,-.034),paint,wing,.012)
    for sign in (-1,1):
        pad = [(sign*x,y,z) for x,y,z in ((.653,-2.099,1.097),(.683,-2.131,1.146),
               (.732,-2.087,1.285),(.744,-2.053,1.444),(.714,-1.897,1.448),
               (.662,-1.913,1.385),(.614,-1.946,1.267),(.610,-1.922,1.129))]
        solid("Tapered rear wing stanchion",rake(pad),(-sign*.057,0,0),paint,wing,.015)
        base = [(sign*x,y,z) for x,y,z in ((.609,-2.094,1.098),(.659,-2.119,1.090),
                 (.677,-1.930,1.102),(.601,-1.916,1.112))]
        solid("Spoiler foot on trunk shoulder",base,(0,0,-.027),paint,wing,.009)


def wheel_details(mat,carrier,hub,side,corner):
    lathe("Ventilated rotor "+corner,hub,[(side*x,r) for x,r in
          ((.023,.040),(.022,.168),(.048,.168),(.048,.040))],mat["steel"])
    caliper = [(side*.076,y,z) for y,z in
               ((.041,.117),(.100,.081),(.161,.068),(.186,.108),(.132,.162),(.075,.180))]
    solid("Stationary brake caliper",caliper,(-side*.062,0,0),mat["caliper"],carrier,.008)
    for variant,finish,spokes in (("factory",mat["graphite"],10),("mesh",mat["sport"],8)):
        rim = group(f"rim_{variant}_{corner}",hub)
        for name,profile in (("Barrel",((-.112,.218),(-.107,.249),(.102,.247),(.120,.242),
                 (.121,.235),(.111,.224),(.076,.224),(-.073,.219))),
                ("Hub cap",((.087,.012),(.087,.070),(.112,.062),(.118,.040),(.118,.006)))):
            lathe(name,rim,[(side*x,r) for x,r in profile],finish)
        for i in range(spokes):
            a = math.tau*i/spokes
            branch = ((.051,-.150),(.055,.170),(.13,.091),(.233,.065),(.238,.015),
                      (.155,-.008),(.236,-.038),(.236,-.092),(.118,-.075))
            pts = [(side*(.111-(r-.055)*.14),r*math.cos(a+d),r*math.sin(a+d)) for r,d in branch]
            solid("Split tapered alloy spoke",pts,(-side*.030,0,0),finish,rim,.0034)


def fit_liners(mat):
    for i,(y,track) in enumerate(zip(AXLES,TRACKS)):
        r = (.424,.382)[i]
        for side,letter in ((-1,"L"),(1,"R")):
            corner = "FR"[i]+letter
            rows = [[(side*x,y+radius*math.sin(a),TIRE+radius*math.cos(a))
                     for a in (math.radians(index*5) for index in range(-22,23))]
                    for x,radius in ((.454,r+.009),(track-.046,r+.006),(.877,r))]
            loft(f"wheelhouse_{corner}",rows,mat["liner"],(side,0,0))
            wall = [(side*.439,y+r*math.sin(a),TIRE+r*math.cos(a))
                    for a in (math.radians(k*5) for k in range(-23,24))]
            solid("Inner wheel tub backing",wall,(-side*.020,0,0),mat["liner"])


def merge_material_parts():
    batches = defaultdict(list)
    for obj in bpy.context.scene.objects:
        if obj.type!="MESH" or obj.name=="chassis" or obj.name.startswith(("wheelhouse_","tire_")):
            continue
        batches[obj.parent,obj.data.materials[0]].append(obj)
    for (parent,mat),batch in batches.items():
        if len(batch)<2:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in batch:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = batch[0]
        bpy.ops.object.join()
        batch[0].name = f"{parent.name if parent else 'Subaru VA'} {mat.name}"


def prepare():
    args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    body_only = "--shell-output" in args
    target = Path(args[args.index("--shell-output")+1]) if body_only else OUT
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = palette(body_only)
    objects,front,back = painted_skin(mat)
    objects.extend(cabin(mat,body_only))
    objects.extend(bumper_shell(mat,(front,back),body_only))
    join_paint("chassis",objects)
    if not body_only:
        bumper_details(mat)
        dress_exterior(mat)
    wheel_pairs(mat,body_only)
    if not body_only:
        fit_liners(mat)
        merge_material_parts()
        export_uv(mat["paint"])
    bpy.ops.export_scene.gltf(filepath=str(target),export_format="GLB",
                              export_apply=True,export_yup=True,export_animations=False)


if __name__ == "__main__":
    prepare()

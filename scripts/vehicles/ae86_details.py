"""AE86 hardware, cabin and original procedural lens / badge artwork."""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from mathutils import Vector

from ae86_body import (AXLES, SIDES, TIRE_RADIUS, arch, cabin_edge, flank, hood, lerp,
                       plan_uv, rail, screen, side_uv, steps, texture, waist)
from wheel_geometry import material


# Pixel rectangles on the packed hardware sheet, top left origin.
TILES = {
    "plate": (8,8,388,200), "trueno": (400,8,674,70), "apex": (400,82,674,132),
    "toyota": (400,144,632,194), "grille": (692,8,1008,86),
    "stop": (8,216,484,306), "red": (8,320,216,420), "reverse": (230,320,380,420),
    "amber": (396,320,556,420), "side": (8,434,260,504), "fog": (572,354,814,504),
    "beam": (572,156,832,340), "marker": (840,156,1016,226),
    "sprinter": (282,442,556,501), "dial": (844,248,1016,420),
}


def hardware_sheet():
    atlas = Image.new("RGB",(1024,512),"#12141b")
    draw = ImageDraw.Draw(atlas)
    fonts = Path("/usr/share/fonts/truetype/dejavu")
    def label(box, word, size, color, italic=False, border=0):
        name = "DejaVuSansCondensed-Bold" + ("Oblique" if italic else "") + ".ttf"
        font = ImageFont.truetype(str(fonts / name),size)
        x,y,r,b = box
        draw.text(((x+r)/2,(y+b)/2), word, font=font, anchor="mm", fill=color,
                  stroke_width=border, stroke_fill="#12151c")

    plate = TILES["plate"]
    draw.rectangle(plate, fill="#ecede1", outline="#9c9d8f", width=4)
    green = "#164232"
    jp = "/usr/share/fonts/truetype/fonts-japanese-gothic.ttf"
    if Path(jp).exists():
        draw.text((172,49),"群馬",font=ImageFont.truetype(jp,45),anchor="mm",fill=green)
        draw.text((44,127),"は",font=ImageFont.truetype(jp,46),anchor="mm",fill=green)
    else:
        label((92,25,220,65),"GUNMA",32,green)
    label((219,21,294,66),"55",45,green)
    label((64,62,384,182),"86-03",103,green)
    for x in (65,331):
        draw.ellipse((x-8,34,x+8,50),fill="#8d918f",outline="#414c46",width=2)
        draw.line((x-4,38,x+3,44),fill="#303737",width=2)
    for k,word,size in (("trueno","TRUENO",53),("apex","APEX  TWIN CAM 16",25),
                        ("toyota","T O Y O T A",33),("grille","TRUENO",59),
                        ("sprinter","S P R I N T E R",31)):
        label(TILES[k],word,size,"#eeeae1" if k != "sprinter" else "#aa4b48",
              k in ("apex","sprinter"))
    # Fluted diffusers, chromed facets, reflector hot spots and a rubber edge.
    for key, base, bright in [
            ("beam",(111,122,135),(255,253,222)), ("fog",(139,74,7),(255,227,71)),
            ("stop",(122,4,13),(255,39,34)), ("red",(80,4,12),(222,19,24)),
            ("amber",(140,43,5),(255,154,29)), ("marker",(134,39,6),(255,136,18)),
            ("side",(131,43,9),(255,146,34)), ("reverse",(75,80,86),(211,208,186))]:
        l,t,r,b = TILES[key]
        for j in range(b-t+1):
            y = j/(b-t)
            light = (.29+.44*math.sin(math.pi*y)+.115*math.cos(j*1.16)
                     +.14*math.cos(y*math.tau*1.95))
            col = tuple(round(lerp(lo,hi,light)) for lo,hi in zip(base,bright))
            draw.line((l,j+t,r,j+t),fill=col)
        for i in range(l+5,r-3,8):
            draw.line((i,t,i,b),fill=tuple(int(c*.83) for c in bright),width=2)
            draw.line((i+2,t,i+2,b),fill=base)
        if key in ("beam","fog"):
            for inset in (7,11,15):
                draw.rounded_rectangle((l+inset,t+inset,r-inset,b-inset),radius=29,
                                       outline=bright,width=2)
            draw.ellipse((l+74,t+42,r-74,b-42),outline=bright,width=3)
            draw.line((l+18,t+26,r-18,t+26),fill=bright,width=6)
        draw.rectangle((l,t,r,b),outline=base,width=5)
        draw.line((l+6,t+6,r-6,t+6),fill=bright,width=3)
    for i in range(25):
        a = i * math.pi/16 - .75*math.pi
        draw.line([(930+r*math.sin(a),334-r*math.cos(a)) for r in (55,68)],
                  fill="#fcb279" if i < 21 else "#e63418",width=4)
    draw.line((930,334,889,324),fill="#ff5212",width=6)
    return atlas


def corners(w, h, cut):
    x,y = w/2,h/2
    if not cut:
        return [(-x,-y),(x,-y),(x,y),(-x,y)]
    return [(-x+cut,-y),(x-cut,-y),(x,-y+cut),(x,y-cut),
            (x-cut,y),(-x+cut,y),(-x,y-cut),(-x,-y+cut)]


def plaque(part, place, w, h, depth, cut=0., tile=None, bevel=0.):
    """Small inset/outset casting. The supplied point lies on its face."""
    def row(d, inset=0):
        return [place(x,y,d) for x,y in corners(w-2*inset,h-2*inset,cut)]
    rows = [row(-depth)]
    if bevel:
        rows.append(row(-bevel))
    face = row(0,bevel)
    rows.append(face)
    if not tile:
        part.solid(rows)
        return
    l,t,r,b = TILES[tile]
    part.ids.clear()
    part.skin(rows,(.997,.97),True)
    part.face(rows[0],(.997,.97))
    part.face(face, [((lerp(l+1,r-1,.5+x/w))/1024,(lerp(t+1,b-1,.5-y/h))/512)
                     for x,y in corners(w-2*bevel,h-2*bevel,cut)])


def endface(x,y,z, slope=0, tilt=0):
    # Local +u reads left-to-right when the viewer faces this end of the car.
    sign = 1 if z>0 else -1
    return lambda u,v,d: (x+sign*u,y+v,z+sign*(d-tilt*v-slope*(abs(x+sign*u)-abs(x))))


def tube(part, points, radius, sides=6):
    """Capped sweep with parallel-transported sections."""
    path = [Vector(p) for p in points]
    rings = []
    normal = None
    for i,p in enumerate(path):
        axis = (path[min(len(path)-1,i+1)] - path[max(i-1,0)]).normalized()
        if normal is None:
            normal = axis.orthogonal()
        lateral = axis.cross(normal).normalized()
        normal = lateral.cross(axis)
        rings.append([p+radius*(normal*math.cos(a)+lateral*math.sin(a))
                      for a in steps(0, math.tau, sides)[:-1]])
    part.solid(rings)


def rear(car):
    tail = car.part("hatch_panel")
    frame = car.part("tail_panel", "polymer")
    dark = car.part("tail_lamp_gaskets", "seal")
    lens = car.part("tail_lenses", "lens")
    badges = car.part("hatch_badges_and_plate", "lens")
    chrome = car.part("brightwork","alloy")
    # Folded lip below the glass and stamped outer liftgate. The flange
    # stays behind the lamps if the bumper separates.
    sections = []
    for x in steps(-.735,.735,20):
        t = abs(x)/.735
        sections.append([(x,h-.023*t**3,z-.026*t**4) for h,z in [
            (.726,1.955),(.718,2.016),(.748,2.021),(.825,1.99),(.862,1.949),
            (.883,1.888),(.888,1.849),(.822,1.807)]])
    tail.solid(sections)
    frame.solid([[(x,y,z-.029*(x/.756)**4) for y,z in [
        (.503,1.93),(.508,2.009),(.525,2.028),(.55,2.031),(.726,2.027),
        (.736,2.016),(.735,1.96)]] for x in steps(-.756,.756,20)])
    plaque(dark,endface(0,.622,2.036),.563,.213,.041,.016,bevel=.004)
    plaque(badges,endface(0,.618,2.049),.33,.165,.016,.006,"plate")
    plaque(frame,endface(0,.719,2.058),.56,.046,.039,.005,bevel=.006)
    plaque(badges,endface(0,.717,2.060),.168,.034,.003,0,"toyota")
    plaque(badges,endface(-.523,.78,2.006,.082,.40),.252,.044,.012,.003,"apex")
    plaque(badges,endface(.537,.787,2.003,.083,.40),.208,.049,.012,.003,"trueno")
    plaque(chrome,endface(0,.83,1.995,0,.4),.033,.033,.016,.009,bevel=.003)
    plaque(dark,endface(0,.83,1.998,0,.4),.004,.016,.006)
    for sign in SIDES:
        plaque(frame,endface(sign*.207,.621,2.067),.058,.074,.04,.008,bevel=.009)
        # A two-storey zenki lens with reverse light between the lower cells.
        def lamp(x,y,d=0):
            return endface(sign*x,y,2.043+d-(x-.473)*.048,.048)
        plaque(dark,lamp(.514,.63,-.007),.478,.197,.082,.013,bevel=.006)
        plaque(lens,lamp(.473,.661),.367,.059,.012,.005,"stop")
        for x,w,k in ((.354,.128,"red"),(.471,.092,"reverse"),(.589,.129,"red")):
            plaque(lens,lamp(x,.591),w,.074,.012,.006,k)
        plaque(lens,lamp(.702,.623,-.004),.084,.13,.025,.006,"amber")
        plaque(badges,lamp(.49,.709,-.003),.219,.032,.006,0,"sprinter")
        # Carry the indicators around the quarter in three separate facets.
        path = [(.735,2.012),(.772,1.996),(.786,1.961),(.794,1.87)]
        dark.solid([[(sign*(x+d),y,z+d) for d,y in
                     ((-.042,.534),(.001,.543),(.001,.715),(-.038,.716))] for x,z in path])
        for (x,z),(q,p) in zip(path,path[1:]):
            dx,dz = q-x,p-z
            length = math.hypot(dx,dz)
            def corner(u,v,d):
                return (sign*((x+q)/2 + (u*dx-(d+.007)*dz)/length),
                        .623+v,(z+p)/2 + (u*dz+(d+.007)*dx)/length)
            plaque(lens,corner,length+.002,.129,.025,0,"amber")

    # Short hatch lip with turned-down end caps. Runtime removes this
    # independent part on heavy damage.
    wing = car.part("hatch_spoiler")
    wing.solid([[(x,h-.034*(x/.755)**6,z-.048*(x/.755)**4) for h,z in
                 ((.857,1.876),(.862,1.95),(.904,2.02),(.919,2.025),
                  (.926,2.011),(.90,1.913),(.881,1.852))] for x in steps(-.755,.755,18)])
    # Rolled stainless outlet, recessed carbon-black end and a transverse can.
    tube(chrome,[(-.527,.157,1.705),(-.527,.157,1.94)],.074,14)
    tube(chrome,[(-.527,.157,1.926),(-.527,.157,2.073),(-.527,.157,2.081)],.047,18)
    tube(dark,[(-.527,.157,2.079),(-.527,.157,2.084)],.040,18)


def front(car):
    scoops = car.part("pop_up_housings","polymer")
    lids = car.part("headlamp_covers")
    bright = car.part("headlamp_retainers","alloy")
    seal = car.part("radiator_and_bezels","seal")
    inlet = car.part("front_bumper_inlets","black")
    slats = car.part("front_bumper_grille","polymer")
    lights = car.part("headlamp_lenses","lens")
    markers = car.part("front_bumper_lenses","lens")

    # Raised rectangular lamps in pivoting wedges, painted lids and silver rims.
    for sign in SIDES:
        x = sign*.55
        scoops.solid([[(x+dx,y,z) for z,y in [
            (-1.991,.565),(-1.997,.631),(-1.993,.815),(-1.953,.825),
            (-1.796,.774),(-1.67,.692),(-1.70,.652)]]
            for dx in (-.127,-.12,0,.12,.127)])
        lids.solid([[(x+dx,y-.009*(dx/.132)**4,z) for z,y in [
            (-2.003,.813),(-2.005,.831),(-1.985,.836),(-1.936,.830),
            (-1.77,.776),(-1.655,.706),(-1.66,.692),(-1.84,.77)]]
            for dx in (-.132,-.122,-.056,.056,.122,.132)], plan_uv)
        plaque(seal,endface(x,.73,-1.999),.23,.163,.024,.016,bevel=.004)
        plaque(bright,endface(x,.732,-2.003),.192,.134,.014,.017,bevel=.004)
        plaque(lights,endface(x,.732,-2.006),.175,.119,.01,.016,"beam")
        # Small side repeaters follow the taper toward the front of the fender.
        def repeater(u,v,d):
            return sign*(.785+.23*u+d), .571+v, -1.881+u
        plaque(seal,repeater,.203,.082,.043,.009)
        plaque(lights,lambda u,v,d:repeater(u,v,d+.004),.182,.059,.009,.005,"side")

    # Top grille sits below the return of the hood. The lower intake and
    # number plate belong to the bumper and detach with it.
    plaque(seal,endface(0,.576,-1.999),.855,.114,.035,.01)
    for h in (.535,.565,.598):
        plaque(scoops,endface(0,h,-2.01),.842,.012,.02)
    for x in steps(-.37,.37,7):
        plaque(scoops,endface(x,.569,-2.003),.011,.088,.015)
    plaque(lids,endface(0,.635,-1.998),.837,.04,.034,.007,bevel=.006)
    # Center of the front bumper sets the fore-aft extent of the GLB.
    def lower(x,h,z=2.099):
        return endface(x,h,-z+.052*x*x, .103*abs(x))
    plaque(inlet,lower(0,.429,2.098),.881,.096,.046,.006)
    for x in steps(-.406,.406,10):
        plaque(slats,endface(x,.429,-2.099),.011,.087,.019)
    plaque(markers,lower(0,.429,2.1),.201,.053,.012,.003,"grille")
    plaque(inlet,lower(0,.233,2.065),1.121,.122,.065,.016)
    plaque(slats,lower(0,.235,2.077),1.09,.012,.026)
    plaque(slats,endface(0,.244,-2.094,0,.0),.358,.179,.063,.01,bevel=.006)
    plaque(markers,endface(0,.244,-2.098),.33,.165,.009,.008,"plate")
    for sign in SIDES:
        x = sign*.546
        plaque(inlet,lower(x,.429,2.098),.212,.09,.019,.005)
        plaque(markers,lower(x,.429),.19,.07,.008,.006,"marker")
        x = sign*.46
        plaque(slats,endface(x,.231,-2.094),.18,.117,.075,.015,bevel=.009)
        plaque(markers,endface(x,.231,-2.099),.157,.092,.01,.011,"fog")


def flanks(car):
    gaps = car.part("panel_lines","seal")
    cladding = car.part("rockers_and_mouldings","polymer")
    arches = car.part("rolled_arch_returns")
    handles = car.part("door_hardware","polymer")
    chrome = car.part("brightwork","alloy")
    mirrors = car.part("mirrors","polymer")
    for s in SIDES:
        def point(z,h,d=0):
            return s*(flank(z,h)+d),h,z

        # Raised molding segments flow into each bumper. The deep section of
        # the rocker terminates at the sill joint a few cm before either tire.
        for start,end,n in [(-1.921,-1.593,5),(-.983,.835,21),(1.392,1.951,8)]:
            rows = []
            for z in steps(start,end,n):
                rows.append([point(z,rail(z)+v,d) for v,d in
                             ((-.04,-.017),(-.038,.006),(-.032,.012),(.021,.012),
                              (.034,.006),(.034,-.012))])
            cladding.solid(rows)
        cladding.solid([[(s*x,y,z) for x,y in
                        ((.733,.161),(.758,.137),(.816,.134),(.823,.143),
                         (.816,.18),(.796,.203),(.758,.222))]
                        for z in steps(-.934,.772,15)])
        for axle, (center,_) in AXLES.items():
            r = arch(center)[1]
            def lip(a,u,d):
                z = center + (r+u)*math.sin(a)
                h = TIRE_RADIUS + (r+u)*math.cos(a)
                return point(z,h,d)
            cladding.solid([[lip(a,u,d) for u,d in
                             ((.002,-.018),(.002,.003),(.01,.005),(.045,.002),(.046,-.019))]
                            for a in steps(-math.pi/2,math.pi/2,24)])
            # Narrow painted flange over the black guard, following the crown.
            limit = .96 if axle=="F" else .79
            arches.solid([[lip(a,u,d) for u,d in
                           ((.013,-.009),(.014,.007),(.022,.008),(.057,.003),(.058,-.009))]
                          for a in steps(-limit,limit,16)],side_uv)

        # Long door, B-pillar joint, fuel filler, handle inset and barrel locks.
        for z,lean in ((-.755,-.029),(.497,.069)):
            heights = [.192,.235,.33,.41,.458,.5,.55,.586,.66,.737,.779,waist(z)]
            tube(gaps,[point(z+lean*(waist(z)-h),h,.0035) for h in heights],.0042,4)
        tube(gaps,[point(z,.194,.004) for z in steps(-.764,.53,10)],.0037,4)
        tube(gaps,[point(z,waist(z)-.016,.005) for z in steps(-.734,1.57,22)],.006,5)

        def handle(u,v,d):
            return point(.345-s*u,.746+v,d+.016)
        plaque(handles,handle,.156,.051,.022,.009,bevel=.004)
        plaque(gaps,lambda u,v,d:handle(u,v-.012,d+.0015),.136,.018,.006,.003)
        plaque(chrome,lambda u,v,d:handle(u-.035,v-.058,d-.001),.025,.025,.02,.007,bevel=.003)
        if s>0:
            corners_fuel = [(1.463,.493),(1.463,.619),(1.475,.628),(1.637,.63),
                            (1.646,.62),(1.646,.495),(1.636,.486),(1.475,.484)]
            for a,b in zip(corners_fuel,corners_fuel[1:]+corners_fuel[:1]):
                tube(gaps,[point(*a,.004),point(*b,.004)],.0035,4)

        # Door mirror on the solid triangular sail. The face points back
        # toward the driver and sits inside the rolled outer edge.
        mirrors.solid([[(s*(x+d),h,z) for x,h,z in
                       ((.75,.795,-.71),(.75,.811,-.501),(.719,.913,-.508))]
                       for d in (-.023,.024)])
        tube(mirrors,[(s*.74,.828,-.59),(s*.83,.882,-.573)],.028,7)
        mirrors.solid([[(s*(.868+x),h+.897,z+.25*x) for x,h in
                       corners(w,y,.019)] for z,w,y in
                       ((-.65,.10,.051),(-.627,.155,.091),(-.586,.174,.104),(-.529,.176,.103))])
        plaque(chrome,lambda u,v,d:(s*(.868+u),.897+v,-.526+.25*u+d),
               .151,.082,.007,.015)

        # Outer bonnet shut line traces the rolled shoulder of each fender.
        tube(gaps,[(s*flank(z,waist(z))*.882,hood(z,.882)+.002,z)
                   for z in steps(-1.72,-.765,13)],.0038,4)


def glasswork(car):
    seals = car.part("window_trim_and_wipers","seal")
    for back in (False,True):
        def window(u,t,d=0):
            x,h,z = screen(back,u,t)
            return x,h+d,z+(.65 if back else -.8)*d
        bottom = .116 if back else .088
        outside = .916 if back else .942
        for t in (bottom,.90):
            tube(seals,[window(u,t,.003) for u in steps(-outside,outside,12)],.009,5)
        for s in SIDES:
            tube(seals,[window(s*outside,t,.003) for t in steps(bottom,.90,7)],.009,5)
        def blade(start,end):
            sweep = [window(lerp(start[0],end[0],q),lerp(start[1],end[1],q),.018)
                     for q in steps(0,1,6)]
            tube(seals,sweep,.009,5)
            tube(seals,[window(start[0]+.064,bottom-.043,.011),sweep[1],sweep[3]],.007,5)
        if back:
            blade((.611,.168),(-.173,.223))
        else:
            blade((-.087,.134),(-.83,.166))
            blade((.717,.141),(-.014,.197))

    for sign in SIDES:
        def side(s,t):
            x,h,z = cabin_edge(s,t)
            return sign*(x+.004),h,z
        # Thin black gutter on the roof rail above the two panes.
        tube(seals,[side(s,.954) for s in steps(0,1,12)],.006,5)
        tube(seals,[side(0,t) for t in steps(.019,.954,9)],.006,4)


def cockpit(car):
    dash = car.part("dashboard_and_console","polymer")
    seats = car.part("seat_bolsters_and_headrests","seal")
    cloth = car.part("seat_inserts_and_doors","cloth")
    dials = car.part("gauges","lens")
    chrome = car.part("brightwork","alloy")
    dash.solid([[(x,y-.025*(x/.7)**2,z) for y,z in
                ((.64,-.63),(.804,-.685),(.824,-.55),(.817,-.368),(.784,-.29),(.649,-.329))]
                for x in steps(-.712,.712,10)])
    dash.solid([[(x,y,z) for x,y in
                ((-.12,.57),(-.12,.668),(-.083,.69),(.083,.69),(.12,.668),(.12,.57))]
                for z in (-.42,-.19,.08,.42)])
    for sign in SIDES:
        # A pair of bucket seats with separate insert panels and open
        # head-rest supports. The car is right hand drive.
        x = sign*.345
        seats.solid([[(x+dx,y,z+d) for dx,d in corners(w,depth,.028)]
                     for y,w,depth,z in
                     ((.59,.437,.131,.225),(.733,.464,.133,.255),
                      (.924,.444,.12,.305),(1.003,.37,.09,.327),(1.024,.266,.086,.328))])
        plaque(cloth,lambda u,v,d:(x+u,.83+v,.188+v*.243-d),.279,.348,.084,.032,bevel=.014)
        for k in (-1,1):
            tube(chrome,[(x+.069*k,1.013,.32),(x+.069*k,1.065,.339)],.008,6)
        seats.solid([[(x+dx,y,z+d) for dx,d in corners(w,depth,.02)]
                     for y,w,depth,z in
                     ((1.046,.208,.084,.342),(1.059,.234,.096,.342),
                      (1.155,.213,.088,.352),(1.168,.181,.076,.352))])
        cloth.solid([[(sign*x,y,z) for x,y in
                     ((.635,.58),(.635,.736),(.679,.772),(.716,.745),(.716,.59))]
                     for z in (-.52,.04,.555)])
        seats.solid([[(x+dx,y,z) for y,z in
                     ((.642,.674),(.857,.788),(.883,.834),(.849,.899),(.643,.951))]
                     for dx in (-.297,0,.297)])
    dash.solid([[(x,y,z) for y,z in ((.66,.885),(.833,.881),(.849,1.477),(.754,1.594))]
                for x in steps(-.65,.65,6)])
    # Instrument binnacle, steering column, three spokes and a manual lever.
    dash.solid([[(.345+x,.837+y,z) for x,y in corners(.395,.128,.03)]
                for z in (-.56,-.334)])
    for x in (.257,.418):
        plaque(dials,lambda u,v,d:(x+u,.838+v,-.332+d),.105,.105,.005,.03,"dial")
    tube(seats,[(.345,.792,-.356),(.345,.853,-.17)],.042,10)
    pivot = Vector((.345,.868,-.152))
    circle = [pivot+Vector((.153*math.cos(a),.143*math.sin(a),-.055*math.sin(a)))
              for a in steps(0,math.tau-.025,28)]
    tube(seats,circle,.015,6)
    for k in (0,14,21):
        tube(dash,[pivot,circle[k]],.018,5)
    tube(chrome,[(0,.65,.015),(0,.766,.035)],.009,7)
    tube(seats,[(0,.746,.036),(0,.793,.045)],.027,8)
    tube(seats,[(0,1.248,-.078),(0,1.187,-.072)],.009,5)
    plaque(dash,lambda u,v,d:(u,1.172+v,-.058+d),.208,.063,.048,.009,bevel=.006)


def fit(car):
    lenses = material("ae86_lens_and_enamel", (1,1,1), .16, .225)
    texture(lenses,hardware_sheet())
    car.materials["lens"] = lenses
    front(car)
    rear(car)
    flanks(car)
    glasswork(car)
    cockpit(car)

"""Second VA body. Independent body sections in metres, Blender +Y forward.
Uses the original VA tooling for UV export, the CAD datum and material names.
See docs/vehicle-assets.md for the two factory reference sheets.
"""
import math
import runpy
import sys
from pathlib import Path

import bpy
from mathutils import Vector

source = Path(__file__).with_name("prepare-subaru-va-blueprint.py")
base = runpy.run_path(str(source))
from subaru_va_blueprint import AXLES, TIRE
from wheel_geometry import lathe, mesh

curve, group, loft, line, solid, oval, mix, clamp, slow = (
    base[name] for name in "curve group loft line solid oval mix clamp slow".split())
args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
clay = "--shell-output" in args
output = Path(args[args.index("--shell-output")+1]) if clay else base["OUT"]
bpy.ops.wm.read_factory_settings(use_empty=True)
m = base["palette"](clay)
paint, black, trim = m["paint"], m["black"], m["carbon"]
glass = paint if clay else m["glass"]
body = []
wing = group("Rear wing VA")

def steps(a,b,n):
    return [mix(a,b,i/n) for i in range(n+1)]

def point(a,b,t):
    return tuple(mix(x,y,t) for x,y in zip(a,b))

def section(name,rows,mat,normal):
    obj = loft(name,rows,mat,normal)
    if mat == paint:
        body.append(obj)
    return obj

# Shoulder, crown and plan sections are independent from the door reliefs.
# The corners of the bumpers wrap back into the ends of the wheel arches.
belt = curve([(-1.99,1.005),(-1.72,1.046),(-1.3,1.045),(-.7,1.012),
              (0,.97),(.81,.939),(1.29,.911),(1.65,.866),(1.89,.777)])
width = curve([(-1.99,.806),(-1.8,.867),(-1.35,.896),(-.95,.872),
               (-.62,.851),(0,.845),(.79,.853),(1.33,.8975),(1.74,.876),(1.89,.828)])
crown = curve([(-1.99,1.078),(-1.68,1.101),(-.7,1.054),(.96,.979),
               (1.3,.961),(1.57,.912),(1.79,.851),(1.89,.773)])
floor = curve([(-1.99,.301),(-1.78,.241),(-1.28,.177),(1.28,.174),(1.89,.195)])

def arch(y):
    r,y0 = (.401,AXLES[0]) if y>0 else (.378,AXLES[1])
    d = abs(y-y0)
    if d>=r:
        return floor(y)
    return TIRE+math.sqrt(max(0,r*r-d*d))

def flank(y,z):
    # Concave doors, rolled arch lips, a rising lower crease and a hard belt.
    b=belt(y)
    r = math.hypot(abs(y-AXLES[int(y<0)]),max(0,z-TIRE))
    flare = slow((.54-r)/.105)
    kick = .277-.035*y
    recess = slow((.52-z)/.23)*slow((z-kick+.02)/.038)
    relief = .018*recess+.024*slow((b-.207-z)/.37)
    line = .008*slow((b-.086-z)/.017)
    bottom = .018*slow((.245-z)/.075)
    return width(y)-(.044*slow((z-b+.092)/.092)+bottom+relief+line)*(1-flare*.94)+flare*.011

def sidepos(y,z,s,d=0):
    return (s*(flank(y,z)+d),y,z)

def end(front,x,z,d=0):
    y=1.89 if front else -1.99
    t=clamp(abs(x)/flank(y,z))
    if front:
        reach=2.276-.035*slow((z-.605)/.17)-.03*slow((.28-z)/.08)
        drop=.55*t*t+.45*t**7
        return (x,mix(reach,y,drop)+d,z)
    reach=-2.285+.101*slow((z-.65)/.36)+.077*slow((.49-z)/.19)
    return (x,mix(reach,y,.56*t*t+.44*t**6)-d,z)

def hood(y,t):
    z=mix(crown(y),belt(y),abs(t)**3)
    if y>.94:
        z+=.018*math.exp(-((abs(t)-.68)/.09)**2)*slow((1.89-y)/.19)
    x=t*flank(y,belt(y))
    blend=slow((y-1.42)/.47) if y>0 else slow((-1.55-y)/.44)
    front=y>0
    return (x,y+blend*(end(front,x,z)[1]-(1.89 if front else -1.99)),z)

def shell():
    for s in (-1,1):
        ys=set(steps(-1.99,1.89,96))
        for y,r in zip(AXLES,[.401,.378]):
            for sign in (-1,1):
                ys.update([y+sign*r,y+sign*(r+.004),y+sign*(r-.00001)])
            ys.update(y+r*math.sin(a) for a in steps(-1.561,1.561,40))
        rows=[]
        for y in sorted(ys):
            b,lo=belt(y),arch(y)
            stops=[lo,lo+.009,lo+.032,.213,.25,.251-.035*y,.265-.035*y,.285-.035*y,
                   .3-.035*y,.355,.409,.56,.667,b-.143,b-.103,b-.086,b-.068,b-.032,b-.008,b]
            zs=sorted(max(lo,min(z,b)) for z in stops)
            rows.append([sidepos(y,z,s) for z in zs])
        section("Rolled quarter and door skins",rows,paint,(s,0,0))
        for y,r in zip(AXLES,[.401,.378]):
            def lip(a,dr):
                q=y+math.sin(a)*(r+dr)
                z=TIRE+math.cos(a)*(r+dr)
                return sidepos(q,z,s,.004)
            section("Arch return",[[lip(a,.027),lip(a,.004),lip(a,0),
                (s*.851,y+math.sin(a)*r,TIRE+math.cos(a)*r)] for a in steps(-1.57,1.57,42)],paint,(s,0,-.12))
    section("Deck and bonnet",[[hood(y,t) for t in steps(-1,1,44)] for y in steps(-1.99,1.89,64)],paint,(0,0,1))
    for front,y in [(True,1.89),(False,-1.99)]:
        def bumper(t,u):
            top=hood(y,t)
            z=mix(floor(y),top[2],u)
            return end(front,t*flank(y,min(z,belt(y))),z)
        section("Valance",[[bumper(t,u) for t in steps(-1,1,44)] for u in steps(0,1,28)],paint,(0,1 if front else -1,0))

# Windshield and backlight are bent continuously from the centre to the rails.
roof_z=curve([(-1.755,1.082),(-1.58,1.154),(-1.16,1.336),(-.83,1.435),
              (-.54,1.471),(-.2,1.47),(.14,1.426),(.37,1.317),(.74,1.08),(.974,.97)])
rail_x=curve([(-1.755,.695),(-1.4,.675),(-1.04,.637),(-.6,.608),
              (.04,.62),(.38,.655),(.78,.718),(.974,.735)])
def roof(y,t):
    curve_z=roof_z(y)-.063*abs(t)**2.8
    return (t*rail_x(y),y+.105*t*t*math.sin(2.2*(-y-.28)),curve_z)

def pillar(y,u,s,d=0):
    roofside=roof(y,s)
    bottom=sidepos(y,belt(y)-.015,s,-.009)
    x,depth,z=point(bottom,roofside,u)
    return x+s*(d+.009*math.sin(math.pi*u)),depth,z

def cabin():
    for i,(a,b,mat) in enumerate([(-1.755,-1.61,paint),(-1.61,-.95,glass),(-.95,.125,paint),(.125,.974,glass)]):
        section("Roof bow" if mat==paint else "Windscreen",
                [[roof(y,t) for t in steps(-1,1,24)] for y in steps(a,b,15)],mat,(0,0,1))
    for s in (-1,1):
        for a,b,mat in [(-1.755,-1.32,paint),(-1.32,.855,glass),(.855,.974,paint)]:
            section("Side glazing",[[pillar(y,u,s) for u in steps(0,1,6)] for y in steps(a,b,36)],mat,(s,0,0))
        for top in [True,False]:
            def rim(y,u):
                h=max(.01,roof(y,s)[2]-belt(y))
                v=clamp((.033 if top else .037)/h*u)
                return pillar(y,1-v if top else v,s,.004)
            section("Window surround",[[rim(y,u) for u in [0,.5,1]] for y in steps(-1.38,.895,40)],paint,(s,0,0))

def aerofoil():
    def blade(t,u):
        return (.774*t,-2.116+u*.205+.084*t*t,1.348-.038*t*t+.026*u*u)
    for k in [0,1]:
        rows=[[(x,y,z-k*.036) for x,y,z in [blade(t,u) for u in steps(0,1,4)]] for t in steps(-1,1,16)]
        loft("Wing blade",rows,paint,(0,0,1-k*2)).parent=wing
        loft("Rolled wing edge",[[blade(t,k),tuple(Vector(blade(t,k))-Vector((0,0,.036)))] for t in steps(-1,1,16)],paint,(0,2*k-1,0)).parent=wing
    for s in (-1,1):
        solid("Wing pedestal",[(s*x,y,z) for x,y,z in [(.634,-1.805,1.001),(.644,-2.008,1.012),
            (.766,-2.046,1.315),(.77,-1.892,1.33),(.685,-1.77,1.108)]],(-s*.052,0,0),paint,wing,.013)

def scoop():
    def edge(t,u):
        x=(.352-.084*u)*t
        y=1.565-u*.542
        z=hood(y,x/flank(y,belt(y)))[2]+.086*(1-u**1.25)*max(0,1-t**6)
        return x,y,z
    section("Intercooler duct",[[edge(t,u) for t in steps(-1,1,24)] for u in steps(0,1,15)],paint,(0,0,1))
    rows=[]
    for t in steps(-1,1,24):
        x,y,z=edge(t,0)
        rows.append([(x,y,z),(x,y+.006,z-.015),(x,y-.012,.89)])
    section("Scoop lip",[r[:2] for r in rows],paint,(0,1,0))
    section("Scoop inlet",[r[1:] for r in rows],paint if clay else black,(0,1,0))

def detail():
    from wheel_geometry import material
    m["gold"]=material("Forged satin champagne",(.61,.32,.075),.62,.26)
    m["sport"]=material("Machined silver",(.54,.57,.62),.65,.23)
    m["glass"].node_tree.nodes.get("Principled BSDF").inputs["Alpha"].default_value=.79
    m["glass"].node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value=.115
    red,steel,led,seal=m["red"],m["steel"],m["led"],m["seal"]
    # A strip is defined by a series of (lateral position, lower, upper) stations.
    # Subdivide before projecting so the lights wrap around the corners.
    def strip(front,name,profile,mat,d,s=1):
        rows=[]
        for a,b in zip(profile,profile[1:]):
            n=max(1,math.ceil((b[0]-a[0])/.032))
            for i in range(n):
                x,lo,hi=point(a,b,i/n)
                rows.append([end(front,x*s,z,d) for z in steps(lo,hi,max(2,int((a[2]-a[1])/.03)))])
        x,lo,hi=profile[-1]
        rows.append([end(front,x*s,lo,d),end(front,x*s,hi,d)])
        n=max(map(len,rows))
        rows=[[end(front,r[0][0],z,d) for z in steps(r[0][2],r[-1][2],n-1)] for r in rows]
        return loft(name,rows,mat,(0,1 if front else -1,0))
    def stroke(front,path,mat,r,d,s=1):
        points=[]
        for a,b in zip(path,path[1:]):
            n=max(1,math.ceil(math.dist(a,b)/.025))
            for i in range(n):
                x,z=point(a,b,i/n)
                points.append(end(front,x*s,z,d))
        x,z=path[-1]
        line("Fascia bead",points+[end(front,x*s,z,d)],mat,r)
    def lens(front,x,z,w,h,mat,d):
        strip(front,"Lens",[(x-w*math.cos(a),z-h*math.sin(a),z+h*math.sin(a))
             for a in steps(0,math.pi,16)],mat,d)

    strip(True,"Hex surround",[(-.435,.638,.659),(-.375,.50,.722),(-.303,.483,.759),(.303,.483,.759),
                 (.375,.5,.722),(.435,.638,.659)],steel,.007)
    strip(True,"Recessed grille",[(-.423,.638,.654),(-.368,.513,.709),(-.3,.494,.747),(.3,.494,.747),
                 (.368,.513,.709),(.423,.638,.654)],black,.014)
    strip(True,"Cooling duct",[(-.513,.242,.25),(-.44,.221,.365),(-.396,.221,.392),
                  (.396,.221,.392),(.44,.221,.365),(.513,.242,.25)],black,.01)
    for k in range(-9,10):
        for slant in [-1,1]:
            x=.036*k
            stroke(True,[(x-.042*slant,.52),(x+.042*slant,.713)],m["slat"],.003,.018)
    for z in [.248,.289,.33,.365]:
        stroke(True,[(-.431,z),(.431,z)],m["slat"],.007,.019)
    stroke(True,[(-.307,.724),(.307,.724)],red,.005,.021)
    strip(True,"Plate plinth",[(-.25,.331,.442),(.25,.331,.442)],trim,.026)
    strip(True,"Split lower lip",[(-.807,.171,.221),(-.704,.16,.212),(-.48,.152,.209),
          (-.426,.15,.19),(.426,.15,.19),(.48,.152,.209),(.704,.16,.212),(.807,.171,.221)],trim,.032)
    stroke(True,[(-.768,.176),(0,.164),(.768,.176)],red,.004,.046)
    for front,z in [(True,.62),(False,.997)]:
        solid("Badge base",[(x,end(front,0,z,.032)[1],h) for x,h in oval(0,z,.084,.043)],
              (0,-.045 if front else .045,0),trim)
        lens(front,0,z,.085,.044,steel,.033)
        lens(front,0,z,.076,.035,m["blue"],.039)
        for x,dz,w in [(-.039,.006,.02),(.018,.014,.009),(.044,.002,.009),(.006,-.007,.009),(-.019,-.015,.009),(.038,-.014,.009)]:
            stroke(front,[(x-w,z+dz),(x+w,z+dz)],led,.003,.045)

    # Trunk recess, split diffuser, central fog light and paired exhausts.
    solid("Trunk plinth",[(-.275,-2.234,.874),(-.269,-2.313,.664),(.269,-2.313,.664),(.275,-2.234,.874)],(0,.093,0),trim,bevel=.004)
    strip(False,"Plate recess",[(-.38,.831,.84),(-.284,.651,.893),(.284,.651,.893),(.38,.831,.84)],trim,.008)
    strip(False,"Trunk handle",[(-.318,.86,.898),(.318,.86,.898)],black,.017)
    strip(False,"Rear plate",[(-.254,.681,.816),(.254,.681,.816)],m["white"],.046)
    for i,mask in enumerate(["1111110","1111111","1011111"]):
        for j,(u,v) in enumerate([(0,2),(1,1),(1,-1),(0,-2),(-1,-1),(-1,1),(0,0)]):
            if mask[j]=="1":
                x,z=(i-1)*.08+u*.026,.75+v*.021
                stroke(False,[(x-(0 if u else .022),z-(.017 if u else 0)),(x+(0 if u else .022),z+(.017 if u else 0))],black,.006,.052)
    strip(False,"Lower apron",[(-.81,.301,.348),(-.73,.30,.441),(-.325,.30,.428),
           (.325,.30,.428),(.73,.30,.441),(.81,.301,.348)],trim,.011)
    strip(False,"Air extractor",[(-.731,.224,.368),(-.376,.204,.378),(.376,.204,.378),(.731,.224,.368)],black,.022)
    for x in [-.38,-.27,-.157,.157,.27,.38]:
        solid("Venturi",[(x,-2.14,.176),(x,-2.285,.215),(x,-2.279,.36),(x,-2.14,.36)],(.018,0,0),trim,bevel=.004)
    strip(False,"Fog",[(-.091,.275,.355),(.091,.275,.355)],red,.032)
    stroke(False,[(-.804,.61),(-.425,.62),(-.34,.596),(.34,.596),(.425,.62),(.804,.61)],seal,.005,.008)
    for s in [-1,1]:
        for x in [.5,.626]:
            exhaust = group("Tailpipe",location=(s*x,-2.201,.276))
            exhaust.rotation_euler.z=-math.pi/2
            lathe("Burnished tip",exhaust,[(-.14,.059),(.048,.058),(.048,.049),(-.14,.048)],steel)
            lathe("Pipe bore",exhaust,[(-.08,.049),(.042,.049),(.034,.045),(-.058,.001)],black)
        # Rear C-light, clear indicator, smoked rim and reflector.
        strip(False,"Tail bezel",[(.378,.825,.836),(.442,.807,.958),(.53,.804,.993),(.71,.81,1.005),
              (.783,.833,.978),(.813,.912,.953)],black,.012,s)
        strip(False,"Rear lamp",[(.391,.829,.835),(.454,.82,.955),(.53,.817,.982),(.711,.82,.995),
              (.78,.843,.965),(.804,.91,.949)],m["tail"],.019,s)
        strip(False,"Reverse light",[(.451,.851,.869),(.5,.875,.933),(.682,.878,.941),(.705,.909,.94)],led,.029,s)
        stroke(False,[(.479,.846),(.706,.85),(.753,.881),(.756,.951),(.69,.972),(.538,.962)],red,.013,.037,s)
        stroke(False,[(.57,.412),(.719,.415)],red,.012,.026,s)
        stroke(False,[(.446,.823),(.42,.665),(.368,.614)],seal,.004,.009,s)
        # Headlight housings and two optical elements under an angular eyebrow.
        strip(True,"Headlamp bezel",[(.435,.592,.613),(.48,.595,.692),(.526,.598,.724),(.749,.632,.779),(.807,.674,.786),(.835,.746,.762)],black,.012,s)
        strip(True,"Reflector",[(.477,.61,.628),(.525,.613,.691),(.775,.658,.757),(.793,.7,.752)],m["smoked"],.02,s)
        for x,z,w in [(.666,.686,.061),(.533,.655,.038)]:
            for d,material,k in [(.029,steel,1),(.035,black,.79),(.041,m["optic"],.54),(.046,led,.32)]:
                lens(True,s*x,z,w*k,w*.88*k,material,d)
        stroke(True,[(.494,.682),(.54,.707),(.751,.755),(.747,.681),(.719,.659),(.631,.64)],led,.009,.041,s)
        stroke(True,[(.792,.757),(.786,.7),(.77,.68)],m["amber"],.011,.033,s)
        strip(True,"Corner intake",[(.529,.443,.456),(.571,.342,.478),(.64,.235,.485),(.762,.235,.48),
            (.795,.275,.434)],black,.015,s)
        for z in [.327,.368,.407,.447]:
            stroke(True,[(.602,z),(.769,z)],m["slat"],.008,.023,s)
        stroke(True,[(.559,.454),(.701,.463),(.761,.45)],led,.009,.033,s)
        lens(True,s*.709,.304,.056,.054,steel,.03)
        lens(True,s*.709,.304,.043,.041,m["optic"],.037)
        # Deep lower side blades and the functional-looking fender relief.
        def side_line(path,mat,r=.004,d=.006):
            pts=[]
            for a,b in zip(path,path[1:]):
                for i in range(7):
                    y,z=point(a,b,i/7)
                    pts.append(sidepos(y,z,s,d))
            pts.append(sidepos(*path[-1],s,d))
            line("Panel shut",pts,mat,r)
        section("Rocker blade",[[sidepos(y,z,s,d) for z,d in [(.23,0),(.187,.035),(.149,.042),(.145,-.013)]]
                for y in steps(-.922,.915,24)],trim,(s,0,0))
        side_line([(-.904,.166),(.902,.166)],red,.004,.041)
        for y in [.805,-.191,-1.136]:
            path=([(y,belt(y)),(.832,.756),(.825,.54),(.768,.273)] if y>0 else
                  [(y,belt(y)),(-.224,.75),(-.236,.423),(-.196,.248)] if y>-.5 else
                  [(y,belt(y)),(-1.152,.816),(-.982,.618),(-.873,.292)])
            side_line(path,seal)
        side_line([(-.88,.249),(-.196,.248),(.768,.273)],seal)
        for y in [-.886,.012]:
            z=belt(y)-.142
            side_line([(y-.069,z-.005),(y+.075,z-.005)],black,.021,.009)
            side_line([(y-.073,z+.003),(y+.076,z+.003)],steel,.015,.025)
        side_line([(.866,.739),(.94,.74),(1.012,.757)],black,.028,.005)
        side_line([(.868,.748),(.948,.755)],red,.008,.033)
        # Black B and quarter pillars, bright window reveals and sill seals.
        for anchor,w,mat in [(-1.308,.061,paint),(-.995,.019,black),(-.211,.056,black),(.844,.046,paint)]:
            section("Pillars",[[pillar(anchor-.09*u+v,u,s,.009) for u in steps(0,1,7)] for v in [-w,w]],mat,(s,0,0))
        for u in [.04,.92]:
            line("Weatherstrip",[pillar(y,u,s,.011) for y in steps(-1.32,.831,45)],seal,.011)
        line("Window reveal",[pillar(y,.013,s,.017) for y in steps(-1.33,.825,45)],steel,.005)
        line("Roof rail",[roof(y,s*.973) for y in steps(-1.56,.84,36)],seal,.009)
        line("Hood line",[tuple(Vector(hood(y,s*(.555+(1.89-y)*.34)))+Vector((0,0,.002))) for y in steps(.915,1.89,22)],seal,.0035)
        for a,b in [(-1.56,-.96),(.147,.943)]:
            line("Pillar seam",[roof(y,s*.914) for y in steps(a,b,24)],trim,.014)
        solid("Mirror arm",[(s*.745,.638,.957),(s*.9,.678,.976),(s*.917,.63,1.016),(s*.751,.60,1.034)],(0,-.041,0),black,bevel=.009)
        for z,h,mat in [(1.029,.056,trim),(1.081,.067,paint)]:
            solid("Mirror cap",[(s*x,y,z) for x,y in [(.828,.67),(.957,.677),(1.012,.629),(1.004,.532),(.84,.542)]],
                  (0,0,-h),mat,bevel=.019)
        solid("Mirror glass",[(s*x,.532,z) for x,z in [(.852,.998),(.973,.998),(.977,1.055),(.85,1.055)]],(0,-.006,0),steel,bevel=.006)
        line("Mirror repeater",[(s*.856,.675,1.031),(s*.95,.68,1.031),(s*.995,.642,1.031)],led,.006)
        solid("Wing end cap",[(s*.758,y,z) for y,z in [(-2.059,1.258),(-2.057,1.317),(-1.833,1.357),(-1.819,1.29)]],(s*.025,0,0),paint,wing,.007)
        for z in [.71,1.034]:
            h=.44 if z<1 else .185
            solid("Bucket seat",[(s*.348+x, -.39, z+dz) for x,dz in [(-.18,0),(.18,0),(.135,h),(-.135,h)]],
                  (0,.12,0),m["interior"],bevel=.047)
        line("Harness",[(s*.35,-.223,.77),(s*.37,-.277,1.066)],red,.027)
    for y in [-1.604,-.951,.126,.953]:
        line("Glass seal",[roof(y,t) for t in steps(-1,1,28)],seal,.009)
    for y in [-1.18,-1.25,-1.32,-1.39,-1.46,-1.53]:
        line("Defogger",[roof(y,t) for t in steps(-.91,.91,18)],trim,.0016)
    for s in [-1,1]:
        line("Wiper",[(s*.055,.931,.992),(s*.302,.889,1.004),(s*.551,.855,1.014)],black,.01)
    solid("Aerial",[(.026,y,z) for y,z in [(-.924,1.403),(-.89,1.492),(-.721,1.419)]],(-.052,0,0),trim,bevel=.009)
    solid("Dash",[(-.721,.408,.89),(.721,.408,.89),(.629,.824,.892),(-.629,.824,.892)],(0,0,-.24),m["interior"],bevel=.024)

def wheels():
    for axle,(y,track) in enumerate(zip(AXLES,base["TRACKS"])):
        for s,letter in [(1,"R"),(-1,"L")]:
            name="FR"[axle]+letter
            carrier=group("wheel_carrier_"+name,location=(s*track,y,TIRE))
            hub=group("hub_center_"+name,carrier)
            def spin(tag,parent,levels,mat):
                lathe(tag,parent,[(s*x,r) for x,r in levels],mat)
            spin("tire_"+name,hub,[(-.119,.228),(-.12,.277),(-.104,.314),(-.082,.327),
                  (-.048,.327),(-.043,.317),(-.038,.327),(.038,.327),(.043,.317),(.048,.327),
                  (.086,.327),(.109,.313),(.121,.278),(.122,.251),(.115,.227)],m["tire"])
            spin("Rotor",hub,[(.027,.049),(.039,.176),(.063,.176),(.063,.049)],m["steel"])
            solid("Fixed Brembo",[(s*.079,z,h) for z,h in [( .08,.10),(.148,.042),(.19,.057),(.146,.145),(.091,.165)]],
                  (-s*.041,0,0),m["red"],carrier,.013)
            for style,count,mat in [("factory",10,m["gold"]),("mesh",6,m["sport"])]:
                rim=group("rim_"+style+"_"+name,hub)
                spin("Forged barrel",rim,[(-.102,.217),(-.105,.233),(.115,.238),(.124,.231),(.121,.219),(.081,.21)],mat)
                spin("Boss",rim,[(.081,.015),(.082,.069),(.113,.066),(.126,.036),(.12,.01)],mat)
                spin("Hub cap",rim,[(.126,.001),(.129,.034),(.136,.028),(.134,.001)],trim)
                for i in range(count):
                    a=i*math.tau/count
                    blade=[(.049,-.229),(.108,-.14),(.226,-.127),(.227,-.044),(.135,.001),
                           (.227,.072),(.226,.163),(.114,.112),(.056,.2)] if count==10 else [
                           (.054,-.27),(.123,-.203),(.224,-.138),(.231,.132),(.173,.082),(.054,.31)]
                    solid("Tapered spoke",[(s*(.113+.014*math.sin((r-.055)*17)),r*math.cos(a+da),r*math.sin(a+da)) for r,da in blade],
                          (-s*.022,0,0),mat,rim,.0027)


shell()
cabin()
scoop()
aerofoil()
base["join_paint"]("chassis",body)
if clay:
    base["wheel_pairs"](m,True)
else:
    detail()
    wheels()
    base["fit_liners"](m)
    base["merge_material_parts"]()
    base["export_uv"](paint)
bpy.ops.export_scene.gltf(filepath=str(output),export_format="GLB",export_apply=True,export_yup=True,export_animations=False)

"""Bake every AE86 design onto the dedicated three-door UV0.

Run python3 scripts/vehicles/bake-ae86-wraps.py after prepare-ae86.py.
The general Street Pack baker also uses this projection for Six Seven.
UV0 is top-down in glTF. Graphics are sRGB with straight alpha, the mask
is linear. The optional --preview-atlases directory is for Blender review.
"""

import argparse
from pathlib import Path
import runpy

import numpy as np
from PIL import Image

from vehicle_uv import canvas_draw

PROJECT = Path(__file__).resolve().parents[2]
SIZE = 1024
OUTPUT = PROJECT / "src/assets/vehicle-liveries"
SIDE_SIZE = (1440, 480)
TOP_SIZE = (1440, 690)
STYLES = {
    "amber-port": ("#f3a648", "#812f20", "#f15b37", "#ffe2a0", "PORT RUN", "86"),
    "pier-neon": ("#45d3c7", "#11394e", "#107b90", "#e4ffb1", "PIER NEON", "24"),
    "midnight-pearl": ("#b48cff", "#1c1944", "#593691", "#ffdef6", "MIDNIGHT", "07"),
}


def side_art(style, right):
    image, draw_polygon, draw_ellipse, label = canvas_draw(SIDE_SIZE)
    _, ink, accent, light, title, number = STYLES[style]

    def panel(color, points):
        draw_polygon(color, [(1 - x if right else x, y) for x, y in points])

    def oval(color, x0, y0, x1, y1):
        draw_ellipse(color, 1 - x1 if right else x0, y0, 1 - x0 if right else x1, y1)

    def text(value, x, y, color, size):
        label(value, 1 - x if right else x, y, color, size)

    if style == "amber-port":
        panel(ink, [(.41,.44),(.66,.38),(.80,.41),(.97,.51),(.97,.64),(.65,.67),(.29,.64)])
        oval(accent, .66, .35, .85, .65)
        panel(light, [(.67,.437),(.845,.437),(.846,.455),(.66,.455)])
        panel(ink, [(.62,.532),(.89,.528),(.92,.56),(.65,.56)])
        panel(light, [(.095,.58),(.25,.55),(.39,.454),(.46,.456),(.36,.536),(.24,.576),(.08,.607)])
        panel(light, [(.378,.394),(.514,.391),(.501,.514),(.365,.514)])
        text(number, .438, .46, ink, 54)
        text(title, .735, .493, light, 20)
    elif style == "pier-neon":
        panel(ink, [(.10,.52),(.32,.43),(.79,.431),(.94,.49),(.94,.595),(.74,.568),(.34,.61),(.10,.61)])
        panel(accent, [(.11,.54),(.29,.46),(.37,.46),(.37,.485),(.23,.532),(.11,.568)])
        for col in range(7):
            for row in range(2):
                x, y = .620 + col * .032, .471 + row * .047
                if (col + row) % 2 == 0:
                    panel(light, [(x,y),(x+.032,y),(x+.032,y+.047),(x,y+.047)])
        panel(light, [(.387,.397),(.544,.397),(.544,.526),(.387,.526)])
        panel(ink, [(.394,.410),(.536,.410),(.536,.514),(.394,.514)])
        text(number, .465, .463, light, 54)
        text(title, .714, .437, light, 20)
    else:
        panel(ink, [(.05,.46),(.25,.414),(.44,.442),(.68,.393),(.96,.462),(.94,.60),(.80,.57),(.57,.64),(.34,.558),(.105,.606)])
        panel(accent, [(.08,.483),(.19,.449),(.28,.467),(.43,.58),(.31,.563),(.195,.491),(.075,.552)])
        panel(light, [(.384,.46),(.468,.378),(.552,.46),(.468,.545)])
        panel(ink, [(.399,.46),(.468,.395),(.536,.46),(.468,.527)])
        text(number, .466, .462, light, 51)
        for x,y,spread in [(.65,.44,.014),(.79,.495,.019),(.855,.447,.011),(.727,.465,.008)]:
            panel(light, [(x-spread,y),(x-.003,y-.005),(x,y-.025),(x+.003,y-.005),
                          (x+spread,y),(x+.003,y+.005),(x,y+.025),(x-.003,y+.005)])
        text(title, .733, .499, light, 21)
    return np.asarray(image)


def top_art(style):
    image, panel, oval, label = canvas_draw(TOP_SIZE)
    _, ink, accent, light, title, number = STYLES[style]
    if style == "amber-port":
        panel(ink, [(.41,.17),(.65,.12),(.72,.40),(.67,.78),(.48,.82),(.411,.64)])
        oval(accent, .44,.23,.665,.75)
        panel(light, [(.472,.35),(.631,.35),(.631,.39),(.463,.39)])
        panel(ink, [(.434,.555),(.671,.555),(.658,.612),(.445,.612)])
        label(number,.546,.471,light,106)
        label(title,.548,.585,light,23)
        panel(accent, [(.810,.35),(.88,.325),(.96,.47),(.96,.61),(.866,.607)])
    elif style == "pier-neon":
        panel(ink, [(.42,.18),(.69,.18),(.69,.82),(.42,.82)])
        for col in range(4):
            for row in range(4):
                x, y = .448+.056*col, .27+.104*row
                if (col + row) % 2 == 0:
                    panel(accent, [(x,y),(x+.056,y),(x+.056,y+.104),(x,y+.104)])
        panel(light, [(.484,.358),(.618,.358),(.618,.643),(.484,.643)])
        label(number,.551,.5,ink,96)
        label(title,.557,.751,light,24)
        panel(ink, [(.812,.30),(.945,.3),(.945,.695),(.812,.695)])
        panel(light, [(.831,.405),(.926,.405),(.926,.495),(.891,.495),(.891,.596),(.863,.596),(.863,.495),(.831,.495)])
    else:
        panel(ink, [(.405,.50),(.548,.12),(.714,.50),(.547,.87)])
        oval(light,.475,.31,.617,.66)
        oval(ink,.515,.257,.635,.613)
        for x,y in [(.548,.20),(.58,.42),(.64,.48),(.505,.68)]:
            panel(accent, [(x-.017,y),(x-.003,y-.009),(x,y-.026),(x+.003,y-.009),
                           (x+.017,y),(x+.003,y+.009),(x,y+.026),(x-.003,y+.009)])
        label(title,.546,.737,light,23)
        panel(ink, [(.826,.5),(.884,.32),(.943,.5),(.884,.68)])
        label(number,.884,.5,light,40)
    return np.asarray(image)



def sample(art, u, v):
    pixels = np.asarray(art)
    h,w = pixels.shape[:2]
    return pixels[np.clip(v*(h-1),0,h-1).astype(int), np.clip(u*(w-1),0,w-1).astype(int)]


def bake(style, street):
    # Inverse of side_uv and plan_uv in ae86_body.py. Project continuous
    # strips past the edges of the panels, leaving gutters for mipmaps.
    rgba = np.zeros((SIZE,SIZE,4), dtype=np.uint8)
    u = (np.arange(SIZE)+.5)/SIZE
    compact = style == "six-seven"
    for right,origin in ((False,.203),(True,.423)):
        start = round((origin-.195)*SIZE)
        stop = round((origin+.012)*SIZE)
        z = (u-.5)*(-4.4 if right else 4.4)
        h = .36 + (origin - (np.arange(start,stop)[:,None]+.5)/SIZE)/.344
        length = .5+z/4.2
        # The white painted area above the rear wheel is only 19 cm high.
        # Move the title up over the wheel crown without bending the number.
        lift = np.clip((z-.4)/.26,0,1)*.063
        center = .68+.026*z+lift
        if compact:
            art = street("side",right,True)
            vertical = .672+(center-h)/.755
        else:
            art = side_art(style,right)
            vertical = .46+(center-h)/1.20
        stripe = sample(art,1-length if right else length,vertical)
        # Keep the narrow stripe below the rub rail and the pillars plain.
        stripe[...,3] *= (h>.53+.017*z) & (h<.801+.029*z)
        rgba[start:stop] = stripe

    start,stop = round(.467*SIZE),round(.883*SIZE)
    x = (.675-(np.arange(start,stop)[:,None]+.5)/SIZE)/.234
    z = (u-.5)*4.4
    if compact:
        top = sample(street("top",False,True),.5+x/1.53,
                     np.interp(z,[-2.1,-.82,-.075,.842,1.8,2.1],[.02,.302,.39,.65,.737,.979]))
    else:
        top = sample(top_art(style),
                     np.interp(z,[-2.1,-.09,.86,1.80,2.05],[0,.397,.718,.795,.975]),
                     .5-x/1.61)
    rgba[start:stop] = top
    return Image.fromarray(rgba)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,default=OUTPUT)
    parser.add_argument("--preview-atlases",type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    mask = Image.new("L",(SIZE,SIZE),255)
    mask.paste(0,(0,920,SIZE,SIZE))
    mask.save(args.out/"ae86-paint-mask.webp",lossless=True,method=5)
    street = runpy.run_path(str(Path(__file__).with_name("bake-street-wraps.py")))["six_seven"]
    for style in (*STYLES, "six-seven"):
        art = bake(style,street)
        filename = args.out/f"ae86-{style}.webp"
        art.save(filename,lossless=True,method=5)
        print(f"{filename.name}: {filename.stat().st_size:,} bytes")
        if args.preview_atlases:
            args.preview_atlases.mkdir(parents=True,exist_ok=True)
            color = STYLES[style][0] if style in STYLES else "#a58af8"
            preview = Image.new("RGBA",mask.size,color)
            preview.paste("#252930",(0,920,512,SIZE))
            preview.paste("#14161b",(512,920,SIZE,SIZE))
            preview.alpha_composite(art)
            preview.convert("RGB").save(args.preview_atlases/f"{style}.png")


if __name__ == "__main__":
    main()

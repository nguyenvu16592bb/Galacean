"""Blender VFX generator — Ông Chủ Chợ Lớn.
Render 36 hiệu ứng x 4 frame sprite trong suốt bằng Cycles (headless).
Chạy: blender -b --python tools/blender-vfx.py -- <outdir>
Sau đó tools/pack-vfx-atlas.py đóng gói atlas WebP.
"""
import bpy, math, os, random, sys

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp/vfx-frames"
os.makedirs(OUT, exist_ok=True)
random.seed(36)

# ---------- helpers ----------
def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 160
    sc.render.resolution_y = 160
    sc.render.film_transparent = True
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.35
    sc.render.image_settings.file_format = "PNG"
    cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = 4.6
    co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co)
    co.location = (0, -8, 0); co.rotation_euler = (math.pi / 2, 0, 0)
    sc.camera = co
    world = bpy.data.worlds.new("w"); sc.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
    return sc

MATS = {}
def mat(rgb, alpha=1.0, emit=1.55):
    key = (tuple(round(c, 2) for c in rgb), alpha)
    if key in MATS: return MATS[key]
    m = bpy.data.materials.new("m")
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1)
    bsdf.inputs["Emission Color"].default_value = (*rgb, 1)
    bsdf.inputs["Emission Strength"].default_value = emit
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Roughness"].default_value = 0.35
    MATS[key] = m
    return m

def finish(ob, rgb, alpha=1.0, emit=1.55, smooth=True):
    if ob.data and hasattr(ob.data, "materials"):
        ob.data.materials.append(mat(rgb, alpha, emit))
    if smooth and ob.type == "MESH":
        for p in ob.data.polygons: p.use_smooth = True
    return ob

def sphere(loc, r, rgb, alpha=1.0, scale=(1, 1, 1), emit=1.55):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=20, ring_count=12)
    ob = bpy.context.object; ob.scale = scale
    return finish(ob, rgb, alpha, emit)

def ico(loc, r, rgb, alpha=1.0, scale=(1, 1, 1), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=r, location=loc, subdivisions=2)
    ob = bpy.context.object; ob.scale = scale; ob.rotation_euler = rot
    return finish(ob, rgb, alpha)

def cone(loc, r, h, rgb, alpha=1.0, rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=0.0, depth=h, location=loc, vertices=18)
    ob = bpy.context.object; ob.rotation_euler = rot; ob.scale = scale
    return finish(ob, rgb, alpha)

def torus(loc, R, r, rgb, alpha=1.0, rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc,
                                     major_segments=40, minor_segments=10)
    ob = bpy.context.object; ob.rotation_euler = rot; ob.scale = scale
    return finish(ob, rgb, alpha)

def cyl(loc, r, h, rgb, alpha=1.0, rot=(0, 0, 0), scale=(1, 1, 1), emit=1.55):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=loc, vertices=20)
    ob = bpy.context.object; ob.rotation_euler = rot; ob.scale = scale
    return finish(ob, rgb, alpha, emit)

def box(loc, size, rgb, alpha=1.0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc)
    ob = bpy.context.object; ob.dimensions = size; ob.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(ob, rgb, alpha, smooth=False)

def segment(p1, p2, r, rgb, alpha=1.0):
    import mathutils
    a, b = mathutils.Vector(p1), mathutils.Vector(p2)
    mid = (a + b) / 2; d = b - a
    ob = cyl(tuple(mid), r, d.length, rgb, alpha)
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = mathutils.Vector((0, 0, 1)).rotation_difference(d.normalized())
    return ob

# palettes
GOLD=(1,.78,.2); ORANGE=(1,.45,.1); RED=(.95,.22,.18); CYAN=(.35,.85,1); BLUE=(.25,.5,1)
VIOLET=(.62,.38,1); PINK=(1,.45,.72); GREEN=(.35,.95,.45); WHITE=(1,1,1); GRAY=(.6,.6,.64)
DARK=(.14,.12,.2); TAN=(.85,.72,.52); TEAL=(.2,.9,.8)
RAINBOW=[RED,ORANGE,GOLD,GREEN,CYAN,VIOLET]

def burst(t, colors, n=16, shape="ico", r0=.25, r1=1.7, size=.16, up=0.0, grav=0.0):
    for i in range(n):
        a = i / n * math.tau + (i % 3) * .35
        d = r0 + (r1 - r0) * t * (0.65 + 0.35 * ((i * 37) % 10) / 10)
        x, z = math.cos(a) * d, math.sin(a) * d + up * t - grav * t * t
        s = size * (1.15 - .55 * t) * (0.7 + ((i * 53) % 10) / 18)
        c = colors[i % len(colors)]
        if shape == "cone":
            cone((x, 0, z), s, s * 3.4, c, rot=(0, math.pi/2 - 0, 0))
            bpy.context.object.rotation_euler = (0, 0, a - math.pi/2)
            bpy.context.object.rotation_euler.rotate_axis("Y", math.pi/2)
        elif shape == "box":
            box((x, 0, z), (s*2.4, s*.5, s*.8), c, rot=(0, 0, a))
        else:
            ico((x, 0, z), s, c, rot=(t*2+i, t, a))

def ring(t, rgb, r1=1.8, tube=.09, z=0.0, tilt=0.0, alpha=1.0):
    R = .3 + (r1 - .3) * t
    torus((0, 0, z), R, tube * (1.2 - .6 * t), rgb, alpha, rot=(tilt, 0, 0))

def rise(t, colors, n=12, shape="sphere", size=.13, spread=1.1, h=2.6, sway=.25):
    for i in range(n):
        ph = (i / n + t * .8) % 1.0
        x = math.sin(i * 2.4) * spread * (1 - ph * .4) + math.sin(ph * 9 + i) * sway * ph
        z = -1.5 + ph * h
        s = size * (0.6 + ph)
        c = colors[i % len(colors)]
        if shape == "plus":
            box((x, 0, z), (s*2.6, s*.7, s*.8), c); box((x, 0, z), (s*.8, s*.7, s*2.6), c)
        elif shape == "coin":
            cyl((x, 0, z), s*1.5, s*.35, c, rot=(math.pi/2, 0, ph*7+i))
        elif shape == "heart":
            heart((x, 0, z), s*1.7, c, rot=math.sin(ph*6+i)*.4)
        elif shape == "star":
            star((x, 0, z), s*2.0, c, rot=ph*5+i)
        else:
            sphere((x, 0, z), s, c, alpha=.95)

def fall(t, colors, n=18, shape="streak", size=.1, spread=1.8, h=3.4):
    for i in range(n):
        ph = (i / n + t) % 1.0
        x = -spread + 2 * spread * ((i * 61) % 17) / 16 + ph * .5
        z = 1.9 - ph * h
        c = colors[i % len(colors)]
        if shape == "streak":
            box((x, 0, z), (size*.45, size*.45, size*4.2), c, rot=(0, .18, 0))
        elif shape == "leaf":
            sphere((x + math.sin(ph*8+i)*.3, 0, z), size*1.5, c,
                   scale=(1.5, .25, .8), alpha=.95)
            bpy.context.object.rotation_euler = (ph*6+i, ph*4, i)
        elif shape == "coin":
            cyl((x, 0, z), size*1.7, size*.4, c, rot=(math.pi/2, 0, ph*9+i))
        else:
            ico((x, 0, z), size, c)

def heart(loc, s, rgb, rot=0.0):
    x, y, z = loc
    sphere((x - s*.42, y, z + s*.32), s*.52, rgb)
    sphere((x + s*.42, y, z + s*.32), s*.52, rgb)
    cone((x, y, z - s*.35), s*.78, s*1.5, rgb, rot=(math.pi, 0, rot), scale=(1, .55, 1))

def star(loc, s, rgb, rot=0.0):
    ico(loc, s*.45, rgb)
    for i in range(5):
        a = rot + i / 5 * math.tau
        cone((loc[0] + math.cos(a)*s*.62, loc[1], loc[2] + math.sin(a)*s*.62),
             s*.3, s*1.05, rgb, rot=(0, 0, 0))
        bpy.context.object.rotation_euler = (0, math.pi/2, 0)
        bpy.context.object.rotation_euler.rotate_axis("Z", a)

def lightning(t, rgb, x0=0.0, scale=1.0, branches=2):
    pts = [(x0, 0, 1.9*scale)]
    x = x0
    for i in range(1, 6):
        x += ((i * 47) % 5 - 2) * .22 * scale * (1 if i % 2 else -1)
        pts.append((x, 0, (1.9 - i * .68) * scale))
    w = .075 * scale * (1.25 - .5 * t)
    for a, b in zip(pts, pts[1:]):
        segment(a, b, w, rgb); segment(a, b, w*.45, WHITE)
    for j in range(branches):
        p = pts[1 + j * 2]
        segment(p, (p[0] + (0.8 if j % 2 else -0.8)*scale, 0, p[2] - .7*scale), w*.55, rgb)

def column(t, colors, r=.75, h=3.4):
    cyl((0, 0, 0), r * (1 - .35*t), h, colors[0], alpha=.32, emit=1.6)
    cyl((0, 0, 0), r*.5, h*1.05, WHITE, alpha=.4, emit=1.8)
    rise(t, colors, n=14, size=.11, spread=r, h=h)
    ring(t, colors[-1], r1=1.5, z=-1.55, tilt=1.15)

# ---------- 36 builders ----------
def b_fire(t):
    for i, (r, h, c) in enumerate([(0.95,2.6,RED),(.72,2.2,ORANGE),(.45,1.7,GOLD),(.24,1.1,WHITE)]):
        cone((math.sin(t*9+i*2)*.16+(i-1.5)*.13, 0, -1.3+h/2), r*(1+.12*math.sin(t*12+i)), h, c, alpha=.78)
    rise(t, [ORANGE, GOLD], n=10, size=.09, spread=.8, h=3.2)
def b_ice(t):
    for i in range(7):
        a = i/7*math.tau; d = .75
        cone((math.cos(a)*d, 0, -1.4+ (1.1+((i*37)%10)/7)*(0.5+t*.6)),
             .3, (1.6+((i*37)%10)/6)*(0.5+t*.6), [CYAN, BLUE, WHITE][i%3], alpha=.92,
             rot=(math.sin(a)*.35, -math.cos(a)*.35, 0))
    cone((0,0,-.2), .42, 2.9*(0.5+t*.6), CYAN, alpha=.95)
    burst(t, [CYAN, WHITE], n=12, size=.09, r1=1.9)
def b_lightning(t):
    lightning(t, GOLD, scale=1.0); burst(t, [GOLD, WHITE], n=10, size=.08, r1=1.6)
def b_wind(t):
    for i in range(4):
        R = .6 + i*.38
        torus((0,0,-.4+i*.35), R, .07, [WHITE, CYAN][i%2], alpha=.85,
              rot=(.5,0,t*3+i), scale=(1,1,.45))
    burst(t, [WHITE, CYAN], n=8, shape="box", size=.1, r1=1.9)
def b_shockwave(t):
    for i in range(3):
        tt = max(0.0, t - i*.18)
        ring(tt, [WHITE, CYAN, GOLD][i], r1=2.0, tube=.11, tilt=1.2, z=-.6)
    burst(t, [WHITE, TAN], n=14, size=.1, r1=1.9, up=-.5)
def b_explosion(t):
    sphere((0,0,0), .55+.75*t, ORANGE, alpha=.95)
    sphere((0,0,0), .35+.45*t, GOLD)
    burst(t, [RED, ORANGE, GOLD], n=18, shape="cone", size=.17, r1=2.0)
    burst(t, [GRAY, DARK], n=8, size=.22, r1=1.5, up=.7)
def b_smoke(t):
    for i in range(9):
        ph = (i/9 + t*.7) % 1
        sphere((math.sin(i*2.7)*.7*(1+ph), 0, -1.4+ph*3.0), .34+ph*.55,
               [GRAY,(.75,.75,.78),(.45,.45,.5)][i%3], alpha=.55)
def b_lightbeam(t):
    segment((-1.7,0,1.7),(0.6,0,-1.2), .34-.12*t, CYAN, alpha=.4)
    segment((-1.7,0,1.7),(0.6,0,-1.2), .15, WHITE, alpha=.9)
    sphere((.6,0,-1.2), .4+.3*t, WHITE); burst(t,[CYAN,WHITE],n=12,size=.09,r1=1.5)
    bpy.context.object.location.x += .6; bpy.context.object.location.z -= 1.2
def b_magic_circle(t):
    torus((0,0,-.5), 1.55, .07, VIOLET, rot=(1.15,0,t*1.5))
    torus((0,0,-.5), 1.1, .05, CYAN, rot=(1.15,0,-t*2.2))
    for i in range(8):
        a = t*2 + i/8*math.tau
        ico((math.cos(a)*1.55, math.sin(a)*.62, -.5+math.sin(a)*.0+ (math.sin(a)*1.55)*0 + math.sin(a)*.0 + (1.55*math.sin(a))*0), .001, VIOLET)  # placeholder removed below
        bpy.data.objects.remove(bpy.context.object, do_unlink=True)
        star((math.cos(a)*1.55, 0, -.5+math.sin(a)*.68), .17, [VIOLET,CYAN,GOLD][i%3], rot=a)
    column(t, [VIOLET, CYAN], r=.5, h=2.8)
def b_aura(t):
    torus((0,0,0), 1.05, .1, GOLD, alpha=.8, rot=(0,0,t*2), scale=(1,1.35,1))
    torus((0,0,0), 1.25, .06, ORANGE, alpha=.6, rot=(.4,0,-t*3), scale=(1,1.2,1))
    rise(t, [GOLD, WHITE], n=12, size=.09, spread=1.0, h=3.0)
def b_levelup(t):
    column(t, [GOLD, GREEN, WHITE], r=.8, h=3.6)
    rise(t, [GOLD, WHITE], n=8, shape="star", size=.11, spread=1.0, h=3.4)
def b_money(t):
    fall(t, [GOLD, (.55,.9,.45)], n=16, shape="coin", size=.13)
    rise(t, [GOLD], n=6, shape="coin", size=.1, spread=.7, h=2.4)
def b_heart(t):
    s = .85*(0.75+.45*math.sin(t*math.pi))
    heart((0,0,.1), s, PINK)
    rise(t, [PINK, RED], n=8, shape="heart", size=.09, spread=1.3, h=3.0)
def b_star(t):
    star((0,0,0), 1.05*(0.7+.5*t), GOLD, rot=t*1.6)
    burst(t, [GOLD, WHITE], n=14, size=.09, r1=1.9)
def b_bubble(t):
    for i in range(11):
        ph = (i/11 + t*.75) % 1
        sphere((math.sin(i*3.1)*1.25, 0, -1.6+ph*3.3), .16+((i*37)%10)/38,
               [CYAN, PINK, WHITE][i%3], alpha=.38, emit=1.4)
def b_leaves(t):
    fall(t, [GREEN, (.55,.85,.3), GOLD], n=16, shape="leaf", size=.14)
def b_rain(t):
    fall(t, [CYAN, BLUE, WHITE], n=24, shape="streak", size=.09)
    ring(t, CYAN, r1=1.7, tube=.05, tilt=1.2, z=-1.6, alpha=.7)
def b_snow(t):
    fall(t, [WHITE, CYAN], n=22, shape="ico", size=.1)
def b_rainbow(t):
    for i, c in enumerate(RAINBOW):
        R = 1.75 - i*.17
        for j in range(14):
            a = j/13*math.pi
            sphere((math.cos(a)*R, 0, -1.15+math.sin(a)*R), .13, c, alpha=.95)
    burst(t, RAINBOW, n=10, size=.08, r1=1.7, up=-1.0)
def b_poison(t):
    for i in range(10):
        ph=(i/10+t*.8)%1
        sphere((math.sin(i*2.9)*.95,0,-1.4+ph*2.9), .2+ph*.3, [GREEN,(.45,.8,.2),VIOLET][i%3], alpha=.6)
    ico((0,0,-1.35), .5, GREEN, alpha=.5, scale=(1.6,.6,.5))
def b_heal(t):
    rise(t, [GREEN, WHITE], n=10, shape="plus", size=.13, spread=1.1, h=3.2)
    ring(t, GREEN, r1=1.5, tube=.07, tilt=1.15, z=-1.5)
def b_shield(t):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=1.35, subdivisions=2)
    ob = bpy.context.object; ob.scale=(1,.75,1.15)
    finish(ob, CYAN, alpha=.3, emit=1.5)
    mod = ob.modifiers.new("w","WIREFRAME"); mod.thickness=.035
    torus((0,0,0), 1.4, .06, WHITE, alpha=.8, rot=(0,0,t*2), scale=(1,1.15,1))
def b_sword(t):
    for i in range(9):
        a = -1.1 + i/8*2.2 + t*.7
        box((math.cos(a)*1.25,0,math.sin(a)*1.25), (.62,.08,.16), [CYAN,WHITE][i%2],
            rot=(0,0,a+math.pi/2))
    segment((-.9,0,-1.15),(.75,0,.95), .07, WHITE)
    burst(t,[CYAN,WHITE],n=10,size=.08,r1=1.8)
def b_punch(t):
    for i in range(7):
        a=i/7*math.tau
        box((math.cos(a)*(0.5+t),0,math.sin(a)*(0.5+t)), (.75,.09,.13), [WHITE,ORANGE][i%2], rot=(0,0,a))
    star((0,0,0), .55+.4*t, GOLD, rot=t*2)
def b_combo_sss(t):
    burst(t, RAINBOW, n=26, shape="box", size=.13, r1=2.0)
    ring(t, GOLD, r1=2.0, tube=.1); ring(max(0,t-.2), VIOLET, r1=1.7, tube=.08)
    star((0,0,.9), .5, GOLD, rot=t*3)
def b_boss_aoe(t):
    ring(t, RED, r1=2.0, tube=.13, tilt=1.2, z=-1.2)
    ring(max(0,t-.25), ORANGE, r1=1.6, tube=.09, tilt=1.2, z=-1.2)
    for i in range(8):
        a=i/8*math.tau; d=1.25
        cone((math.cos(a)*d,0,-1.2+ (0.4+t*.9)), .24, .8+t*1.8, [RED,DARK][i%2],
             rot=(math.sin(a)*.3,-math.cos(a)*.3,0))
    column(t,[RED,VIOLET],r=.55,h=3.0)
def b_gift(t):
    box((0,0,-.55),(1.15,.9,1.0), PINK)
    box((0,0,-.55),(.28,.95,1.05), GOLD); box((0,0,-.55),(1.2,.95,.28), GOLD)
    box((0,0,.08),(1.3,1.0,.3), RED)
    torus((-.32,0,.42),.24,.08,GOLD,rot=(0,.6,0)); torus((.32,0,.42),.24,.08,GOLD,rot=(0,-.6,0))
    burst(t,[PINK,GOLD,WHITE],n=16,size=.1,r1=1.9,up=.5)
def b_fireworks(t):
    burst(t, RAINBOW, n=24, size=.11, r1=1.95)
    for i in range(12):
        a=i/12*math.tau
        segment((math.cos(a)*.3,0,math.sin(a)*.3),(math.cos(a)*(0.7+t*1.1),0,math.sin(a)*(0.7+t*1.1)-t*.5),.035,RAINBOW[i%6])
    sphere((0,0,0),.22,WHITE)
def b_dust(t):
    for i in range(10):
        x=-1.6+i*.35; ph=(i/10+t)%1
        sphere((x,0,-1.25+ph*.55), .3+ph*.42, [TAN,GRAY][i%2], alpha=.5, scale=(1.3,.7,.8))
def b_splash(t):
    for i in range(16):
        a=i/16*math.tau; d=.4+t*1.2
        sphere((math.cos(a)*d,0,-1.2+math.sin(t*math.pi)*(1.3-abs(math.cos(a))*.5)), .13,
               [CYAN,BLUE,WHITE][i%3], alpha=.9)
    ring(t, CYAN, r1=1.8, tube=.07, tilt=1.2, z=-1.35)
def b_electric(t):
    sphere((0,0,0),.5,CYAN,alpha=.85); sphere((0,0,0),.3,WHITE)
    for i in range(5):
        a=i/5*math.tau+t
        lightning(t, CYAN, x0=math.cos(a)*1.05, scale=.42, branches=1)
def b_dark(t):
    sphere((0,0,0),.75+.3*t,DARK,alpha=.96,emit=1.2)
    torus((0,0,0),1.25,.09,VIOLET,alpha=.85,rot=(.5,0,t*3),scale=(1,1,.5))
    burst(t,[VIOLET,DARK],n=14,size=.13,r1=1.8)
def b_holy(t):
    column(t,[WHITE,GOLD],r=.65,h=3.6)
    for i in range(8):
        a=i/8*math.tau
        segment((0,0,.6),(math.cos(a)*1.8,0,.6+math.sin(a)*1.8),.05,GOLD,alpha=.85)
    star((0,0,.6),.5,WHITE,rot=t*2)
def b_vortex(t):
    for i in range(6):
        z=-1.5+i*.55; R=1.35-i*.16
        torus((0,0,z),R,.09,[CYAN,TEAL,WHITE][i%3],alpha=.85,rot=(0,0,t*4+i*.7),scale=(1,1,.42))
    rise(t,[CYAN,WHITE],n=10,size=.08,spread=1.0,h=3.2,sway=.5)
def b_flower(t):
    for i in range(6):
        a=i/6*math.tau+t*.5; d=.62*(0.5+t*.7)
        sphere((math.cos(a)*d,0,math.sin(a)*d),.42,[PINK,(1,.65,.85),VIOLET][i%3],scale=(1,.45,1))
    sphere((0,0,0),.34,GOLD)
    cyl((0,0,-1.25),.07,1.5,GREEN)
    sphere((.32,0,-1.15),.3,GREEN,scale=(1.5,.3,.7))
    burst(t,[PINK,WHITE],n=10,size=.08,r1=1.7)
def b_pet(t):
    ico((0,0,-.15),.55,ORANGE)  # thân thú
    sphere((0,0,.62),.42,ORANGE)  # đầu
    cone((-.3,0,1.05),.16,.42,ORANGE); cone((.3,0,1.05),.16,.42,ORANGE)
    sphere((-.16,-.38,.68),.07,DARK); sphere((.16,-.38,.68),.07,DARK)
    heart((0,-.42,.45),.14,PINK)
    rise(t,[GOLD,PINK,CYAN],n=10,shape="star",size=.09,spread=1.25,h=3.0)
    ring(t,PINK,r1=1.45,tube=.06,tilt=1.15,z=-1.0)

EFFECTS = [
    ("fire", b_fire), ("ice", b_ice), ("lightning", b_lightning), ("wind", b_wind),
    ("shockwave", b_shockwave), ("explosion", b_explosion), ("smoke", b_smoke),
    ("lightbeam", b_lightbeam), ("magic-circle", b_magic_circle), ("aura", b_aura),
    ("levelup", b_levelup), ("money", b_money), ("heart", b_heart), ("star", b_star),
    ("bubble", b_bubble), ("leaves", b_leaves), ("rain", b_rain), ("snow", b_snow),
    ("rainbow", b_rainbow), ("poison", b_poison), ("heal", b_heal), ("shield", b_shield),
    ("sword", b_sword), ("punch", b_punch), ("combo-sss", b_combo_sss),
    ("boss-aoe", b_boss_aoe), ("gift", b_gift), ("fireworks", b_fireworks),
    ("dust", b_dust), ("splash", b_splash), ("electric", b_electric), ("dark", b_dark),
    ("holy", b_holy), ("vortex", b_vortex), ("flower", b_flower), ("pet-spark", b_pet),
]
assert len(EFFECTS) == 36, len(EFFECTS)

for name, fn in EFFECTS:
    for f in range(4):
        sc = clear(); MATS.clear()
        fn(f / 3.0)
        sc.render.filepath = os.path.join(OUT, f"{name}-{f}.png")
        bpy.ops.render.render(write_still=True)
    print("VFX_DONE", name, flush=True)
print("ALL_36_VFX_DONE")

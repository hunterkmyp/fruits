"""과일팡 그림 제작 (Blender 5.x)
사용: blender -b --factory-startup --python make_art.py -- 출력폴더 [fruits|crate|stall] [번호...]
과일 충돌 반지름 = 1, 그림 한 변 = 3 (가운데가 과일 중심)
"""
import bpy, sys, os, math, random
from mathutils import Vector, Matrix, noise
A = sys.argv[sys.argv.index("--") + 1:]
OUT = A[0]; MODE = A[1] if len(A) > 1 else "fruits"; ONLY = [int(a) for a in A[2:]]
WOOD = r"D:\Data\Assets\polyhaven\textures"
os.makedirs(OUT, exist_ok=True)

def lin(h):
    h = h.lstrip("#"); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    try:
        p = bpy.context.preferences.addons["cycles"].preferences
        for t in ("OPTIX", "CUDA"):
            try:
                p.compute_device_type = t; p.get_devices()
                for d in p.devices: d.use = d.type == t
                if any(d.use for d in p.devices): s.cycles.device = "GPU"; break
            except Exception: pass
    except Exception as e: print("gpu", e)
    s.cycles.samples = 128; s.cycles.use_denoising = True
    s.view_settings.view_transform = "Standard"
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True
    return s

def world(col, k):
    b = bpy.context.scene.world.node_tree.nodes["Background"]
    b.inputs[0].default_value = lin(col); b.inputs[1].default_value = k

def area(loc, tgt, size, e, col="#ffffff", spec=1.0):
    l = bpy.data.lights.new("a", "AREA"); l.shape = "DISK"; l.specular_factor = spec; l.size = size; l.energy = e; l.color = lin(col)[:3]
    o = bpy.data.objects.new("a", l); bpy.context.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

class M:
    """재질: 짧게 쓰기 위한 노드 도우미"""
    def __init__(s, rough=.35, sss=.0, coat=.0):
        s.m = bpy.data.materials.new("m"); s.m.use_nodes = True
        s.t = s.m.node_tree; s.b = s.t.nodes["Principled BSDF"]
        s.b.inputs["Roughness"].default_value = rough
        s.b.inputs["Subsurface Weight"].default_value = sss
        s.b.inputs["Subsurface Radius"].default_value = (.2, .08, .05)
        s.b.inputs["Coat Weight"].default_value = coat
        s.b.inputs["Coat Roughness"].default_value = .15
        s.co = s.n("ShaderNodeTexCoord").outputs["Object"]
    def n(s, k, **kw):
        x = s.t.nodes.new(k)
        for a, v in kw.items(): setattr(x, a, v)
        return x
    def l(s, a, b): s.t.links.new(a, b)
    def flat(s, c): s.b.inputs["Base Color"].default_value = lin(c); return s
    def ramp(s, fac, stops):
        r = s.n("ShaderNodeValToRGB"); e = r.color_ramp.elements
        while len(e) < len(stops): e.new(.5)
        for x, (p, c) in zip(e, stops): x.position = p; x.color = lin(c)
        s.l(fac, r.inputs[0]); return r.outputs[0]
    def map(s, scale=(1, 1, 1)):
        m = s.n("ShaderNodeMapping"); m.inputs["Scale"].default_value = scale; s.l(s.co, m.inputs[0]); return m.outputs[0]
    def noise(s, sc, det=3, vec=None):
        x = s.n("ShaderNodeTexNoise"); x.inputs["Scale"].default_value = sc; x.inputs["Detail"].default_value = det
        s.l(vec or s.co, x.inputs["Vector"]); return x.outputs[0]
    def axis(s, a, lo=-1, hi=1):
        x = s.n("ShaderNodeSeparateXYZ"); s.l(s.co, x.inputs[0]); r = s.n("ShaderNodeMapRange")
        r.inputs[1].default_value = lo; r.inputs[2].default_value = hi; s.l(x.outputs[a], r.inputs[0]); return r.outputs[0]
    def math(s, op, a, b):
        x = s.n("ShaderNodeMath", operation=op)
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: s.l(v, x.inputs[i])
        return x.outputs[0]
    def mix(s, f, a, b):
        x = s.n("ShaderNodeMix", data_type="RGBA"); s.l(f, x.inputs[0])
        for i, v in ((6, a), (7, b)):
            if isinstance(v, str): x.inputs[i].default_value = lin(v)
            else: s.l(v, x.inputs[i])
        return x.outputs[2]
    def col(s, o): s.l(o, s.b.inputs["Base Color"]); return s
    def bump(s, h, k=.2, d=.05):
        x = s.n("ShaderNodeBump"); x.inputs["Strength"].default_value = k; x.inputs["Distance"].default_value = d
        s.l(h, x.inputs["Height"]); s.l(x.outputs[0], s.b.inputs["Normal"]); return s

def add(me, mat, name="o", smooth=True):
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    if mat: me.materials.append(mat.m if isinstance(mat, M) else mat)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return o

def ball(f=None, mat=None, seg=128, r=1):
    """구를 만들고 꼭짓점마다 f(단위벡터)->Vector 로 모양을 바꿈"""
    import bmesh
    b = bmesh.new(); bmesh.ops.create_uvsphere(b, u_segments=seg, v_segments=seg // 2, radius=1)
    for v in b.verts: v.co = (f(v.co.copy()) if f else v.co) * r
    me = bpy.data.meshes.new("b"); b.to_mesh(me); b.free(); return add(me, mat)

def tube(pts, rad, mat):
    c = bpy.data.curves.new("c", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 1; c.bevel_resolution = 6; c.use_fill_caps = True
    s = c.splines.new("BEZIER"); s.bezier_points.add(len(pts) - 1)
    for p, q, r in zip(s.bezier_points, pts, rad):
        p.co = q; p.radius = r; p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new("t", c); bpy.context.collection.objects.link(o); c.materials.append(mat.m); return o

def leaf(L, W, mat, bend=.3, cup=.15, n=16, w=8, tip=1.0, thick=.03):
    """+X 로 뻗는 잎, 두께 있음"""
    vs, fs = [], []
    for i in range(n + 1):
        t = i / n; half = W * (math.sin(math.pi * min(1, t ** .8 * .97 + .03)) ** .8) * (1 - .25 * t * tip)
        for j in range(w + 1):
            u = j / w * 2 - 1
            vs.append((L * t, half * u, -bend * L * t * t + cup * half * u * u + .0))
    for i in range(n):
        for j in range(w):
            a = i * (w + 1) + j; fs.append((a, a + 1, a + w + 2, a + w + 1))
    me = bpy.data.meshes.new("l"); me.from_pydata(vs, [], fs); o = add(me, mat)
    m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = thick; m.offset = 0
    m = o.modifiers.new("b", "SUBSURF"); m.levels = m.render_levels = 1
    return o

def place(o, loc, z=0, y=0, x=0):
    o.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(z, 4, "Z") @ Matrix.Rotation(y, 4, "Y") @ Matrix.Rotation(x, 4, "X"); return o

def green(a="#4f9a2f", b="#7cc142"):
    m = M(.45, .1); m.col(m.ramp(m.noise(4), [(.3, a), (.7, b)])); return m
def stemm(c="#7a5a2c"): return M(.7).flat(c)

def dimple(v, depth, width, bot=0.0):
    k = math.hypot(v.x, v.y); r = v.copy()
    if v.z > 0: r.z -= depth * math.exp(-(k / width) ** 2)
    elif bot: r.z += bot * math.exp(-(k / width) ** 2)
    return r

# ---------------------------------------------------------------- 과일
def cherry():
    m = M(.16, .15, .6); m.col(m.ramp(m.axis(2), [(.1, "#8c0626"), (.75, "#d3123a")]))
    ball(lambda v: dimple(Vector((v.x * 1.0, v.y, v.z * .97)), .2, .32), m)
    tube([(0, 0, .72), (.06, 0, 1.0), (.3, 0, 1.36)], (.05, .04, .065), stemm("#6d8f2d"))
    place(leaf(.72, .23, green(), .35), (.12, -.05, 1.1), z=-.15, y=-.05, x=1.0)

def strawberry():
    m = M(.25, .15, .5); m.col(m.ramp(m.axis(2), [(.05, "#d3122e"), (.72, "#f5334a"), (.97, "#ff8f86")]))
    def f(v):
        t = (v.z + 1) / 2; k = .74 + .36 * math.sin(min(1, t * 1.15) * math.pi * .56) - .06 * max(0, t - .8) * 5
        return Vector((v.x * k, v.y * k, v.z * 1.0 - .02))
    body = ball(f, m)
    sm = M(.35).flat("#ffd76a"); ga = math.pi * (3 - math.sqrt(5)); N = 120
    for i in range(N):
        z = 1 - 2 * (i + .5) / N
        if z > .8: continue
        q = math.sqrt(1 - z * z); v = Vector((q * math.cos(i * ga), q * math.sin(i * ga), z)); p = f(v)
        o = ball(lambda u: Vector((u.x * .03, u.y * .018, u.z * .05)), sm, 12)
        nrm = Vector((v.x, v.y, v.z * .7 - .25)).normalized()
        o.matrix_world = Matrix.Translation(p * .995) @ nrm.to_track_quat("Y", "Z").to_matrix().to_4x4()
    g = green("#3f9330", "#70bd3f")
    for i in range(9):
        place(leaf(.7, .19, g, .42, .1, thick=.05), (0, 0, 1.03), z=i * math.tau / 9 + .2, y=.02 + .07 * (i % 2))
    tube([(0, 0, .9), (.03, 0, 1.1), (.12, 0, 1.22)], (.05, .05, .06), g)

def grape():
    m = M(.2, .2, .4); m.col(m.ramp(m.axis(2), [(.1, "#5b2a9c"), (.85, "#9a5be0")]))
    mats = []
    for c in (("#54279a", "#8b4fd6"), ("#6733b0", "#a468ea"), ("#4a2289", "#7d45c8")):
        x = M(.18, .2, .4); x.col(x.ramp(x.axis(2), [(.15, c[0]), (.85, c[1])])); mats.append(x)
    ga = math.pi * (3 - math.sqrt(5)); N = 34; random.seed(3)
    for i in range(N):
        z = 1 - 2 * (i + .5) / N; q = math.sqrt(1 - z * z)
        o = ball(None, mats[i % 3], 40, 1); o.scale = (.345,) * 3
        o.location = Vector((q * math.cos(i * ga), q * math.sin(i * ga), z)) * .66
    ball(None, mats[2], 32, .6)
    tube([(0, 0, .8), (.02, 0, 1.08), (.16, 0, 1.3)], (.06, .05, .07), stemm("#8a6a35"))
    for s in (-1, 1): place(leaf(.72, .3, green(), .4), (.02, -.2, .98), z=(-.25 if s > 0 else math.pi + .25), y=-.1, x=.75 * s)

def orange_like(cols, squash, bump):
    m = M(.35, .15, .25); m.col(m.ramp(m.axis(2), cols))
    if bump:
        v = m.n("ShaderNodeTexVoronoi"); v.inputs["Scale"].default_value = 17; m.l(m.co, v.inputs["Vector"]); m.bump(v.outputs[0], .22, .03)
    return m

def tangerine():
    m = orange_like([(.1, "#f07a08"), (.8, "#ffa31f")], .9, True)
    ball(lambda v: dimple(Vector((v.x * 1.02, v.y * 1.02, v.z * .93)), .1, .28, .05), m)
    g = green("#3f8f33", "#5fae3c")
    for i in range(5): place(leaf(.2, .07, g, .3), (0, 0, .86), z=i * math.tau / 5)
    tube([(0, 0, .82), (0, 0, .95)], (.05, .05), stemm("#5d8a35"))
    place(leaf(.78, .26, green("#3c8a30", "#66b23c"), .3), (.04, -.05, .9), z=-.2, y=-.3, x=.85)

def persimmon():
    m = M(.22, .15, .5); m.col(m.ramp(m.axis(2), [(.05, "#e2470c"), (.85, "#ff7a1c")]))
    def f(v):
        a = math.atan2(v.y, v.x); k = 1 + .035 * math.cos(4 * a) * (1 - v.z * v.z); return dimple(Vector((v.x * 1.03 * k, v.y * 1.03 * k, v.z * .9)), .1, .4)
    ball(f, m)
    g = green("#5d8b34", "#8fb54a")
    for i in range(4): place(leaf(.72, .34, g, .3, -.1, tip=.4, thick=.05), (0, 0, .87), z=i * math.tau / 4 + math.pi / 4 + .15, y=.0)
    tube([(0, 0, .8), (0, 0, 1.0)], (.1, .07), stemm("#6f5a2a"))

def apple():
    m = M(.16, .1, .7); n = m.noise(3, 4, m.map((5, 5, .7)))
    base = m.ramp(n, [(.35, "#c4101f"), (.62, "#e92f36"), (.78, "#ff7a4d")])
    top = m.axis(2, .55, .98); m.col(m.mix(m.math("MULTIPLY", top, .75), base, "#ffc45c"))
    def f(v):
        t = (v.z + 1) / 2; k = .86 + .17 * math.sin(min(1, t * 1.05) * math.pi * .62); return dimple(Vector((v.x * k, v.y * k, v.z * .97)), .26, .3, .1)
    ball(f, m)
    tube([(0, 0, .66), (.03, 0, .95), (.13, 0, 1.24)], (.045, .04, .065), stemm())
    place(leaf(.66, .23, green(), .3), (.06, -.05, .98), z=-.2, y=-.25, x=.9)

def pear():
    m = M(.4, .12, .2); v = m.n("ShaderNodeTexVoronoi"); v.inputs["Scale"].default_value = 13; m.l(m.co, v.inputs["Vector"])
    base = m.ramp(m.axis(2), [(.1, "#d59a3a"), (.9, "#f0c364")])
    sp = m.ramp(v.outputs[0], [(.09, "#ffffff"), (.17, "#000000")]); m.col(m.mix(sp, base, "#fbe7ae"))
    ball(lambda v: dimple(Vector((v.x * 1.01, v.y * 1.01, v.z * .95)), .2, .26, .08), m)
    tube([(0, 0, .7), (-.02, 0, 1.0), (-.12, 0, 1.3)], (.055, .045, .075), stemm("#6b4a22"))

def peach():
    m = M(.55, .25); n = m.noise(1.6, 3)
    a = m.math("ADD", m.math("MULTIPLY", n, .8), m.math("MULTIPLY", m.axis(2), .45))
    m.col(m.ramp(a, [(.4, "#ff7d92"), (.62, "#ffa7a8"), (.85, "#ffd9b0")]))
    m.b.inputs["Sheen Weight"].default_value = .35
    def f(v):
        p = dimple(Vector((v.x * 1.01, v.y, v.z * .98)), .18, .28); 
        if v.y < 0 or v.z > .5: 
            x = v.x + .42 * (1 - max(0, v.z)) ; p *= 1 - .055 * math.exp(-(x / .055) ** 2) * min(1, max(0, v.z + .75) * 1.6)
        return p
    ball(f, m, 256)
    tube([(0, 0, .75), (0, 0, .98)], (.05, .06), stemm())
    for s in (-1, 1): place(leaf(.8, .22, green("#4b9a38", "#86c84e"), .35), (.02 * s, -.08, .92), z=(-.2 if s > 0 else math.pi + .2), y=-.28, x=.9 * s)

def pineapple():
    m = M(.4, .1, .2); m.col(m.ramp(m.axis(2), [(.1, "#e08a12"), (.85, "#ffc72e")]))
    ball(lambda v: Vector((v.x * .9, v.y * .9, v.z * .96)), m)
    pm = M(.35, .1, .3); pm.col(pm.ramp(pm.axis(1, -1.3, .6), [(.05, "#8a5410"), (.35, "#f0a51c"), (1, "#ffd94d")]))
    rows = 9
    for r in range(rows):
        la = -1.2 + 2.4 * r / (rows - 1); c = max(4, round(15 * math.cos(la)))
        for i in range(c):
            a = (i + .5 * (r % 2)) * math.tau / c; v = Vector((math.cos(la) * math.cos(a), math.cos(la) * math.sin(a), math.sin(la)))
            def d(u):
                q = abs(u.x) + abs(u.z); k = 1 / max(.001, (abs(u.x) ** 1.35 + abs(u.z) ** 1.35) ** (1 / 1.35)) * math.hypot(u.x, u.z) if q > .001 else 1
                return Vector((u.x * k * .215, u.y * .11, u.z * k * .2))
            o = ball(d, pm, 24)
            o.matrix_world = Matrix.Translation(Vector((v.x * .9, v.y * .9, v.z * .95))) @ v.to_track_quat("-Y", "Z").to_matrix().to_4x4()
    g = green("#3a8a3a", "#78bb4a")
    for ring, (c, L, t) in enumerate(((9, .55, -.35), (8, .6, -.75), (6, .62, -1.1), (3, .6, -1.4))):
        for i in range(c): place(leaf(L, .12, g, -.15 if ring < 2 else .05, .5), (0, 0, .84), z=(i + ring * .5) * math.tau / c, y=t)

def melon():
    m = M(.5, .1); v = m.n("ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE"); v.inputs["Scale"].default_value = 5.2
    w = m.n("ShaderNodeVectorMath", operation="ADD"); nn = m.n("ShaderNodeTexNoise"); nn.inputs["Scale"].default_value = 5; m.l(m.co, nn.inputs["Vector"])
    s = m.n("ShaderNodeVectorMath", operation="SCALE"); s.inputs["Scale"].default_value = .16; m.l(nn.outputs[1], s.inputs[0]); m.l(m.co, w.inputs[0]); m.l(s.outputs[0], w.inputs[1]); m.l(w.outputs[0], v.inputs["Vector"])
    net = m.ramp(v.outputs[0], [(.035, "#ffffff"), (.085, "#000000")])
    m.col(m.mix(net, m.ramp(m.axis(2), [(.1, "#7dbb52"), (.9, "#a9d86e")]), "#f1f3cf")); m.bump(net, .5, .04)
    ball(lambda v: dimple(Vector((v.x, v.y, v.z * .98)), .06, .3), m)
    s = stemm("#7f9a4a"); tube([(0, 0, .85), (0, 0, 1.14)], (.07, .06), s); tube([(-.3, 0, 1.2), (0, 0, 1.13), (.3, 0, 1.2)], (.06, .055, .06), s)

def watermelon():
    m = M(.22, .05, .5)
    # 세로 줄무늬: 각도 + 잡음
    x = m.n("ShaderNodeSeparateXYZ"); m.l(m.co, x.inputs[0]); a = m.math("ARCTAN2", x.outputs[0], m.math("MULTIPLY", x.outputs[1], -1))
    a = m.math("ADD", a, m.math("MULTIPLY", m.math("SUBTRACT", m.noise(4.5, 5), .5), .55))
    s = m.math("SINE", m.math("MULTIPLY", a, 9), 0); s = m.math("ADD", m.math("MULTIPLY", s, .5), .5)
    m.col(m.ramp(s, [(.0, "#0f5a2c"), (.42, "#15703a"), (.6, "#5fc04e"), (1, "#86d95f")]))
    ball(lambda v: dimple(Vector((v.x * 1.0, v.y, v.z * .98)), .07, .25), m)
    tube([(0, 0, .86), (.03, 0, 1.08), (.2, 0, 1.2), (.24, 0, 1.08)], (.075, .055, .05, .045), stemm("#6f9a3a"))

FR = [cherry, strawberry, grape, tangerine, persimmon, apple, pear, peach, pineapple, melon, watermelon]

def cam(loc, tgt, ortho=None, lens=50):
    c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); bpy.context.collection.objects.link(o); bpy.context.scene.camera = o
    o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    if ortho: c.type = "ORTHO"; c.ortho_scale = ortho
    else: c.lens = lens
    return c

def shoot(name, w, h, transparent=True):
    s = bpy.context.scene; s.render.resolution_x = w; s.render.resolution_y = h; s.render.film_transparent = transparent
    s.render.filepath = os.path.join(OUT, name); bpy.ops.render.render(write_still=True); print("OK", name, flush=True)

def do_fruits():
    for i, f in enumerate(FR):
        if ONLY and i not in ONLY: continue
        reset(); f(); world("#ffffff", .62)
        area((0, -6, 3.2), (0, 0, 0), 5, 275, spec=.12); area((0, -3, -5), (0, 0, 0), 5, 55, "#ffe9d0", 0)
        # 살짝 위에서 내려다봄 → 꼭지가 보임
        cam((0, -8, 1.9), (0, 0, 0), 3); shoot(f"fruit_{i}.png", 640, 640)

def tex(name, scale=1.0, tint=None, rot=0, rough=.75, k=1.0):
    d = os.path.join(WOOD, name, "textures"); m = M(rough)
    g = m.n("ShaderNodeTexCoord").outputs["Object"]; mp = m.n("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (scale,) * 3; mp.inputs["Rotation"].default_value = (0, rot, 0)
    oi = m.n("ShaderNodeObjectInfo"); mu = m.n("ShaderNodeVectorMath", operation="SCALE"); cb = m.n("ShaderNodeCombineXYZ")
    for q in range(3): m.l(oi.outputs["Random"], cb.inputs[q])
    m.l(cb.outputs[0], mu.inputs[0]); mu.inputs["Scale"].default_value = 7; m.l(mu.outputs[0], mp.inputs["Location"]); m.l(g, mp.inputs["Vector"])
    def im(suf, nc):
        p = [f for f in os.listdir(d) if suf in f]
        t = m.n("ShaderNodeTexImage", projection="BOX", projection_blend=.1); t.image = bpy.data.images.load(os.path.join(d, p[0]))
        if nc: t.image.colorspace_settings.name = "Non-Color"
        m.l(mp.outputs[0], t.inputs[0]); return t.outputs[0]
    c = im("_diff_", False); h = m.n("ShaderNodeHueSaturation"); h.inputs["Value"].default_value = k; m.l(c, h.inputs["Color"]); c = h.outputs[0]
    if tint:
        x = m.n("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY"); x.inputs[0].default_value = 1; m.l(c, x.inputs[6]); x.inputs[7].default_value = lin(tint); c = x.outputs[2]
    m.col(c); 
    return m

def box(x0, x1, y0, y1, z0, z1, mat, bev=2.0):
    import bmesh
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1)
    c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    for v in b.verts: v.co = Vector((v.co.x * (x1 - x0), v.co.y * (y1 - y0), v.co.z * (z1 - z0)))
    me = bpy.data.meshes.new("x"); b.to_mesh(me); b.free(); o = add(me, mat, smooth=False); o.location = c
    if bev: m = o.modifiers.new("b", "BEVEL"); m.width = bev; m.segments = 3
    return o

def nail(x, z, y, mat): 
    o = ball(None, mat, 16, 1); o.scale = (.032, .014, .032); o.location = (x, y, z)

def do_crate():
    """안쪽 420×580 (1단위=100px). 그림 범위 x -40~460, 아래로 -20~690"""
    s = reset(); world("#fff4e2", .55)
    w = tex("plywood", .55, "#ffe9c8", 0, k=2.3); w2 = tex("plywood", .55, "#fde0b4", math.pi / 2, k=2.15)
    W, H = 4.2, 5.8; b = .02
    paper = M(.9); n = paper.noise(1.3, 6, paper.map((1, 1, 1))); paper.col(paper.ramp(n, [(.3, "#c9dcf3"), (.7, "#dbe9fa")])); paper.bump(n, .5, .12)
    box(-.05, W + .05, 1.3, 1.36, -.1, H + .0, paper, 0)          # 안쪽 종이 (파란 완충지)
    box(-.05, 0, 0, 1.3, 0, H, paper, 0); box(W, W + .05, 0, 1.3, 0, H, paper, 0); box(0, W, 0, 1.3, -.05, 0, paper, 0)
    for x in (-.36, W + .0): box(x + .0, x + .36, -.12, .14, -.98, H + .14, w2, .03)   # 앞 기둥
    box(-.36, W + .36, -.2, .1, -.98, -.0, w, .035)                                # 앞판 (진화 순서 자리)
    box(-.36, W + .36, 1.3, 1.5, H - .5, H + .02, w, .03)
    nm = M(.35).flat("#8d8f96"); nm.b.inputs["Metallic"].default_value = 1
    for x in (-.18, W + .18):
        for z in (-.2, -.78): nail(x, z, -.205, nm)
        nail(x, H - .1, -.125, nm)
    area((-1.5, -5, 9), (2.1, 0, 3), 3.5, 620, "#fff0d8"); area((6, -8, 3), (2.1, 0, 2.5), 5, 200)
    cx = 2.1; top = H + .2; bot = -1.1; cz = (top + bot) / 2
    c = cam((cx, -12, cz), (cx, 0, cz), max(5.0, top - bot)); s.cycles.samples = 160
    shoot("crate.png", 1000, 1420)

def do_stall():
    s = reset(); world("#cfe6f2", .55); random.seed(11)
    tile = M(.35); br = tile.n("ShaderNodeTexBrick"); br.offset = 0; br.inputs["Scale"].default_value = 1.6; br.inputs["Mortar Size"].default_value = .012
    br.inputs["Brick Width"].default_value = .5; br.inputs["Row Height"].default_value = .5
    for q, c in (("Color1", "#2f9a86"), ("Color2", "#278a7c"), ("Mortar", "#c7e4dc")): br.inputs[q].default_value = lin(c)
    mp = tile.n("ShaderNodeMapping"); mp.inputs["Rotation"].default_value = (math.pi / 2, 0, 0); tile.l(tile.co, mp.inputs[0]); tile.l(mp.outputs[0], br.inputs["Vector"]); tile.col(br.outputs[0])
    box(-16, 16, 4, 4.2, -4, 12, tile, 0)
    w = tex("plywood", .5, "#ffe3b8", 0, k=1.9); protos = []
    # 과일 원본(저해상도 묶음)
    for f in FR:
        before = set(bpy.data.objects); f(); obs = [o for o in bpy.data.objects if o not in before]
        c = bpy.data.collections.new(f.__name__)
        for o in obs: bpy.context.collection.objects.unlink(o); c.objects.link(o)
        protos.append(c)
    def put(i, loc, r):
        e = bpy.data.objects.new("i", None); e.instance_type = "COLLECTION"; e.instance_collection = protos[i]; bpy.context.collection.objects.link(e)
        e.location = loc; e.scale = (r,) * 3; e.rotation_euler = (random.uniform(-.5, .5), random.uniform(-.5, .5), random.uniform(-.4, .4))
    R = [.17, .2, .27, .27, .3, .32, .36, .34, .42, .46, .62]
    rows = [(0.0, 0.0, [3, 5, 1, 10, 7, 4, 9]), (2.5, 1.5, [6, 2, 8, 9, 3, 0, 5]), (5.0, 2.7, [10, 7, 4, 5, 2, 6, 1])]
    for z, y, kinds in rows:
        box(-16, 16, y - .1, y + 1.7, z - .75, z - .6, w, .02)
        for c, k in enumerate(kinds):
            x0 = -11.4 + c * 3.3; x1 = x0 + 3.05
            box(x0, x1, y - .1, y, z - .6, z + .12, w, .02); box(x0, x0 + .1, y, y + 1.6, z - .6, z + .2, w, .02); box(x1 - .1, x1, y, y + 1.6, z - .6, z + .2, w, .02)
            r = R[k]; nx = int(2.8 / (2 * r)); ny = max(1, int(1.5 / (1.8 * r)))
            for a in range(ny):
                for i in range(nx - a % 2):
                    put(k, (x0 + .13 + r + (i + .5 * (a % 2)) * 2.8 / nx + random.uniform(-.03, .03), y + .12 + r + a * 1.7 * r, z - .02 + (r - .3) * .5 + a * .95 * r + random.uniform(0, .04)), r)
    # 줄무늬 천막
    for i in range(34):
        c = M(.8).flat("#f4f7f2" if i % 2 else "#e8443a"); x = -13.6 + i * .8
        vs = []; 
        for t in range(13):
            q = t / 12; vs += [(x, -2.6 + 6 * q * 1.0, 7.1 + 1.9 * q), (x + .8, -2.6 + 6 * q, 7.1 + 1.9 * q)]
        n = len(vs); 
        for t in range(9): a = math.pi * t / 8; vs.append((x + .4 - .4 * math.cos(a), -2.6, 6.75 - .32 * math.sin(a)))
        fs = [(2 * t, 2 * t + 1, 2 * t + 3, 2 * t + 2) for t in range(12)] + [tuple([0] + list(range(n, n + 9)) + [1])]
        me = bpy.data.meshes.new("aw"); me.from_pydata(vs, [], fs); add(me, c, smooth=False)
    # 전구
    em = M(); em.b.inputs["Emission Color"].default_value = lin("#ffd58a"); em.b.inputs["Emission Strength"].default_value = 2.2; wire = M(.6).flat("#26302e")
    for x in (-8, -4, 4, 8):
        o = ball(lambda v: Vector((v.x, v.y, v.z * 1.2)), em, 32, .2); o.location = (x, -.9, 5.55); tube([(x, -.9, 5.75), (x, -.9, 7.3)], (.04, .04), wire)
        l = bpy.data.lights.new("p", "POINT"); l.energy = 90; l.color = lin("#ffd9a0")[:3]; l.shadow_soft_size = .4; q = bpy.data.objects.new("p", l); q.location = (x, -1.4, 5.3); bpy.context.collection.objects.link(q)
    area((-6, -12, 9), (0, 1, 2), 8, 2300, "#fff3df")
    c = cam((0, -17, 4.6), (0, 0, 3.55), None, 36); c.dof.use_dof = True; c.dof.focus_distance = 11; c.dof.aperture_fstop = .22
    s.cycles.samples = 200; shoot("stall.png", 2200, 1375, False)

{"fruits": do_fruits, "crate": do_crate, "stall": do_stall}[MODE]()

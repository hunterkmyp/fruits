"""과일팡 그림 제작 (Blender 5.x)
사용: blender -b --factory-startup --python make_art.py -- 출력폴더 [fruits|crate|stall] [번호...]
과일 충돌 반지름 = 1, 그림 한 변 = 3 (가운데가 과일 중심)
"""
import bpy, sys, os, math, random
from mathutils import Vector, Matrix, noise
A = sys.argv[sys.argv.index("--") + 1:]
OUT = os.path.abspath(A[0]); MODE = A[1] if len(A) > 1 else "fruits"; ONLY = [int(a) for a in A[2:]]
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

# ---------------------------------------------------------------- 얼굴 자리 (카메라에서 본 좌표: u 오른쪽, v 위)
CD = Vector((0, -8, 1.9)).normalized(); CR = Vector((1, 0, 0)); CU = CR.cross(-CD).normalized()
SKIN = {}   # 지금 만드는 과일의 볼 색 · 위치
# 과일별: ink 눈·입 색, glow 눈 아래쪽 빛, blush 볼 색, e 눈 크기, x 눈 간격, v 얼굴 높이, mouth 평소 입
LOOK = [
    dict(ink="#3d0713", glow="#a3203f", blush="#f2476c", e=.185, x=.36, v=-.12, mouth="o"),
    dict(ink="#4a0a18", glow="#b52a48", blush="#ff8790", e=.172, x=.35, v=-.06, mouth="w", lash=1),
    dict(ink="#26104d", glow="#7443c4", blush="#e58af0", e=.158, x=.30, v=-.14, mouth="smile"),
    dict(ink="#4f2005", glow="#b8590f", blush="#ff7440", e=.165, x=.38, v=-.12, mouth="w"),
    dict(ink="#4a1606", glow="#b0431a", blush="#ff5136", e=.162, x=.40, v=-.16, mouth="smile", brow=1),
    dict(ink="#450a10", glow="#ab2a30", blush="#ff7a70", e=.160, x=.37, v=-.12, mouth="open"),
    dict(ink="#472a0a", glow="#a4691f", blush="#ff9a52", e=.155, x=.38, v=-.12, mouth="smile"),
    dict(ink="#571a2a", glow="#c25370", blush="#ff5f86", e=.158, x=.37, v=-.14, mouth="w", lash=1),
    dict(ink="#4a2705", glow="#ad6c10", blush="#ff8a3c", e=.155, x=.35, v=-.12, mouth="open"),
    dict(ink="#25400f", glow="#5b8f2c", blush="#ffa08c", e=.155, x=.38, v=-.12, mouth="smile", zen=1),
    dict(ink="#0f3018", glow="#2f8a45", blush="#ff8f80", e=.155, x=.38, v=-.16, mouth="open"),
    dict(ink="#2a0f06", glow="#8a4a1e", blush="#e8743c", e=.165, x=.29, v=-.10, mouth="smile", mad=1),   # 밤송이 (배틀 공격)
]

def skin(m, c, blush=True):
    """바탕색 c 에 볼 홍조를 스며들게 함"""
    if not blush or not SKIN: m.col(c); return m
    g = m.n("ShaderNodeNewGeometry").outputs["Position"]
    def dot(v):
        x = m.n("ShaderNodeVectorMath", operation="DOT_PRODUCT"); m.l(g, x.inputs[0]); x.inputs[1].default_value = v; return x.outputs["Value"]
    u = m.math("ABSOLUTE", dot(CR), 0); v = dot(CU); L = SKIN
    a = m.math("DIVIDE", m.math("SUBTRACT", u, L["x"] + L["e"] * 1.35), .19); b = m.math("DIVIDE", m.math("SUBTRACT", v, L["v"] - L["e"] * 1.35), .125)
    d = m.math("ADD", m.math("MULTIPLY", a, a), m.math("MULTIPLY", b, b)); k = m.math("MULTIPLY", m.math("EXPONENT", m.math("MULTIPLY", d, -1.0), 0), .85)
    if isinstance(c, str): x = m.n("ShaderNodeRGB"); x.outputs[0].default_value = lin(c); c = x.outputs[0]
    m.col(m.mix(k, c, L["blush"])); return m

def clear(m, fac, r0=.5, r1=.85):
    """얼굴 둘레에서 무늬를 지움"""
    if not SKIN: return fac
    g = m.n("ShaderNodeNewGeometry").outputs["Position"]
    def dot(v):
        x = m.n("ShaderNodeVectorMath", operation="DOT_PRODUCT"); m.l(g, x.inputs[0]); x.inputs[1].default_value = v; return x.outputs["Value"]
    a = m.math("DIVIDE", dot(CR), 1.25); b = m.math("DIVIDE", m.math("SUBTRACT", dot(CU), SKIN["v"] - .06), .8)
    d = m.math("SQRT", m.math("ADD", m.math("MULTIPLY", a, a), m.math("MULTIPLY", b, b)), 0)
    r = m.n("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP"); r.inputs[1].default_value = r0; r.inputs[2].default_value = r1; m.l(d, r.inputs[0])
    front = m.math("GREATER_THAN", dot(CD), 0); keep = m.math("SUBTRACT", 1, m.math("MULTIPLY", front, m.math("SUBTRACT", 1, r.outputs[0])))
    return m.math("MULTIPLY", fac, keep)

def soft(): return M(.55, .22)      # 말랑한 피부

# ---------------------------------------------------------------- 과일 (말랑한 인형 느낌: 둥근 몸, 단순한 무늬, 통통한 잎)
G1, G2 = "#58b04a", "#8fd666"
def cleaf(L=.5, W=.24, a=G1, b=G2, bend=.25): m = M(.6, .15); m.col(m.ramp(m.axis(0, 0, L), [(0, a), (1, b)])); return leaf(L, W, m, bend, .12, thick=.1)

def cherry():
    m = soft(); skin(m, m.ramp(m.axis(2), [(.0, "#b30f3c"), (.9, "#d92a58")])); ball(lambda v: dimple(Vector((v.x * 1.01, v.y, v.z * .96)), .16, .34), m)
    tube([(0, 0, .72), (.05, 0, 1.0), (.24, 0, 1.32)], (.07, .06, .085), M(.6).flat("#79b04a")); place(cleaf(.6), (.1, -.05, 1.08), z=-.15, y=-.1, x=1.0)

def strawberry():
    m = soft(); skin(m, m.ramp(m.axis(2), [(.0, "#f5304f"), (.65, "#ff5a6e"), (.98, "#ff9d9a")]))
    def f(v):
        t = (v.z + 1) / 2; k = .8 + .27 * math.sin(min(1, t * 1.15) * math.pi * .56) - .05 * max(0, t - .8) * 5
        return Vector((v.x * k, v.y * k, v.z * .97))
    ball(f, m); sm = M(.5).flat("#ffe08a"); ga = math.pi * (3 - math.sqrt(5)); N = 62
    for i in range(N):
        z = 1 - 2 * (i + .5) / N; q = math.sqrt(1 - z * z); v = Vector((q * math.cos(i * ga), q * math.sin(i * ga), z)); p = f(v)
        if z > .72 or (p.dot(CD) > 0 and (p.dot(CR) / .72) ** 2 + ((p.dot(CU) + .12) / .36) ** 2 < 1): continue
        o = ball(lambda u: Vector((u.x * .04, u.y * .02, u.z * .06)), sm, 16); o.matrix_world = Matrix.Translation(p * .995) @ Vector((v.x, v.y, v.z * .7 - .2)).normalized().to_track_quat("Y", "Z").to_matrix().to_4x4()
    for i in range(6): place(cleaf(.62, .27, bend=.5), (0, 0, .97), z=i * math.tau / 6 + .26, y=.05)
    tube([(0, 0, .88), (.02, 0, 1.08), (.08, 0, 1.2)], (.08, .075, .09), M(.6).flat("#79b04a"))

def grape():
    ga = math.pi * (3 - math.sqrt(5)); N = 26; mats = []
    for c in (("#8250d6", "#a877f0"), ("#8f5de2", "#b98cf7"), ("#7747c9", "#9f6de8")): x = soft(); x.col(x.ramp(x.axis(2), [(.1, c[0]), (.9, c[1])])); mats.append(x)
    for i in range(N):
        z = 1 - 2 * (i + .5) / N; q = math.sqrt(1 - z * z); o = ball(None, mats[i % 3], 48); o.scale = (.36,) * 3; o.location = Vector((q * math.cos(i * ga), q * math.sin(i * ga), z)) * .65
    ball(None, mats[2], 32, .62)
    m = soft(); skin(m, m.ramp(m.axis(2), [(.1, "#9766e8"), (.9, "#bd92fa")])); o = ball(lambda v: Vector((v.x * 1.06, v.y, v.z * .94)), m); o.scale = (.7,) * 3; o.location = CD * .5 + CU * SKIN.get("v", 0) * .9   # 얼굴이 되는 큰 알
    tube([(0, 0, .8), (.02, 0, 1.08), (.12, 0, 1.26)], (.08, .07, .09), stemm("#a07a48"))
    for s in (-1, 1): place(cleaf(.62, .3), (.02, -.15, .98), z=(-.25 if s > 0 else math.pi + .25), y=-.1, x=.75 * s)

def tangerine():
    m = soft(); skin(m, m.ramp(m.axis(2), [(.0, "#ff9420"), (.9, "#ffb547")])); v = m.n("ShaderNodeTexVoronoi"); v.inputs["Scale"].default_value = 9; m.l(m.co, v.inputs["Vector"]); m.bump(clear(m, v.outputs[0]), .1, .03)
    ball(lambda v: dimple(Vector((v.x * 1.03, v.y * 1.02, v.z * .93)), .09, .3), m)
    tube([(0, 0, .8), (0, 0, .98)], (.08, .09), M(.6).flat("#79b04a")); place(cleaf(.66, .28), (.05, -.05, .92), z=-.2, y=-.3, x=.85)

def persimmon():
    m = soft(); skin(m, m.ramp(m.axis(2), [(.0, "#f9651f"), (.9, "#ff8a3d")]))
    def f(v):
        a = math.atan2(v.y, v.x); k = 1 + .03 * math.cos(4 * a) * (1 - v.z * v.z); return dimple(Vector((v.x * 1.04 * k, v.y * 1.04 * k, v.z * .9)), .08, .4)
    ball(f, m)
    for i in range(4): place(cleaf(.62, .34, "#7ab356", "#a5d47a", .32), (0, 0, .89), z=i * math.tau / 4 + math.pi / 4)
    tube([(0, 0, .82), (0, 0, 1.04)], (.12, .1), stemm("#a07a48"))

def apple():
    m = soft(); skin(m, m.ramp(m.axis(2), [(.0, "#e4303c"), (.62, "#f4484c"), (.98, "#ffb066")]))
    def f(v):
        t = (v.z + 1) / 2; k = .9 + .12 * math.sin(min(1, t * 1.05) * math.pi * .62); return dimple(Vector((v.x * k, v.y * k, v.z * .97)), .24, .32, .08)
    ball(f, m); tube([(0, 0, .66), (.03, 0, .95), (.11, 0, 1.2)], (.065, .06, .085), stemm("#a07a48")); place(cleaf(.58, .27), (.07, -.05, .98), z=-.2, y=-.25, x=.9)

def pear():
    m = soft(); v = m.n("ShaderNodeTexVoronoi"); v.inputs["Scale"].default_value = 7; m.l(m.co, v.inputs["Vector"]); sp = m.ramp(v.outputs[0], [(.09, "#ffffff"), (.13, "#000000")])
    skin(m, m.mix(clear(m, sp), m.ramp(m.axis(2), [(.0, "#f0b850"), (.9, "#ffd67e")]), "#fff0c2"))
    ball(lambda v: dimple(Vector((v.x * 1.02, v.y * 1.01, v.z * .95)), .18, .3), m); tube([(0, 0, .7), (-.02, 0, .98), (-.1, 0, 1.24)], (.07, .065, .095), stemm("#a07a48")); place(cleaf(.5, .24), (0, -.05, 1.0), z=-.1, y=-.3, x=.9)

def peach():
    m = soft(); a = m.math("ADD", m.axis(2), m.math("MULTIPLY", m.math("SUBTRACT", m.noise(1.2, 1), .5), .35)); skin(m, m.ramp(a, [(.1, "#ff8fa6"), (.5, "#ffb3b8"), (.95, "#ffdcc0")])); m.b.inputs["Sheen Weight"].default_value = .3
    def f(v):
        p = dimple(Vector((v.x * 1.02, v.y, v.z * .97)), .2, .3); x = v.x; return p * (1 - .06 * math.exp(-(x / .1) ** 2) * max(0, min(1, (v.z - .42) * 3)))
    ball(f, m, 192); tube([(0, 0, .7), (0, 0, .98)], (.07, .08), stemm("#a07a48"))
    for s in (-1, 1): place(cleaf(.62, .26), (.02 * s, -.08, .92), z=(-.2 if s > 0 else math.pi + .2), y=-.28, x=.9 * s)

def pineapple():
    m = soft(); x = m.n("ShaderNodeSeparateXYZ"); m.l(m.co, x.inputs[0]); an = m.math("ARCTAN2", x.outputs[0], m.math("MULTIPLY", x.outputs[1], -1)); h = m.math("MULTIPLY", m.math("ARCSINE", m.math("DIVIDE", x.outputs[2], .97), 0), 1.25)
    def line(w): return m.math("ABSOLUTE", m.math("SINE", m.math("MULTIPLY", w, 4), 0), 0)
    q = m.math("MINIMUM", line(m.math("ADD", an, h)), line(m.math("SUBTRACT", an, h))); g = m.ramp(q, [(.0, "#ffffff"), (.3, "#000000")]); g = clear(m, g)
    skin(m, m.mix(m.math("MULTIPLY", g, .75), m.ramp(m.axis(2), [(.0, "#ffbb2b"), (.9, "#ffdb5c")]), "#eb9420")); m.bump(m.math("MULTIPLY", g, -1), .55, .09)
    ball(lambda v: Vector((v.x * .98, v.y * .98, v.z * .97)), m)
    for ring, (c, L, t) in enumerate(((7, .5, -.35), (6, .56, -.8), (3, .56, -1.3))):
        for i in range(c): place(cleaf(L, .17, bend=.0 if ring < 2 else .05), (0, 0, .86), z=(i + ring * .5) * math.tau / c + .2, y=t)

def melon():
    m = soft(); v = m.n("ShaderNodeTexVoronoi", feature="DISTANCE_TO_EDGE"); v.inputs["Scale"].default_value = 2.7; m.l(m.co, v.inputs["Vector"])
    net = clear(m, m.ramp(v.outputs[0], [(.03, "#ffffff"), (.065, "#000000")]), .55, .8); skin(m, m.mix(net, m.ramp(m.axis(2), [(.0, "#a5d86c"), (.9, "#c8ee93")]), "#f6fadb")); m.bump(net, .35, .05)
    ball(lambda v: dimple(Vector((v.x, v.y, v.z * .98)), .06, .3), m); s = M(.6).flat("#8fbf5c")
    tube([(0, 0, .85), (0, 0, 1.14)], (.09, .08), s); tube([(-.26, 0, 1.2), (0, 0, 1.13), (.26, 0, 1.2)], (.09, .075, .09), s)

def watermelon():
    m = soft(); x = m.n("ShaderNodeSeparateXYZ"); m.l(m.co, x.inputs[0]); a = m.math("ARCTAN2", x.outputs[0], m.math("MULTIPLY", x.outputs[1], -1))
    wob = m.math("MULTIPLY", m.math("SINE", m.math("MULTIPLY", x.outputs[2], 13), 0), .07); c = m.math("COSINE", m.math("MULTIPLY", a, 8), 0)
    # 줄무늬: 얼굴 쪽에서는 앞머리처럼 뾰족하게 끝남
    k = m.math("ADD", m.math("MULTIPLY", c, .5), m.math("ADD", wob, .5)); w = m.ramp(clear(m, k, .44, .74), [(.5, "#000000"), (.54, "#ffffff")])
    skin(m, m.mix(w, m.ramp(m.axis(2), [(.0, "#74cc58"), (.9, "#98e274")]), "#2f9a4e"))
    ball(lambda v: dimple(Vector((v.x * 1.0, v.y, v.z * .98)), .06, .25), m); tube([(0, 0, .86), (.03, 0, 1.08), (.2, 0, 1.2), (.25, 0, 1.07)], (.095, .075, .07, .065), M(.6).flat("#79b04a"))

# ---------------------------------------------------------------- 얼굴: 과일 표면에 붙은 입체
def hit(u, v):
    dg = bpy.context.evaluated_depsgraph_get(); ok, p, n, *_ = bpy.context.scene.ray_cast(dg, CR * u + CU * v + CD * 5, -CD)
    return (p, n) if ok else (CR * u + CU * v, CD.copy())

def lineon(pts, w, mat, lift=.0):
    q = [hit(*p)[0] + CD * lift for p in pts]; return tube(q, [w] * len(q), mat)

def patch(pts, mat, lift):
    """(u, v) 테두리를 표면에 붙인 얇은 판"""
    n = len(pts); cu = sum(p[0] for p in pts) / n; cv = sum(p[1] for p in pts) / n; vs = []; R = 6
    for r in range(1, R + 1): vs += [hit(cu + (p[0] - cu) * r / R, cv + (p[1] - cv) * r / R)[0] + CD * lift for p in pts]
    c = len(vs); vs.append(hit(cu, cv)[0] + CD * lift); fs = [(c, i, (i + 1) % n) for i in range(n)]
    for r in range(R - 1): fs += [(r * n + i, (r + 1) * n + i, (r + 1) * n + (i + 1) % n, r * n + (i + 1) % n) for i in range(n)]
    me = bpy.data.meshes.new("p"); me.from_pydata(vs, [], fs); return add(me, mat)

def make_face(L, mood):
    before = set(bpy.data.objects); jobs = []; e, X, V = L["e"], L["x"], L["v"]; w = .021 + e * .08
    ink = M(.4).flat(L["ink"]); wh = M(.4).flat("#ffffff"); wh.b.inputs["Emission Color"].default_value = (1, 1, 1, 1); wh.b.inputs["Emission Strength"].default_value = .9
    eye = M(.22); eye.col(eye.ramp(eye.axis(2), [(.08, L["glow"]), (.5, L["ink"])]))
    kind = {"normal": "zen" if L.get("zen") else "bead", "blink": "zen", "joy": "happy", "worry": "bead", "dizzy": "spin", "held": "bead", "pal": "bead"}[mood]
    arc = lambda cu, cv, a, b, t0, t1, n=9: [(cu + a * math.cos(t0 + (t1 - t0) * i / (n - 1)), cv + b * math.sin(t0 + (t1 - t0) * i / (n - 1))) for i in range(n)]
    P = math.pi; todo = []   # 표면 자리를 모두 잰 뒤에 물체를 만듦 (서로 가리지 않게)
    for s in (-1, 1):
        if kind == "zen": todo.append(("l", arc(s * X, V + e * .25, e * .95, e * .7, P * 1.1, P * 1.9), w))
        elif kind == "happy": todo.append(("l", arc(s * X, V - e * .4, e * .95, e * 1.05, P * .92, P * .08), w * 1.1))
        elif kind == "spin": todo.append(("l", [(s * X + e * 1.15 * i / 26 * math.cos(i * .55 * s), V + e * 1.15 * i / 26 * math.sin(i * .55 * s)) for i in range(27)], w * .8))
        else:
            k = {"pal": 1.12, "held": 1.06, "worry": 1.05}.get(mood, 1); p, n = hit(s * X, V); n = (n * .55 + CD * .45).normalized(); a, b, d = e * .92 * k, e * 1.12 * k, e * .34
            todo.append(("e", p, n, a, b, d))
            if L.get("lash"): todo.append(("l", [(s * (X + a * .78), V + b * .55), (s * (X + a * 1.12), V + b * .72), (s * (X + a * 1.38), V + b * 1.0)], w * .7))
        if L.get("mad") and mood in ("normal", "held", "blink", "pal"):
            todo.append(("l", [(s * (X - e * .75), V + e * 1.25), (s * X, V + e * 1.6), (s * (X + e * .7), V + e * 1.85)], w * .95))
        if (L.get("brow") and mood in ("normal", "held", "blink")) or mood == "worry":
            todo.append(("l", [(s * (X - e * .5), V + e * 1.85), (s * X, V + e * 1.72), (s * (X + e * .5), V + e * 1.45)], w * .75))
    m = {"normal": L["mouth"], "blink": L["mouth"], "joy": "laugh", "worry": "wave", "dizzy": "o", "held": "open", "pal": "open"}[mood]; y = V - e * .72; z = max(e, .17)
    if m == "smile": todo.append(("l", arc(0, y + z * .1, z * .55, z * .5, P * 1.08, P * 1.92), w * .9))
    elif m == "w": todo.append(("l", arc(-z * .36, y, z * .36, z * .42, P, P * 2, 7) + arc(z * .36, y, z * .36, z * .42, P, P * 2, 7)[1:], w * .85))
    elif m == "wave": todo.append(("l", [(z * (-.7 + 1.4 * i / 12), y - z * .15 + z * .15 * math.sin(i * P / 3)) for i in range(13)], w * .85))
    elif m == "o": todo.append(("p", arc(0, y - z * .25, z * .3, z * .36, 0, P * 2 * 23 / 24, 24), None))
    else:
        a, b = (z * .95, z * 1.25) if m == "laugh" else (z * .62, z * .85); rim = arc(0, y + z * .12, a, b, P, P * 2, 21) + [(a * (1 - 2 * i / 8), y + z * .12 - b * .06 * math.sin(P * i / 8)) for i in range(1, 8)]
        low = arc(0, y + z * .12, a * .97, b * .97, P * 1.2, P * 1.8, 15); hi = [(low[-1][0] * (1 - 2 * i / 10), low[-1][1] + b * .12 * math.sin(P * i / 10)) for i in range(1, 10)]; todo.append(("p", rim, low + hi))
    if mood == "worry": p, n = hit(X + e * 1.5, V + e * 2.1); todo.append(("d", p, n))
    res = []
    for t in todo:   # 자리 재기
        if t[0] == "l": res.append(("l", [hit(*q)[0] for q in t[1]], t[2]))
        elif t[0] == "p": res.append(t)
        else: res.append(t)
    dark = M(.6).flat("#7a1428"); tong = M(.5).flat("#ff8090")
    for t in res:      # 판(입)은 표면을 다시 재므로 먼저
        if t[0] == "p":
            ps = [hit(*q)[0] for q in t[1]]; a = patch(t[1], dark, .012); a.hide_set(True)
            if t[2]: patch(t[2], tong, .02).hide_set(True)
            tube(ps + ps[:1], [w * .62] * (len(ps) + 1), ink)
    for t in res:
        if t[0] == "l": tube(t[1], [t[2]] * len(t[1]), ink)
        elif t[0] == "e":
            _, p, n, a, b, d = t; q = Matrix.Translation(p) @ (-n).to_track_quat("Y", "Z").to_matrix().to_4x4(); o = ball(None, eye, 64); o.matrix_world = q @ Matrix.Diagonal((a, d, b, 1))
            big = mood in ("pal", "held")
            for u, v, r in ((-.3, .4, .42 if big else .34), (.34, -.36, .2 if big else .15)) + (((-.42, -.4, .12),) if mood in ("worry", "pal") else ()):
                y0 = -d * math.sqrt(1 - u * u - v * v) - .001; c = ball(None, wh, 24); c.matrix_world = q @ Matrix.Translation((u * a, y0, v * b)) @ Matrix.Diagonal((r * a, .012, r * a * 1.1, 1))
        elif t[0] == "d":
            dm = M(.15, 0, .5).flat("#8fdcff"); o = ball(lambda v: Vector((v.x * (1 - .55 * max(0, v.z)) , v.y, v.z * (1.45 if v.z > 0 else 1))), dm, 32); o.matrix_world = Matrix.Translation(t[1] + CD * .02) @ Matrix.Diagonal((.075, .05, .085, 1))
    return [o for o in bpy.data.objects if o not in before]

MOODS = ["normal", "joy", "worry", "dizzy", "held", "pal", "blink"]
def burr():
    """가시 껍질 사이로 알밤이 얼굴을 내민 모습"""
    ball(None, M(.7).flat("#8f8a3a"), 64, .74); sp = M(.6); sp.col(sp.ramp(sp.axis(2, 0, 1), [(.1, "#7f8a34"), (1, "#d3cf78")]))
    ga = math.pi * (3 - math.sqrt(5)); N = 330; random.seed(5)
    for i in range(N):
        z = 1 - 2 * (i + .5) / N; q = math.sqrt(1 - z * z); v = Vector((q * math.cos(i * ga), q * math.sin(i * ga), z))
        if v.dot(CD) > .52: continue
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=.07, radius2=.008, depth=1); o = bpy.context.object; o.data.transform(Matrix.Translation((0, 0, .5))); o.data.materials.append(sp.m)
        d = (v + Vector([random.uniform(-.16, .16) for _ in range(3)])).normalized(); o.matrix_world = Matrix.Translation(v * .68) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4() @ Matrix.Diagonal((1, 1, random.uniform(.3, .38), 1))
    m = M(.38, .12); skin(m, m.ramp(m.axis(2), [(.0, "#8e4320"), (.7, "#b9622f"), (1, "#d98a4a")])); o = ball(lambda v: Vector((v.x * 1.04, v.y, v.z * (.95 + .1 * max(0, v.z)))), m); o.scale = (.66,) * 3; o.location = CD * .36

FR = [cherry, strawberry, grape, tangerine, persimmon, apple, pear, peach, pineapple, melon, watermelon, burr]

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
        s = reset(); SKIN.clear(); SKIN.update(LOOK[i]); f(); world("#ffffff", .66)
        area((0, -6, 4.2), (0, 0, 0), 6, 270, "#fff6ec", 0); area((0, -3, -5), (0, 0, 0), 5, 70, "#ffe3d6", 0)
        cam((0, -8, 1.9), (0, 0, 0), 3); bpy.context.view_layer.update(); shoot(f"fruit_{i}.png", 640, 640)   # 얼굴 없는 몸 (볼 홍조 포함)
        for m in MOODS:
            obs = make_face(LOOK[i], m); shoot(f"face_{i}_{m}.png", 640, 640)
            for o in obs: bpy.data.objects.remove(o)
            bpy.context.view_layer.update()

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
    SKIN.clear()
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

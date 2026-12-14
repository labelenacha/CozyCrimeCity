"""
Ejecutar dentro de Blender después de `cat_texture.py`:
    exec(open("<repo>/art/blender/characters/cat_rig.py").read())

Crea el esqueleto de cuadrúpedo "cat_rig", asigna pesos por zona (cabeza, cuerpo, cola, cuatro
patas) y genera los clips del juego: idle, walk, run, jump, fall, land (CLAUDE.md §2).
Posiciones medidas sobre la hoja de referencia (1 px = 5 mm). El gato mira a -Y (Blender).
"""
import bpy, math
from mathutils import Vector

FPS = 30
scn = bpy.data.scenes["cat"]
scn.render.fps = FPS
coll = bpy.data.collections["cat_model"]
mesh_obj = bpy.data.objects["cat"]

# ---------------------------------------------------------------- esqueleto
for o in list(coll.objects):
    if o.type == 'ARMATURE':
        bpy.data.objects.remove(o, do_unlink=True)
CLIPS = ('idle', 'walk', 'run', 'jump', 'fall', 'land')
for a in list(bpy.data.actions):
    if a.name in CLIPS or a.name.startswith("cat_"):
        bpy.data.actions.remove(a)

arm_data = bpy.data.armatures.new("cat_rig")
rig = bpy.data.objects.new("cat_rig", arm_data)
coll.objects.link(rig)

# Patas: (x, y) de cadera/hombro y pie
LEGS = {
    'leg.FL': (0.055, -0.03),
    'leg.FR': (-0.07, -0.15),
    'leg.BL': (0.08, 0.14),
    'leg.BR': (-0.085, 0.3),
}
HIP_Z = 0.21
FEET = {'leg.FL': (0.054, -0.035), 'leg.FR': (-0.065, -0.2), 'leg.BL': (0.076, 0.114), 'leg.BR': (-0.086, 0.335)}  # medidos en la malla

BONES = {
    # nombre: (cabeza, cola, padre)
    'root': ((0, 0, 0), (0, -0.12, 0), None),
    'body': ((0, 0.27, 0.3), (0, -0.12, 0.33), 'root'),
    'head': ((0, -0.1, 0.42), (0, -0.16, 0.64), 'body'),
    'tail.1': ((0, 0.29, 0.32), (0, 0.35, 0.43), 'body'),
    'tail.2': ((0, 0.35, 0.43), (0, 0.39, 0.53), 'tail.1'),
    'tail.3': ((0, 0.39, 0.53), (0, 0.42, 0.66), 'tail.2'),
}
for name, (x, y) in LEGS.items():
    BONES[name] = ((x, y, HIP_Z), (FEET[name][0], FEET[name][1], 0.01), 'body')

bpy.context.view_layer.objects.active = rig
prev_scene = bpy.context.window.scene
bpy.context.window.scene = scn
for o in scn.objects:
    o.select_set(False)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones
for name, (h, t, parent) in BONES.items():
    b = eb.new(name)
    b.head, b.tail = Vector(h), Vector(t)
    b.roll = 0
    if parent:
        b.parent = eb[parent]
for name in ('tail.2', 'tail.3'):
    eb[name].use_connect = True
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- pesos por zona
me = mesh_obj.data
mesh_obj.vertex_groups.clear()
groups = {n: mesh_obj.vertex_groups.new(name=n) for n in BONES if n != 'root'}


def smooth(a, b, x):
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def leg_dist(n, p):
    t = min(max((HIP_Z - p.z) / (HIP_Z - 0.02), 0.0), 1.0)
    hx, hy = LEGS[n]
    fx, fy = FEET[n]
    cx, cy = hx + (fx - hx) * t, hy + (fy - hy) * t
    return math.hypot(p.x - cx, p.y - cy)


TAIL_PTS = [Vector((0, 0.29, 0.32)), Vector((0, 0.35, 0.43)), Vector((0, 0.39, 0.53)), Vector((0, 0.42, 0.66))]

for v in me.vertices:
    p = v.co
    w = {}
    # cola: detrás del lomo y por encima de la grupa
    if p.y > 0.24 and p.z > 0.27 and abs(p.x) < 0.07:
        t = smooth(0.27, 0.33, p.z) * smooth(0.24, 0.29, p.y)
        seg = 'tail.1' if p.z < 0.43 else ('tail.2' if p.z < 0.53 else 'tail.3')
        w[seg] = t
        w['body'] = 1 - t
    # patas: solo vértices cerca del eje (inclinado) de cada pata, por debajo de la panza
    elif p.z < 0.24 and min(leg_dist(n, p) for n in LEGS) < 0.1:
        leg = min(LEGS, key=lambda n: leg_dist(n, p))
        t = (1 - smooth(0.13, 0.2, p.z)) * (1 - smooth(0.07, 0.1, leg_dist(leg, p)))
        w[leg] = t
        w['body'] = 1 - t
    # cabeza
    else:
        t = smooth(0.37, 0.45, p.z) * (1 - smooth(-0.04, 0.04, p.y))
        w['head'] = t
        w['body'] = 1 - t
    for n, val in w.items():
        if val > 0.001:
            groups[n].add([v.index], val, 'REPLACE')

for m in list(mesh_obj.modifiers):
    if m.type == 'ARMATURE':
        mesh_obj.modifiers.remove(m)
mod = mesh_obj.modifiers.new("armature", 'ARMATURE')
mod.object = rig
mesh_obj.parent = rig

# ---------------------------------------------------------------- animaciones
rig.animation_data_create()
for pb in rig.pose.bones:
    pb.rotation_mode = 'XYZ'

PAIRS = {'leg.FL': 0.0, 'leg.BR': 0.0, 'leg.FR': math.pi, 'leg.BL': math.pi}


def new_action(name, frames, loop=True):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    act.use_frame_range = True
    act.frame_start, act.frame_end = 0, frames
    act.use_cyclic = loop
    rig.animation_data.action = act
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    return act


def key(f, bone, loc=None, rot=None, scale=None):
    pb = rig.pose.bones[bone]
    if loc is not None:
        pb.location = loc
        pb.keyframe_insert('location', frame=f)
    if rot is not None:
        pb.rotation_euler = rot
        pb.keyframe_insert('rotation_euler', frame=f)
    if scale is not None:
        pb.scale = scale
        pb.keyframe_insert('scale', frame=f)


def cycle(name, frames, leg_amp, bob, tail_amp, head_amp, gait='walk', step=2):
    new_action(name, frames)
    for f in range(0, frames + 1, step):
        ph = 2 * math.pi * f / frames
        for leg, off in PAIRS.items():
            if gait == 'run':   # galope: delanteras juntas, traseras juntas
                off = 0.0 if leg.startswith('leg.F') else math.pi * 0.85
            key(f, leg, rot=(leg_amp * math.sin(ph + off), 0, 0))
        key(f, 'body', loc=(0, 0, abs(math.sin(ph)) * bob),
            rot=(0.08 * math.sin(ph) if gait == 'run' else 0, 0, 0.03 * math.sin(ph)))
        key(f, 'head', rot=(head_amp * math.sin(2 * ph), 0, 0))
        for i, tb in enumerate(('tail.1', 'tail.2', 'tail.3')):
            key(f, tb, rot=(0, 0, tail_amp * math.sin(ph - i * 0.6)))


# idle: respirar, mirar a los lados, colita que se mece
new_action('idle', 90)
for f in range(0, 91, 3):
    ph = 2 * math.pi * f / 90
    key(f, 'body', scale=(1 + 0.02 * math.sin(2 * ph), 1, 1 + 0.02 * math.sin(2 * ph)))
    key(f, 'head', rot=(0.04 * math.sin(2 * ph), 0.18 * math.sin(ph), 0))
    for i, tb in enumerate(('tail.1', 'tail.2', 'tail.3')):
        key(f, tb, rot=(0, 0, 0.25 * math.sin(ph * 2 - i * 0.7)))
    for leg in LEGS:
        key(f, leg, rot=(0, 0, 0))

cycle('walk', 24, leg_amp=0.45, bob=0.012, tail_amp=0.2, head_amp=0.04)
cycle('run', 14, leg_amp=0.75, bob=0.03, tail_amp=0.12, head_amp=0.06, gait='run')

# jump: estirado hacia arriba, patas delanteras adelante, traseras atrás, cola arriba
new_action('jump', 8, loop=False)
for f, k in ((0, 0.0), (8, 1.0)):
    key(f, 'body', rot=(-0.25 * k, 0, 0), loc=(0, 0, 0))
    key(f, 'leg.FL', rot=(-0.9 * k, 0, 0)); key(f, 'leg.FR', rot=(-0.9 * k, 0, 0))
    key(f, 'leg.BL', rot=(0.8 * k, 0, 0)); key(f, 'leg.BR', rot=(0.8 * k, 0, 0))
    key(f, 'tail.1', rot=(-0.4 * k, 0, 0))
    key(f, 'head', rot=(0.15 * k, 0, 0))

# fall: patas abiertas hacia abajo, cola levantada
new_action('fall', 20)
for f in (0, 10, 20):
    s = 0.05 * math.sin(math.pi * f / 10)
    key(f, 'body', rot=(0.15, 0, 0))
    key(f, 'leg.FL', rot=(-0.35 - s, 0, 0)); key(f, 'leg.FR', rot=(-0.35 + s, 0, 0))
    key(f, 'leg.BL', rot=(0.3 + s, 0, 0)); key(f, 'leg.BR', rot=(0.3 - s, 0, 0))
    key(f, 'tail.1', rot=(-0.5, 0, 0)); key(f, 'tail.2', rot=(-0.3, 0, 0))
    key(f, 'head', rot=(-0.1, 0, 0))

# land: aplastón y recuperación
new_action('land', 10, loop=False)
for f, sq in ((0, 0.78), (4, 0.9), (10, 1.0)):
    key(f, 'root', scale=(1 / math.sqrt(sq), 1 / math.sqrt(sq), sq))
    key(f, 'head', rot=(0.2 * (1 - sq) * 4, 0, 0))

rig.animation_data.action = bpy.data.actions["idle"]
bpy.context.window.scene = prev_scene if prev_scene else scn
CAT_RIG = {"bones": len(arm_data.bones), "actions": sorted(a.name for a in bpy.data.actions if a.name in CLIPS)}

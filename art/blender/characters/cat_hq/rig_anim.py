"""(Blender) Esqueleto cuadrúpedo, pesos automáticos y clips del gato.

Clips (nombres de CLAUDE.md / src/systems/locomotion.ts): idle, walk, run, jump, fall, land.
El gato mira a -Y. Las rotaciones se piden en ejes del MUNDO y se convierten al espacio de cada
hueso (rot()), así no dependen del "roll" de los huesos.
"""
import math

import bpy
from mathutils import Quaternion, Vector

FPS = 30
TAIL = [(0.255, 0.405), (0.300, 0.500), (0.316, 0.600), (0.305, 0.690), (0.335, 0.785)]
FRONT_X, BACK_X, FRONT_Y, BACK_Y = 0.100, 0.125, -0.180, 0.195

# nombre: (cabeza, cola, padre, deforma)
BONES = {
    'root': ((0, 0, 0), (0, 0.12, 0), None, False),
    'hips': ((0, 0.17, 0.34), (0, 0.02, 0.36), 'root', True),
    'spine': ((0, 0.02, 0.36), (0, -0.17, 0.39), 'hips', True),
    'neck': ((0, -0.17, 0.39), (0, -0.22, 0.52), 'spine', True),
    'head': ((0, -0.22, 0.52), (0, -0.24, 0.80), 'neck', True),
}
for side, sx in (('l', 1), ('r', -1)):
    BONES[f'ear_{side}'] = ((sx * 0.160, -0.205, 0.78), (sx * 0.185, -0.205, 0.90), 'head', True)
    fx, bx = sx * FRONT_X, sx * BACK_X
    BONES[f'arm_{side}'] = ((fx, FRONT_Y, 0.33), (fx, FRONT_Y, 0.17), 'spine', True)
    BONES[f'forearm_{side}'] = ((fx, FRONT_Y, 0.17), (fx, FRONT_Y, 0.045), f'arm_{side}', True)
    BONES[f'hand_{side}'] = ((fx, FRONT_Y, 0.045), (fx, FRONT_Y - 0.07, 0.03), f'forearm_{side}', True)
    BONES[f'thigh_{side}'] = ((bx, BACK_Y, 0.33), (bx, BACK_Y + 0.02, 0.17), 'hips', True)
    BONES[f'shin_{side}'] = ((bx, BACK_Y + 0.02, 0.17), (bx, BACK_Y, 0.045), f'thigh_{side}', True)
    BONES[f'foot_{side}'] = ((bx, BACK_Y, 0.045), (bx, BACK_Y - 0.07, 0.03), f'shin_{side}', True)
for i in range(len(TAIL) - 1):
    (y0, z0), (y1, z1) = TAIL[i], TAIL[i + 1]
    BONES[f'tail_{i}'] = ((0, y0, z0), (0, y1, z1), 'hips' if i == 0 else f'tail_{i - 1}', True)

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def build_rig(cat: bpy.types.Object) -> bpy.types.Object:
    old = bpy.data.objects.get('cat_rig')
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    cat.modifiers.clear()
    cat.vertex_groups.clear()
    cat.parent = None
    arm = bpy.data.armatures.new('cat_rig')
    rig = bpy.data.objects.new('cat_rig', arm)
    bpy.context.collection.objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (h, t, parent, deform) in BONES.items():
        b = arm.edit_bones.new(name)
        b.head, b.tail = h, t
        b.roll = 0
        b.use_deform = deform
        if parent:
            b.parent = arm.edit_bones[parent]
            b.use_connect = Vector(arm.edit_bones[parent].tail) == Vector(h) and name != 'hips'
    bpy.ops.object.mode_set(mode='OBJECT')
    # Pesos automáticos (calor), malla hija del esqueleto.
    bpy.ops.object.select_all(action='DESELECT')
    cat.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    fix_ear_weights(cat)
    return rig


# Cráneo (CRANIUM de build_blockout.py): los pesos automáticos le dan a las orejas parte de la cabeza,
# y al mover la oreja se infla el costado del cráneo. Las orejas solo mueven lo que sobresale del cráneo.
SKULL_C, SKULL_R = Vector((0, -0.215, 0.705)), Vector((0.25, 0.19, 0.13))


def fix_ear_weights(cat: bpy.types.Object) -> None:
    head = cat.vertex_groups['head']
    for side in ('l', 'r'):
        ear = cat.vertex_groups[f'ear_{side}']
        for v in cat.data.vertices:
            try:
                w = ear.weight(v.index)
            except RuntimeError:
                continue
            f = sum(((v.co[i] - SKULL_C[i]) / SKULL_R[i]) ** 2 for i in range(3))
            keep = min(1.0, max(0.0, (f - 1.05) / 0.3))  # 0 dentro del cráneo, 1 en la oreja
            keep *= min(1.0, max(0.0, (v.co.z - 0.74) / 0.06))  # y solo sobre la base de la oreja
            if keep < 1.0:
                ear.add([v.index], w * keep, 'REPLACE')
                head.add([v.index], w * (1 - keep), 'ADD')


def rot(pb: bpy.types.PoseBone, *pairs: tuple[Vector, float]) -> Quaternion:
    """Cuaternión local del hueso para una rotación dada en ejes del mundo (grados)."""
    m = pb.bone.matrix_local.to_3x3().inverted()
    q = Quaternion()
    for axis, deg in pairs:
        q = Quaternion(m @ axis, math.radians(deg)) @ q
    return q


def key(rig, frame: int, poses: dict, root_loc=(0, 0, 0)) -> None:
    """poses: hueso → lista de (eje_mundo, grados). Huesos no listados vuelven a reposo."""
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = rot(pb, *poses.get(pb.name, []))
        pb.keyframe_insert('rotation_quaternion', frame=frame)
        if pb.name == 'root':
            m = pb.bone.matrix_local.to_3x3().inverted()
            pb.location = m @ Vector(root_loc)
            pb.keyframe_insert('location', frame=frame)


def new_action(rig, name: str):
    act = bpy.data.actions.get(name)
    if act:
        bpy.data.actions.remove(act)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    return act


def legs_pose(t: float, amp: float, lift: float, phases: dict) -> dict:
    """Patas: balanceo adelante/atrás + flexión al levantar. t en [0,1)."""
    p = {}
    for leg, ph in phases.items():
        s = math.sin(2 * math.pi * (t + ph))
        up = max(0.0, math.cos(2 * math.pi * (t + ph)))  # fase de vuelo
        front = leg.startswith('f')
        side = leg[-1]
        a, b, c = ('arm', 'forearm', 'hand') if front else ('thigh', 'shin', 'foot')
        # ángulo negativo en X = pie hacia -Y (adelante)
        p[f'{a}_{side}'] = [(X, -amp * s)]
        p[f'{b}_{side}'] = [(X, lift * up * (1 if front else -0.6))]
        p[f'{c}_{side}'] = [(X, -lift * 0.5 * up)]
    return p


def merge(*ds: dict) -> dict:
    out: dict = {}
    for d in ds:
        for k, v in d.items():
            out.setdefault(k, []).extend(v)
    return out


def tail_wave(t: float, amp: float, base_up: float = 0) -> dict:
    return {f'tail_{i}': [(Y, amp * math.sin(2 * math.pi * t - i * 0.7)), (X, -base_up if i == 0 else 0)]
            for i in range(len(TAIL) - 1)}


def anim_walk(rig) -> None:
    n = 16
    new_action(rig, 'walk')
    phases = {'bl': 0.0, 'fl': 0.25, 'br': 0.5, 'fr': 0.75}  # secuencia lateral
    for f in range(n + 1):
        t = f / n
        bob = 0.012 * math.cos(4 * math.pi * t)
        p = merge(legs_pose(t, 26, 40, phases), tail_wave(t, 10),
                  {'head': [(X, 3 * math.sin(4 * math.pi * t))],
                   'spine': [(Z, 4 * math.sin(2 * math.pi * t))],
                   'hips': [(Z, -4 * math.sin(2 * math.pi * t))]})
        key(rig, f + 1, p, (0, 0, bob))


def anim_run(rig) -> None:
    n = 12
    new_action(rig, 'run')
    phases = {'fl': 0.0, 'fr': 0.08, 'bl': 0.5, 'br': 0.58}  # galope: delanteras juntas, traseras juntas
    for f in range(n + 1):
        t = f / n
        flex = math.sin(2 * math.pi * t)
        p = merge(legs_pose(t, 32, 45, phases), tail_wave(t, 8, base_up=-15),
                  {'spine': [(X, 8 * flex)], 'hips': [(X, -8 * flex)], 'neck': [(X, -4 * flex)],
                   'ear_l': [(X, -20)], 'ear_r': [(X, -20)]})
        key(rig, f + 1, p, (0, 0, 0.04 * max(0.0, math.sin(2 * math.pi * t)) - 0.01))


def anim_idle(rig) -> None:
    n = 60
    new_action(rig, 'idle')
    for f in range(n + 1):
        t = f / n
        breathe = math.sin(2 * math.pi * t)
        twitch = 18 if 34 <= f <= 38 else 0
        p = merge(tail_wave(t, 14),
                  {'spine': [(X, 1.5 * breathe)], 'neck': [(X, -1.5 * breathe)],
                   'head': [(Y, 4 * math.sin(2 * math.pi * t + 1.0))],
                   'ear_l': [(Y, -twitch)], 'ear_r': [(Y, 2 * breathe)]})
        key(rig, f + 1, p, (0, 0, 0.004 * breathe))


def anim_jump(rig) -> None:
    new_action(rig, 'jump')
    crouch = {'arm_l': [(X, 15)], 'arm_r': [(X, 15)], 'forearm_l': [(X, -30)], 'forearm_r': [(X, -30)],
              'thigh_l': [(X, -20)], 'thigh_r': [(X, -20)], 'shin_l': [(X, 35)], 'shin_r': [(X, 35)],
              'head': [(X, 8)], **tail_wave(0, 0, base_up=10)}
    stretch = {'arm_l': [(X, -55)], 'arm_r': [(X, -55)], 'forearm_l': [(X, 25)], 'forearm_r': [(X, 25)],
               'thigh_l': [(X, 50)], 'thigh_r': [(X, 50)], 'shin_l': [(X, -10)], 'shin_r': [(X, -10)],
               'spine': [(X, -6)], 'head': [(X, -10)], 'ear_l': [(X, -25)], 'ear_r': [(X, -25)],
               **tail_wave(0, 0, base_up=-30)}
    key(rig, 1, {}, (0, 0, 0))
    key(rig, 3, crouch, (0, 0, -0.05))
    key(rig, 7, stretch, (0, 0, 0.02))
    key(rig, 10, stretch, (0, 0, 0.02))


def anim_fall(rig) -> None:
    n = 16
    new_action(rig, 'fall')
    for f in range(n + 1):
        t = f / n
        w = 6 * math.sin(2 * math.pi * t)
        p = merge({'arm_l': [(X, -35 + w)], 'arm_r': [(X, -35 - w)], 'forearm_l': [(X, 10)], 'forearm_r': [(X, 10)],
                   'thigh_l': [(X, 25 - w)], 'thigh_r': [(X, 25 + w)],
                   'spine': [(X, 4)], 'head': [(X, -6)], 'ear_l': [(X, -35)], 'ear_r': [(X, -35)]},
                  tail_wave(t, 12, base_up=20))
        key(rig, f + 1, p, (0, 0, 0))


def anim_land(rig) -> None:
    new_action(rig, 'land')
    squash = {'arm_l': [(X, 12)], 'arm_r': [(X, 12)], 'forearm_l': [(X, -28)], 'forearm_r': [(X, -28)],
              'thigh_l': [(X, -18)], 'thigh_r': [(X, -18)], 'shin_l': [(X, 32)], 'shin_r': [(X, 32)],
              'head': [(X, 10)], 'ear_l': [(Y, -15)], 'ear_r': [(Y, 15)], **tail_wave(0, 0, base_up=-10)}
    key(rig, 1, squash, (0, 0, -0.06))
    key(rig, 4, squash, (0, 0, -0.045))
    key(rig, 8, {}, (0, 0, 0))


def main() -> dict:
    sc = bpy.context.scene
    sc.render.fps = FPS
    cat = bpy.data.objects['cat']
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    rig = build_rig(cat)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')
    for fn, cyclic in ((anim_idle, True), (anim_walk, True), (anim_run, True),
                       (anim_jump, False), (anim_fall, True), (anim_land, False)):
        fn(rig)
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.animation_data.action = bpy.data.actions['idle']
    unweighted = sum(1 for v in cat.data.vertices if not v.groups)
    bpy.ops.wm.save_mainfile()
    return {'bones': len(rig.data.bones), 'unweighted_verts': unweighted,
            'groups': len(cat.vertex_groups),
            'actions': [a.name for a in bpy.data.actions]}


result = main()

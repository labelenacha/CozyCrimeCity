"""(Blender) Esqueleto BÍPEDO, pesos automáticos y clips del gato de pie.

Clips (nombres de CLAUDE.md / src/systems/locomotion.ts): idle, walk, run, jump, fall, land.
El gato mira a -Y. Las rotaciones se piden en ejes del MUNDO y se convierten al espacio de cada
hueso (rot()), así no dependen del "roll" de los huesos.

Convenciones de signo (rotación en X del mundo):
- pierna o brazo que cuelga: ángulo negativo = mano/pie hacia adelante (-Y);
- columna o cabeza: ángulo positivo = se inclina hacia adelante.
"""
import math

import bpy
from mathutils import Quaternion, Vector

FPS = 30
TAIL = [(0.150, 0.200), (0.215, 0.270), (0.250, 0.370), (0.270, 0.450), (0.330, 0.550)]

# nombre: (cabeza, cola, padre, deforma)
BONES = {
    'root': ((0, 0, 0), (0, 0.12, 0), None, False),
    'hips': ((0, 0.010, 0.200), (0, 0.010, 0.340), 'root', True),
    'spine': ((0, 0.010, 0.340), (0, -0.010, 0.500), 'hips', True),
    'neck': ((0, -0.010, 0.500), (0, -0.020, 0.580), 'spine', True),
    'head': ((0, -0.020, 0.580), (0, -0.020, 0.900), 'neck', True),
}
for side, sx in (('l', 1), ('r', -1)):
    BONES[f'ear_{side}'] = ((sx * 0.160, -0.040, 0.880), (sx * 0.190, -0.040, 1.000), 'head', True)
    BONES[f'upper_arm_{side}'] = ((sx * 0.130, -0.010, 0.485), (sx * 0.215, -0.055, 0.405), 'spine', True)
    BONES[f'forearm_{side}'] = ((sx * 0.215, -0.055, 0.405), (sx * 0.278, -0.095, 0.325), f'upper_arm_{side}', True)
    BONES[f'hand_{side}'] = ((sx * 0.278, -0.095, 0.325), (sx * 0.300, -0.110, 0.265), f'forearm_{side}', True)
    BONES[f'thigh_{side}'] = ((sx * 0.095, 0.010, 0.220), (sx * 0.095, 0.000, 0.120), 'hips', True)
    BONES[f'shin_{side}'] = ((sx * 0.095, 0.000, 0.120), (sx * 0.095, 0.000, 0.045), f'thigh_{side}', True)
    BONES[f'foot_{side}'] = ((sx * 0.095, 0.000, 0.045), (sx * 0.100, -0.130, 0.030), f'shin_{side}', True)
for i in range(len(TAIL) - 1):
    (y0, z0), (y1, z1) = TAIL[i], TAIL[i + 1]
    BONES[f'tail_{i}'] = ((0, y0, z0), (0, y1, z1), 'hips' if i == 0 else f'tail_{i - 1}', True)

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))

# Cráneo (CRANIUM de build_blockout.py): las orejas solo mueven lo que sobresale del cráneo.
SKULL_C, SKULL_R = Vector((0, -0.030, 0.825)), Vector((0.230, 0.160, 0.125))
EAR_BASE_Z = 0.875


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
    bpy.ops.object.select_all(action='DESELECT')
    cat.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    fix_ear_weights(cat)
    return rig


def fix_ear_weights(cat: bpy.types.Object) -> None:
    """Los pesos automáticos le dan a las orejas parte del cráneo: al moverlas se inflaría la cabeza."""
    head = cat.vertex_groups['head']
    for side in ('l', 'r'):
        ear = cat.vertex_groups[f'ear_{side}']
        for v in cat.data.vertices:
            try:
                w = ear.weight(v.index)
            except RuntimeError:
                continue
            f = sum(((v.co[i] - SKULL_C[i]) / SKULL_R[i]) ** 2 for i in range(3))
            keep = min(1.0, max(0.0, (f - 1.05) / 0.3))
            keep *= min(1.0, max(0.0, (v.co.z - EAR_BASE_Z) / 0.04))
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


def merge(*ds: dict) -> dict:
    out: dict = {}
    for d in ds:
        for k, v in d.items():
            out.setdefault(k, []).extend(v)
    return out


def raise_arm(side: str, deg: float) -> tuple[Vector, float]:
    """Abre el brazo hacia el costado (positivo = más arriba)."""
    return (Y, -deg if side == 'l' else deg)


def tail_wave(t: float, amp: float, lift: float = 0) -> dict:
    """lift > 0 levanta la cola hacia atrás/arriba."""
    return {f'tail_{i}': [(Z, amp * math.sin(2 * math.pi * t - i * 0.7)), (X, -lift if i == 0 else 0)]
            for i in range(len(TAIL) - 1)}


def gait(t: float, leg_amp: float, knee: float, arm_amp: float, elbow: float) -> dict:
    """Ciclo bípedo: piernas alternadas, brazos opuestos a las piernas. t en [0,1)."""
    p = {}
    for side, ph in (('l', 0.0), ('r', 0.5)):
        s = math.sin(2 * math.pi * (t + ph))
        swing = max(0.0, math.cos(2 * math.pi * (t + ph)))  # pie en el aire, yendo hacia adelante
        p[f'thigh_{side}'] = [(X, -leg_amp * s - 0.4 * knee * swing)]
        p[f'shin_{side}'] = [(X, knee * swing)]
        p[f'foot_{side}'] = [(X, -0.4 * knee * swing + 0.3 * leg_amp * s)]
        p[f'upper_arm_{side}'] = [(X, arm_amp * s), raise_arm(side, -8)]
        p[f'forearm_{side}'] = [(X, -elbow)]
    return p


def anim_idle(rig) -> None:
    n = 60
    new_action(rig, 'idle')
    for f in range(n + 1):
        t = f / n
        b = math.sin(2 * math.pi * t)
        twitch = 18 if 34 <= f <= 38 else 0
        p = merge(tail_wave(t, 12),
                  {'spine': [(X, 1.5 * b)], 'neck': [(X, -1.0 * b)],
                   'head': [(Y, 4 * math.sin(2 * math.pi * t + 1.0))],
                   'upper_arm_l': [raise_arm('l', -10 + 2 * b)], 'upper_arm_r': [raise_arm('r', -10 + 2 * b)],
                   'forearm_l': [(X, -10)], 'forearm_r': [(X, -10)],
                   'ear_l': [(Y, -twitch)], 'ear_r': [(Y, 2 * b)]})
        key(rig, f + 1, p, (0, 0, 0.004 * b))


def anim_walk(rig) -> None:
    n = 16
    new_action(rig, 'walk')
    for f in range(n + 1):
        t = f / n
        p = merge(gait(t, 28, 45, 26, 20), tail_wave(t, 10),
                  {'hips': [(Z, 6 * math.sin(2 * math.pi * t))],
                   'spine': [(Z, -8 * math.sin(2 * math.pi * t)), (X, 4)],
                   'head': [(Z, 3 * math.sin(2 * math.pi * t))]})
        key(rig, f + 1, p, (0, 0, 0.018 * abs(math.cos(2 * math.pi * t)) - 0.01))


def anim_run(rig) -> None:
    n = 12
    new_action(rig, 'run')
    for f in range(n + 1):
        t = f / n
        p = merge(gait(t, 40, 75, 40, 70), tail_wave(t, 8, lift=25),
                  {'hips': [(Z, 8 * math.sin(2 * math.pi * t))],
                   'spine': [(Z, -10 * math.sin(2 * math.pi * t)), (X, 14)],
                   'neck': [(X, -8)], 'ear_l': [(X, 20)], 'ear_r': [(X, 20)]})
        key(rig, f + 1, p, (0, 0, 0.035 * abs(math.sin(2 * math.pi * t)) - 0.015))


def anim_jump(rig) -> None:
    new_action(rig, 'jump')
    crouch = {'thigh_l': [(X, -45)], 'thigh_r': [(X, -45)], 'shin_l': [(X, 80)], 'shin_r': [(X, 80)],
              'foot_l': [(X, -35)], 'foot_r': [(X, -35)], 'spine': [(X, 15)],
              'upper_arm_l': [(X, 35)], 'upper_arm_r': [(X, 35)], **tail_wave(0, 0, lift=-10)}
    stretch = {'thigh_l': [(X, 10)], 'thigh_r': [(X, -15)], 'shin_l': [(X, 20)], 'shin_r': [(X, 50)],
               'foot_l': [(X, 30)], 'foot_r': [(X, 10)], 'spine': [(X, -6)], 'head': [(X, -8)],
               'upper_arm_l': [(X, -150)], 'upper_arm_r': [(X, -150)],
               'forearm_l': [(X, -15)], 'forearm_r': [(X, -15)],
               'ear_l': [(X, 25)], 'ear_r': [(X, 25)], **tail_wave(0, 0, lift=35)}
    key(rig, 1, {}, (0, 0, 0))
    key(rig, 3, crouch, (0, 0, -0.07))
    key(rig, 7, stretch, (0, 0, 0.02))
    key(rig, 10, stretch, (0, 0, 0.02))


def anim_fall(rig) -> None:
    n = 16
    new_action(rig, 'fall')
    for f in range(n + 1):
        t = f / n
        w = 10 * math.sin(2 * math.pi * t)
        p = merge({'upper_arm_l': [raise_arm('l', 60 + w)], 'upper_arm_r': [raise_arm('r', 60 - w)],
                   'forearm_l': [(X, -20)], 'forearm_r': [(X, -20)],
                   'thigh_l': [(X, -20 + w)], 'thigh_r': [(X, -10 - w)], 'shin_l': [(X, 30)], 'shin_r': [(X, 25)],
                   'head': [(X, -6)], 'ear_l': [(X, 35)], 'ear_r': [(X, 35)]},
                  tail_wave(t, 15, lift=40))
        key(rig, f + 1, p, (0, 0, 0))


def anim_land(rig) -> None:
    new_action(rig, 'land')
    squash = {'thigh_l': [(X, -40)], 'thigh_r': [(X, -40)], 'shin_l': [(X, 70)], 'shin_r': [(X, 70)],
              'foot_l': [(X, -30)], 'foot_r': [(X, -30)], 'spine': [(X, 14)], 'head': [(X, 6)],
              'upper_arm_l': [raise_arm('l', 25)], 'upper_arm_r': [raise_arm('r', 25)],
              'ear_l': [(Y, -15)], 'ear_r': [(Y, 15)], **tail_wave(0, 0, lift=-10)}
    key(rig, 1, squash, (0, 0, -0.06))
    key(rig, 4, squash, (0, 0, -0.05))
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
    for fn in (anim_idle, anim_walk, anim_run, anim_jump, anim_fall, anim_land):
        fn(rig)
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.animation_data.action = bpy.data.actions['idle']
    unweighted = sum(1 for v in cat.data.vertices if not v.groups)
    bpy.ops.wm.save_mainfile()
    return {'bones': len(rig.data.bones), 'unweighted_verts': unweighted,
            'groups': len(cat.vertex_groups), 'actions': sorted(a.name for a in bpy.data.actions)}


result = main()

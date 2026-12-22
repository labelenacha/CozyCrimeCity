"""(Blender headless) Aplica textura, renderiza color_check.png (igual que cat_biped), riggea y exporta GLB."""
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Quaternion, Vector

REPO = Path('/home/labelenacha/CrimeCozyCity')
FPS = 30
TARGET_PX_H = 682
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def apply_material(obj: bpy.types.Object, char_dir: Path, cid: str) -> None:
    tex_path = str(char_dir / 'textures' / f'{cid}_albedo.png')
    img = bpy.data.images.load(tex_path, check_existing=True)
    img.filepath = tex_path
    img.reload()
    mat = bpy.data.materials.get(f'{cid}_mat') or bpy.data.materials.new(f'{cid}_mat')
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.interpolation = 'Linear'
    bsdf.inputs['Roughness'].default_value = 0.9
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def render_previews(char_dir: Path, target_h: float) -> None:
    K = target_h / TARGET_PX_H
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.color_type = 'TEXTURE'
    sh.light = 'STUDIO'
    sh.show_object_outline = False
    sh.background_type = 'VIEWPORT'
    sh.background_color = (1, 1, 1)
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.get('view_cam') or bpy.data.objects.new('view_cam', bpy.data.cameras.new('view_cam'))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 50
    sc.camera = cam

    zc = (700 - 360) * K
    views = {
        'front': ((0, -5, zc), (90, 0, 0), 720 * K, (700, 720)),
        'side': ((5, 0, zc), (90, 0, 90), 720 * K, (700, 720)),
        'back': ((0, 5, zc), (90, 0, 180), 720 * K, (700, 720)),
    }
    yaw, pitch, d = math.radians(45), math.radians(35.264), 6
    views['iso'] = (
        (d * math.cos(pitch) * math.sin(yaw), -d * math.cos(pitch) * math.cos(yaw), 0.45 * target_h + d * math.sin(pitch)),
        (90 - 35.264, 0, 45),
        1.45 * target_h,
        (600, 600),
    )
    views['iso_back'] = (
        (-d * math.cos(pitch) * math.sin(yaw), d * math.cos(pitch) * math.cos(yaw), 0.45 * target_h + d * math.sin(pitch)),
        (90 - 35.264, 0, 225),
        1.45 * target_h,
        (600, 600),
    )
    prev_dir = char_dir / '_preview'
    prev_dir.mkdir(exist_ok=True)
    for name, (loc, rot, scale, (w, h)) in views.items():
        cam.location = loc
        cam.rotation_euler = Euler([math.radians(a) for a in rot])
        cam.data.ortho_scale = scale
        sc.render.resolution_x, sc.render.resolution_y = w, h
        sc.render.filepath = str(prev_dir / f'tex_{name}.png')
        bpy.ops.render.render(write_still=True)


def build_bones(spec: dict) -> tuple[dict, int]:
    h = float(spec['target_height'])
    head_z = float(spec['head_z'])
    neck_z = float(spec['neck']['loc'][2]) if spec.get('neck') else head_z - 0.03
    lx, ly, lz = spec['leg_x'], spec['leg_y'], spec['leg_top_z'] if spec.get('has_legs', True) else 0.16

    if spec.get('flipper'):
        sh = spec['flipper']['shoulder']
        hd = spec['flipper']['tip']
    else:
        sh = spec['arm_shoulder']
        hd = spec['arm_hand']

    bones = {
        'root': ((0, 0, 0), (0, 0.12, 0), None, False),
        'hips': ((0, 0.010, lz * 0.9), (0, 0.010, (lz + neck_z) * 0.48), 'root', True),
        'spine': ((0, 0.010, (lz + neck_z) * 0.48), (0, -0.010, max(lz + 0.05, neck_z - 0.02)), 'hips', True),
        'neck': ((0, -0.010, max(lz + 0.05, neck_z - 0.02)), (0, -0.015, head_z + 0.02), 'spine', True),
        'head': ((0, -0.015, head_z + 0.02), (0, -0.015, min(h * 0.94, head_z + 0.34)), 'neck', True),
    }

    ears = spec['ears']
    has_ears = ears['kind'] != 'none'
    for side, sx in (('l', 1), ('r', -1)):
        if has_ears:
            ex, ey, ez = sx * ears['x'], ears['y'], ears['z']
            bones[f'ear_{side}'] = ((ex, ey, ez), (ex + sx * 0.03, ey, min(h, ez + max(0.06, ears['height'] * 0.7))), 'head', True)
        mid_a = (sx * (sh[0] + hd[0]) * 0.5, (sh[1] + hd[1]) * 0.5, (sh[2] + hd[2]) * 0.5)
        bones[f'upper_arm_{side}'] = ((sx * sh[0], sh[1], sh[2]), mid_a, 'spine', True)
        bones[f'forearm_{side}'] = (mid_a, (sx * hd[0], hd[1], hd[2]), f'upper_arm_{side}', True)
        bones[f'hand_{side}'] = ((sx * hd[0], hd[1], hd[2]), (sx * (hd[0] + 0.022), hd[1] - 0.012, hd[2] - 0.045), f'forearm_{side}', True)
        bones[f'thigh_{side}'] = ((sx * lx, ly, lz), (sx * lx, 0.0, lz * 0.55), 'hips', True)
        bones[f'shin_{side}'] = ((sx * lx, 0.0, lz * 0.55), (sx * lx, 0.0, 0.040), f'thigh_{side}', True)
        bones[f'foot_{side}'] = ((sx * lx, 0.0, 0.040), (sx * lx, -0.115, 0.028), f'shin_{side}', True)

    tail = spec['tail']
    n_tail = 0
    if tail['kind'] == 'curve' and len(tail['points']) >= 2:
        pts = tail['points']
        n_tail = len(pts) - 1
        for i in range(n_tail):
            (y0, z0), (y1, z1) = pts[i], pts[i + 1]
            bones[f'tail_{i}'] = ((0, y0, z0), (0, y1, z1), 'hips' if i == 0 else f'tail_{i - 1}', True)
    return bones, n_tail


def build_rig(obj: bpy.types.Object, spec: dict) -> tuple[bpy.types.Object, int]:
    cid = spec['id']
    rig_name = f'{cid}_rig'
    old = bpy.data.objects.get(rig_name)
    if old:
        bpy.data.objects.remove(old, do_unlink=True)
    obj.modifiers.clear()
    obj.vertex_groups.clear()
    obj.parent = None

    bones, n_tail = build_bones(spec)
    arm = bpy.data.armatures.new(rig_name)
    rig = bpy.data.objects.new(rig_name, arm)
    bpy.context.collection.objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (bh, bt, parent, deform) in bones.items():
        b = arm.edit_bones.new(name)
        b.head, b.tail = bh, bt
        b.roll = 0
        b.use_deform = deform
        if parent:
            b.parent = arm.edit_bones[parent]
            b.use_connect = (Vector(arm.edit_bones[parent].tail) - Vector(bh)).length < 1e-4 and name != 'hips'
    bpy.ops.object.mode_set(mode='OBJECT')

    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')

    # Garantizar que piezas rígidas de la cabeza (gorra, pico, placa) sigan 100 % al hueso `head`,
    # y cinturón/estrella sigan al hueso `spine`/`hips` (sin deformarse ni despegarse).
    head_vg = obj.vertex_groups.get('head')
    spine_vg = obj.vertex_groups.get('spine')
    hips_vg = obj.vertex_groups.get('hips')
    head_z = float(spec['head_z'])
    unweighted = [v.index for v in obj.data.vertices if not v.groups]
    if unweighted:
        for vi in unweighted:
            vz = obj.data.vertices[vi].co.z
            if vz >= head_z and head_vg:
                head_vg.add([vi], 1.0, 'REPLACE')
            elif vz >= 0.25 and spine_vg:
                spine_vg.add([vi], 1.0, 'REPLACE')
            elif hips_vg:
                hips_vg.add([vi], 1.0, 'REPLACE')

    # Limpiar pesos de orejas sobre el cráneo
    if spec['ears']['kind'] != 'none' and head_vg:
        skull_c = Vector(spec['cranium']['loc'])
        skull_r = Vector(spec['cranium']['r'])
        ear_base_z = spec['ears']['z'] - 0.02
        for side in ('l', 'r'):
            ear_vg = obj.vertex_groups.get(f'ear_{side}')
            if not ear_vg:
                continue
            for v in obj.data.vertices:
                try:
                    w = ear_vg.weight(v.index)
                except RuntimeError:
                    continue
                f = sum(((v.co[i] - skull_c[i]) / max(skull_r[i], 1e-4)) ** 2 for i in range(3))
                keep = min(1.0, max(0.0, (f - 1.05) / 0.3)) * min(1.0, max(0.0, (v.co.z - ear_base_z) / 0.04))
                if keep < 1.0:
                    ear_vg.add([v.index], w * keep, 'REPLACE')
                    head_vg.add([v.index], w * (1 - keep), 'ADD')
    return rig, n_tail


def rot(pb: bpy.types.PoseBone, *pairs) -> Quaternion:
    m = pb.bone.matrix_local.to_3x3().inverted()
    q = Quaternion()
    for axis, deg in pairs:
        q = Quaternion(m @ axis, math.radians(deg)) @ q
    return q


def key(rig, frame: int, poses: dict, root_loc=(0, 0, 0)) -> None:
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


def raise_arm(side: str, deg: float):
    return (Y, -deg if side == 'l' else deg)


def tail_wave(n_tail: int, t: float, amp: float, lift: float = 0) -> dict:
    return {f'tail_{i}': [(Z, amp * math.sin(2 * math.pi * t - i * 0.7)), (X, -lift if i == 0 else 0)] for i in range(n_tail)}


def gait(t: float, leg_amp: float, knee: float, arm_amp: float, elbow: float, is_flipper: bool) -> dict:
    p = {}
    for side, ph in (('l', 0.0), ('r', 0.5)):
        s = math.sin(2 * math.pi * (t + ph))
        swing = max(0.0, math.cos(2 * math.pi * (t + ph)))
        p[f'thigh_{side}'] = [(X, -leg_amp * s - 0.35 * knee * swing)]
        p[f'shin_{side}'] = [(X, knee * swing)]
        p[f'foot_{side}'] = [(X, -0.35 * knee * swing + 0.25 * leg_amp * s)]
        if is_flipper:
            # Aleteo tierno de pingüino / pato
            p[f'upper_arm_{side}'] = [(X, arm_amp * 0.6 * s), raise_arm(side, 8 * abs(s))]
            p[f'forearm_{side}'] = [(X, -5)]
        else:
            p[f'upper_arm_{side}'] = [(X, arm_amp * s), raise_arm(side, -8)]
            p[f'forearm_{side}'] = [(X, -elbow)]
    return p


def build_animations(rig, n_tail: int, is_flipper: bool) -> None:
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='POSE')

    # idle
    n = 60
    new_action(rig, 'idle')
    for f in range(n + 1):
        t = f / n
        b = math.sin(2 * math.pi * t)
        p = merge(
            tail_wave(n_tail, t, 12),
            {
                'spine': [(X, 1.5 * b)],
                'neck': [(X, -1.0 * b)],
                'head': [(Y, 3.5 * math.sin(2 * math.pi * t + 1.0))],
                'upper_arm_l': [raise_arm('l', (-6 if is_flipper else -10) + 2 * b)],
                'upper_arm_r': [raise_arm('r', (-6 if is_flipper else -10) + 2 * b)],
                'forearm_l': [(X, -4 if is_flipper else -10)],
                'forearm_r': [(X, -4 if is_flipper else -10)],
            },
        )
        key(rig, f + 1, p, (0, 0, 0.004 * b))

    # walk (bamboleo adorable si es pingüino!)
    n = 16
    new_action(rig, 'walk')
    for f in range(n + 1):
        t = f / n
        waddle = 8.5 * math.sin(2 * math.pi * t) if is_flipper else 0.0
        p = merge(
            gait(t, 22 if is_flipper else 28, 30 if is_flipper else 45, 22, 18, is_flipper),
            tail_wave(n_tail, t, 10),
            {
                'hips': [(Z, 6 * math.sin(2 * math.pi * t)), (Y, waddle)],
                'spine': [(Z, -6 * math.sin(2 * math.pi * t)), (X, 4)],
                'head': [(Z, 3 * math.sin(2 * math.pi * t)), (Y, -waddle * 0.4)],
            },
        )
        key(rig, f + 1, p, (0, 0, 0.016 * abs(math.cos(2 * math.pi * t)) - 0.008))

    # run
    n = 12
    new_action(rig, 'run')
    for f in range(n + 1):
        t = f / n
        waddle = 11 * math.sin(2 * math.pi * t) if is_flipper else 0.0
        p = merge(
            gait(t, 30 if is_flipper else 40, 45 if is_flipper else 70, 36, 60, is_flipper),
            tail_wave(n_tail, t, 8, lift=25),
            {
                'hips': [(Z, 8 * math.sin(2 * math.pi * t)), (Y, waddle)],
                'spine': [(Z, -9 * math.sin(2 * math.pi * t)), (X, 12)],
                'neck': [(X, -7)],
            },
        )
        key(rig, f + 1, p, (0, 0, 0.030 * abs(math.sin(2 * math.pi * t)) - 0.012))

    # jump
    new_action(rig, 'jump')
    crouch = {
        'thigh_l': [(X, -35)], 'thigh_r': [(X, -35)], 'shin_l': [(X, 60)], 'shin_r': [(X, 60)],
        'foot_l': [(X, -25)], 'foot_r': [(X, -25)], 'spine': [(X, 12)],
        'upper_arm_l': [(X, 25)], 'upper_arm_r': [(X, 25)], **tail_wave(n_tail, 0, 0, lift=-10),
    }
    stretch = {
        'thigh_l': [(X, 10)], 'thigh_r': [(X, -15)], 'shin_l': [(X, 20)], 'shin_r': [(X, 40)],
        'foot_l': [(X, 20)], 'foot_r': [(X, 10)], 'spine': [(X, -6)], 'head': [(X, -6)],
        'upper_arm_l': [raise_arm('l', 55)], 'upper_arm_r': [raise_arm('r', 55)],
        **tail_wave(n_tail, 0, 0, lift=30),
    }
    key(rig, 1, {}, (0, 0, 0))
    key(rig, 3, crouch, (0, 0, -0.05))
    key(rig, 7, stretch, (0, 0, 0.02))
    key(rig, 10, stretch, (0, 0, 0.02))

    # fall
    n = 16
    new_action(rig, 'fall')
    for f in range(n + 1):
        t = f / n
        w = 10 * math.sin(2 * math.pi * t)
        p = merge(
            {
                'upper_arm_l': [raise_arm('l', 35 + w * 0.5)], 'upper_arm_r': [raise_arm('r', 35 - w * 0.5)],
                'thigh_l': [(X, -15 + w)], 'thigh_r': [(X, -10 - w)],
                'shin_l': [(X, 25)], 'shin_r': [(X, 20)], 'head': [(X, -5)],
            },
            tail_wave(n_tail, t, 15, lift=35),
        )
        key(rig, f + 1, p, (0, 0, 0))

    # land
    new_action(rig, 'land')
    squash = {
        'thigh_l': [(X, -30)], 'thigh_r': [(X, -30)], 'shin_l': [(X, 55)], 'shin_r': [(X, 55)],
        'foot_l': [(X, -25)], 'foot_r': [(X, -25)], 'spine': [(X, 12)], 'head': [(X, 5)],
        'upper_arm_l': [raise_arm('l', 20)], 'upper_arm_r': [raise_arm('r', 20)],
        **tail_wave(n_tail, 0, 0, lift=-10),
    }
    key(rig, 1, squash, (0, 0, -0.05))
    key(rig, 4, squash, (0, 0, -0.04))
    key(rig, 8, {}, (0, 0, 0))

    bpy.ops.object.mode_set(mode='OBJECT')
    rig.animation_data.action = bpy.data.actions['idle']


def export_glb(rig: bpy.types.Object, obj: bpy.types.Object, cid: str) -> Path:
    glb = REPO / 'public/models/characters' / f'{cid}.glb'
    glb.parent.mkdir(parents=True, exist_ok=True)
    rig.animation_data.action = None
    for o in bpy.context.scene.objects:
        o.select_set(False)
    rig.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=str(glb),
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_force_sampling=True,
        export_anim_single_armature=True,
        export_def_bones=False,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
    )
    rig.animation_data.action = bpy.data.actions['idle']
    return glb


def main() -> None:
    argv = sys.argv
    spec_path = Path(argv[argv.index('--') + 1])
    spec = json.loads(spec_path.read_text())
    cid = spec['id']
    char_dir = REPO / 'art/blender/characters' / cid

    bpy.context.scene.render.fps = FPS
    obj = bpy.data.objects[cid]
    apply_material(obj, char_dir, cid)
    render_previews(char_dir, float(spec['target_height']))
    rig, n_tail = build_rig(obj, spec)
    build_animations(rig, n_tail, is_flipper=bool(spec.get('flipper')))
    glb = export_glb(rig, obj, cid)
    bpy.ops.wm.save_mainfile()
    print(f'[blender_rig_export] {cid}: bones={len(rig.data.bones)}, glb={glb.stat().st_size // 1024} KB -> {glb}')


if __name__ == '__main__':
    main()

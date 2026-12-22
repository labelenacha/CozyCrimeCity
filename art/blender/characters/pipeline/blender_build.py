"""(Blender headless) Construye malla híbrida (base orgánica suave + piezas nítidas etiquetadas),
renderiza siluetas (sil_*.png / shade_*.png / iso.png) y vuelca UV + region_id a _build/mesh.npz.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

REPO = Path('/home/labelenacha/CrimeCozyCity')
TARGET_PX_H = 682


def clear_scene() -> None:
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.curves, bpy.data.cameras, bpy.data.lights, bpy.data.images, bpy.data.materials):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def set_region(obj: bpy.types.Object, region: str) -> bpy.types.Object:
    obj['region'] = region
    return obj


def ellipsoid(name: str, loc, r, rot_deg=(0, 0, 0), segs=28, region='body') -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=max(6, segs // 2), location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = r
    o.rotation_euler = Euler([math.radians(a) for a in rot_deg])
    return set_region(o, region)


def torso_bean(t: dict) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = 'torso'
    for v in o.data.vertices:
        u = max(-1.0, min(1.0, v.co.z))
        r_xy = math.hypot(v.co.x, v.co.y)
        ca, sa = (v.co.x / r_xy, v.co.y / r_xy) if r_xy > 1e-6 else (1.0, 0.0)
        env_x = max(0.0, 1.0 - abs(u) ** t['px']) ** (1.0 / t['px'])
        env_y = max(0.0, 1.0 - abs(u) ** t['py']) ** (1.0 / t['py'])
        rx = (t['rx'] + t['rx_slope'] * u) * env_x
        ry = (t['ry'] + t['ry_slope'] * u) * env_y
        yc = t['yc'] + t['yc_slope'] * u
        v.co.x = rx * ca
        v.co.y = yc + ry * sa
        v.co.z = t['zc'] + t['rz'] * u
    return set_region(o, 'body')


def leg(name: str, x: float, y: float, z0: float, z1: float, leg_r) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cone_add(
        vertices=24, radius1=leg_r[0], radius2=leg_r[1], depth=max(0.02, z1 - z0), location=(x, y, (z0 + z1) / 2)
    )
    o = bpy.context.active_object
    o.name = name
    return set_region(o, 'body')


def capsule(name: str, a, b, r: float) -> bpy.types.Object:
    va, vb = Vector(a), Vector(b)
    d = vb - va
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r, depth=max(0.02, d.length), location=(va + vb) / 2)
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    return set_region(o, 'body')


def build_flipper(side: int, fl: dict) -> list[bpy.types.Object]:
    """Aleta estilizada en forma de gota aplanada (pingüino / pato)."""
    sh = Vector((side * fl['shoulder'][0], fl['shoulder'][1], fl['shoulder'][2]))
    tip = Vector((side * fl['tip'][0], fl['tip'][1], fl['tip'][2]))
    d = tip - sh
    length = d.length
    mid = (sh + tip) * 0.5
    o = ellipsoid(f'flipper_{"l" if side > 0 else "r"}', mid, (fl['thickness'], fl['width'], length * 0.56), segs=24)
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    # Afinar hacia la punta
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # Redondeo suave en el hombro
    sh_ball = ellipsoid(f'flipper_sh_{"l" if side > 0 else "r"}', sh, (fl['thickness'] * 1.15, fl['width'] * 0.9, fl['width'] * 0.9), segs=18)
    return [o, sh_ball]


def build_ears(e: dict) -> list[bpy.types.Object]:
    kind = e['kind']
    out: list[bpy.types.Object] = []
    if kind != 'none':
        for side in (1, -1):
            tag = 'l' if side > 0 else 'r'
            if kind == 'cone':
                bpy.ops.mesh.primitive_cone_add(
                    vertices=24, radius1=e['base'], radius2=0.008, depth=e['height'],
                    location=(side * e['x'], e['y'], e['z'] + e['height'] / 2 - 0.02),
                )
                o = bpy.context.active_object
                o.name = f'ear_{tag}'
                o.scale = (1.0, e['depth'] / max(e['base'], 1e-4), 1.0)
                o.rotation_euler = (math.radians(e['pitch']), math.radians(side * e['tilt']), 0)
                out.append(set_region(o, 'body'))
            elif kind == 'round':
                out.append(ellipsoid(f'ear_{tag}', (side * e['x'], e['y'], e['z']), (e['base'], e['depth'], e['height']), (e['pitch'], side * e['tilt'], 0), 22))
            elif kind == 'long':
                out.append(ellipsoid(f'ear_{tag}', (side * e['x'], e['y'], e['z'] + e['height'] * 0.45), (e['base'], e['depth'], e['height'] * 0.55), (e['pitch'], side * e['tilt'], 0), 24))
            elif kind == 'floppy':
                o1 = ellipsoid(f'ear_base_{tag}', (side * e['x'], e['y'], e['z']), (e['base'], e['depth'], e['height'] * 0.55), (-10, side * 35, 0), 20)
                o2 = ellipsoid(f'ear_tip_{tag}', (side * (e['x'] + 0.055), e['y'] - 0.030, e['z'] - 0.025), (e['base'] * 0.85, e['depth'] * 0.85, e['height'] * 0.45), (-25, side * 55, 0), 20)
                out.extend([o1, o2])
            elif kind == 'leaf':
                out.append(ellipsoid(f'ear_{tag}', (side * e['x'], e['y'], e['z']), (e['height'] * 0.55, e['depth'], e['base'] * 0.7), (e['pitch'], side * e['tilt'], 0), 22))
    if e.get('extra_horns'):
        for side in (1, -1):
            tag = 'l' if side > 0 else 'r'
            hx, hy, hz = side * e['horn_x'], e['horn_y'], e['horn_z']
            hh, hr = e['horn_h'], e['horn_r']
            bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=hr * 0.72, depth=hh, location=(hx, hy, hz + hh * 0.45))
            stalk = set_region(bpy.context.active_object, 'body')
            stalk.name = f'horn_{tag}'
            stalk.rotation_euler = (0, math.radians(side * 8), 0)
            knob = ellipsoid(f'horn_knob_{tag}', (hx + side * 0.008, hy, hz + hh * 0.92), (hr * 1.25,) * 3, segs=16)
            out.extend([stalk, knob])
    return out


def build_tail(t: dict) -> list[bpy.types.Object]:
    kind = t['kind']
    if kind == 'none':
        return []
    if kind == 'stub':
        return [ellipsoid('tail', t['loc'], t['r'], segs=20)]
    if kind == 'curly':
        lx, ly, lz = t['loc']
        return [
            ellipsoid('tail_a', (lx, ly, lz), (0.032, 0.038, 0.032), segs=16),
            ellipsoid('tail_b', (lx + 0.018, ly + 0.035, lz + 0.025), (0.030, 0.030, 0.030), segs=16),
        ]
    pts = t['points']
    cu = bpy.data.curves.new('tail', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = t['radius']
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(pts) - 1)
    for p, (y, z) in zip(sp.points, pts):
        p.co = (0, y, z, 1)
    sp.use_endpoint_u = True
    sp.order_u = min(3, len(pts))
    sp.resolution_u = 8
    o = bpy.data.objects.new('tail', cu)
    bpy.context.collection.objects.link(o)
    set_region(o, 'body')
    tip = ellipsoid('tail_tip', (0, pts[-1][0], pts[-1][1]), (t['radius'] * t['tip_scale'],) * 3, segs=16)
    return [o, tip]


# ------------------------------------------------------------ piezas nítidas (sin remesh)

def make_mesh_from_bm(name: str, bm: bmesh.types.BMesh, region: str) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for p in obj.data.polygons:
        p.use_smooth = True
    return set_region(obj, region)


def build_star(p: dict) -> bpy.types.Object:
    bm = bmesh.new()
    outer_r, inner_r, depth = p['outer_r'], p['inner_r'], p['depth']
    front_v, back_v = [], []
    for i in range(10):
        ang = math.radians(90 + i * 36)
        r = outer_r if i % 2 == 0 else inner_r
        x, z = r * math.cos(ang), r * math.sin(ang)
        front_v.append(bm.verts.new((x, -depth * 0.5, z)))
        back_v.append(bm.verts.new((x, depth * 0.5, z)))
    cf = bm.verts.new((0, -depth * 0.65, 0))
    cb = bm.verts.new((0, depth * 0.5, 0))
    for i in range(10):
        j = (i + 1) % 10
        bm.faces.new((cf, front_v[i], front_v[j]))
        bm.faces.new((cb, back_v[j], back_v[i]))
        bm.faces.new((front_v[i], back_v[i], back_v[j], front_v[j]))
    o = make_mesh_from_bm(p['name'], bm, p['region'])
    o.location = p['loc']
    o.rotation_euler = Euler([math.radians(a) for a in p['rot_deg']])
    return o


def build_shield(p: dict) -> bpy.types.Object:
    bm = bmesh.new()
    hw, hh, d = p['w'] * 0.5, p['h'] * 0.5, p['depth']
    pts = [
        (0.0, hh),
        (hw * 0.65, hh * 0.78),
        (hw, hh * 0.45),
        (hw * 0.85, -hh * 0.35),
        (0.0, -hh),
        (-hw * 0.85, -hh * 0.35),
        (-hw, hh * 0.45),
        (-hw * 0.65, hh * 0.78),
    ]
    fv = [bm.verts.new((x, -d * 0.5, z)) for x, z in pts]
    bv = [bm.verts.new((x, d * 0.5, z)) for x, z in pts]
    cf = bm.verts.new((0, -d * 0.65, 0))
    cb = bm.verts.new((0, d * 0.5, 0))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((cf, fv[i], fv[j]))
        bm.faces.new((cb, bv[j], bv[i]))
        bm.faces.new((fv[i], bv[i], bv[j], fv[j]))
    o = make_mesh_from_bm(p['name'], bm, p['region'])
    o.location = p['loc']
    o.rotation_euler = Euler([math.radians(a) for a in p['rot_deg']])
    return o


def build_belt(p: dict) -> bpy.types.Object:
    bm = bmesh.new()
    n = p['verts']
    rx_in, ry_in = p['rx'] - p['thickness'] * 0.4, p['ry'] - p['thickness'] * 0.4
    rx_out, ry_out = p['rx'] + p['thickness'] * 0.6, p['ry'] + p['thickness'] * 0.6
    hh = p['height'] * 0.5
    yc, zc = p['yc'], p['z']
    rings = []
    for rx, ry, dz in ((rx_in, ry_in, -hh), (rx_out, ry_out, -hh), (rx_out, ry_out, hh), (rx_in, ry_in, hh)):
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n
            ring.append(bm.verts.new((rx * math.cos(a), yc + ry * math.sin(a), zc + dz)))
        rings.append(ring)
    for r in range(4):
        rn = (r + 1) % 4
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((rings[r][i], rings[r][j], rings[rn][j], rings[rn][i]))
    return make_mesh_from_bm(p['name'], bm, p['region'])


def build_police_cap(p: dict) -> list[bpy.types.Object]:
    """Construye la gorra de policía con silueta fiel a penguin/refs/{front,side}.png."""
    out: list[bpy.types.Object] = []
    pitch = math.radians(p['pitch_deg'])
    rot = Euler((pitch, 0, 0))
    origin = Vector((0, p['y_center'], p['z_base']))

    def place_local(obj: bpy.types.Object, local_pos: Vector, extra_rot=(0, 0, 0)):
        obj.location = origin + rot.to_matrix() @ local_pos
        obj.rotation_euler = (rot.to_matrix() @ Euler(extra_rot).to_matrix()).to_euler()

    # 1. Banda oscura alrededor de la base de la gorra
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=p['band_rx'], radius2=p['band_rx'] * 1.03, depth=p['band_h'])
    band = set_region(bpy.context.active_object, p['band_region'])
    band.name = 'cap_band'
    band.scale = (1.0, p['band_ry'] / p['band_rx'], 1.0)
    place_local(band, Vector((0, 0, p['band_h'] * 0.5)))
    out.append(band)

    # 2. Copa acampanada con pico suave al frente (como gorra de oficial)
    bm = bmesh.new()
    segs = 20
    # 4 anillos: base en banda, ensanchamiento, borde superior, cúpula redondeada con ligero pico frontal
    layers = [
        (p['band_h'] * 0.85, p['band_rx'] * 0.99, p['band_ry'] * 0.99, 0.0),
        (p['band_h'] + p['crown_h'] * 0.54, p['crown_rx'], p['crown_ry'], 0.022),
        (p['band_h'] + p['crown_h'] * 0.84, p['crown_rx'] * 0.72, p['crown_ry'] * 0.72, 0.032),
    ]
    rings = []
    for lz, rx, ry, front_lift in layers:
        ring = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            # Elevación frontal (-Y es sa = -1) para el pico clásico de la gorra
            peak = front_lift * max(0.0, -sa) ** 1.5
            ring.append(bm.verts.new((rx * ca, ry * sa, lz + peak)))
        rings.append(ring)
    top_center = bm.verts.new((0, -0.02, p['band_h'] + p['crown_h'] + 0.030))
    bot_center = bm.verts.new((0, 0, p['band_h'] * 0.80))
    for r in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]))
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((rings[-1][i], rings[-1][j], top_center))
        bm.faces.new((rings[0][j], rings[0][i], bot_center))
    crown = make_mesh_from_bm('cap_crown', bm, p['crown_region'])
    place_local(crown, Vector((0, 0, 0)))
    out.append(crown)

    # 3. Visera curva hacia el frente (-Y)
    bm_v = bmesh.new()
    vsegs = 14
    vw, vlen, vt = p['visor_w'], p['visor_len'], 0.014
    inner_top, inner_bot, outer_top, outer_bot = [], [], [], []
    for i in range(vsegs + 1):
        u = i / vsegs
        ang = math.radians(-165 + u * 150)  # arco frontal alrededor de -90° (-Y)
        ca, sa = math.cos(ang), math.sin(ang)
        # Borde interior pegado a la banda
        ix, iy = p['band_rx'] * 0.94 * ca, p['band_ry'] * 0.92 * sa
        # Borde exterior saliendo hacia el frente y cayendo ligeramente
        ext = math.sin(u * math.pi) ** 0.75
        ox = ix + ca * vlen * 0.55 * ext
        oy = iy + sa * vlen * 1.05 * ext
        dz = -0.022 * ext
        inner_top.append(bm_v.verts.new((ix, iy, vt * 0.6)))
        inner_bot.append(bm_v.verts.new((ix, iy, -vt * 0.6)))
        outer_top.append(bm_v.verts.new((ox, oy, dz + vt * 0.45)))
        outer_bot.append(bm_v.verts.new((ox, oy, dz - vt * 0.45)))
    for i in range(vsegs):
        bm_v.faces.new((inner_top[i], outer_top[i], outer_top[i + 1], inner_top[i + 1]))
        bm_v.faces.new((inner_bot[i + 1], outer_bot[i + 1], outer_bot[i], inner_bot[i]))
        bm_v.faces.new((outer_top[i], outer_bot[i], outer_bot[i + 1], outer_top[i + 1]))
        bm_v.faces.new((inner_top[i + 1], inner_bot[i + 1], inner_bot[i], inner_top[i]))
    bm_v.faces.new((inner_top[0], inner_bot[0], outer_bot[0], outer_top[0]))
    bm_v.faces.new((inner_top[-1], outer_top[-1], outer_bot[-1], inner_bot[-1]))
    visor = make_mesh_from_bm('cap_visor', bm_v, p['visor_region'])
    place_local(visor, Vector((0, 0, 0.008)))
    out.append(visor)

    # 4. Placa dorada frontal en la copa
    badge = build_shield({
        'name': 'cap_badge', 'loc': (0, 0, 0), 'w': 0.068, 'h': 0.080, 'depth': 0.024,
        'rot_deg': (0, 0, 0), 'region': p['badge_region'],
    })
    place_local(badge, Vector((0, -p['crown_ry'] * 0.96, p['band_h'] + p['crown_h'] * 0.56)), (math.radians(-10), 0, 0))
    out.append(badge)

    # 5. Botoncitos dorados laterales
    for side in (-1, 1):
        btn = ellipsoid(f'cap_btn_{"l" if side > 0 else "r"}', (0, 0, 0), (0.014, 0.014, 0.014), segs=8, region=p['badge_region'])
        place_local(btn, Vector((side * p['band_rx'] * 0.99, -0.025, p['band_h'] * 0.5)))
        out.append(btn)

    return out


def build_webbed_foot(p: dict) -> list[bpy.types.Object]:
    out = []
    for side in (-1, 1):
        tag = 'l' if side > 0 else 'r'
        lx, ly, lz = side * p['x'], p['y'], p['z']
        yaw = math.radians(side * p['yaw_deg'])
        # Base del pie + 3 deditos palmeados hacia el frente (-Y)
        base = ellipsoid(f'foot_base_{tag}', (lx, ly, lz), (p['width'] * 0.55, p['length'] * 0.45, p['height']), (0, 0, side * p['yaw_deg']), 10, p['region'])
        out.append(base)
        for ti, ang_d in enumerate((-26, 0, 26)):
            a = yaw + math.radians(ang_d)
            dx = -math.sin(a) * p['length'] * 0.42
            dy = -math.cos(a) * p['length'] * 0.42
            toe = ellipsoid(
                f'foot_toe_{tag}_{ti}',
                (lx + dx, ly + dy, lz * 0.85),
                (p['width'] * 0.24, p['length'] * 0.38, p['height'] * 0.82),
                (0, 0, math.degrees(a)),
                8,
                p['region'],
            )
            out.append(toe)
    return out


def build_sharp_part(p: dict) -> list[bpy.types.Object]:
    k = p['kind']
    if k == 'ellipsoid':
        sides = (1, -1) if p.get('mirror_x') else (1,)
        res = []
        for s in sides:
            lx, ly, lz = p['loc']
            rx, ry, rz = p['rot_deg']
            res.append(ellipsoid(f"{p['name']}_{s}", (s * lx, ly, lz), p['r'], (rx, s * ry, s * rz), p['segs'], p['region']))
        return res
    if k == 'cylinder':
        sides = (1, -1) if p.get('mirror_x') else (1,)
        res = []
        for s in sides:
            lx, ly, lz = p['loc']
            bpy.ops.mesh.primitive_cone_add(vertices=p['verts'], radius1=p['r1'], radius2=p['r2'], depth=p['depth'], location=(s * lx, ly, lz))
            o = set_region(bpy.context.active_object, p['region'])
            o.name = f"{p['name']}_{s}"
            o.scale = p['scale']
            rx, ry, rz = p['rot_deg']
            o.rotation_euler = Euler((math.radians(rx), math.radians(s * ry), math.radians(s * rz)))
            res.append(o)
        return res
    if k == 'box':
        sides = (1, -1) if p.get('mirror_x') else (1,)
        res = []
        for s in sides:
            lx, ly, lz = p['loc']
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(s * lx, ly, lz))
            o = set_region(bpy.context.active_object, p['region'])
            o.name = f"{p['name']}_{s}"
            o.scale = p['size']
            rx, ry, rz = p['rot_deg']
            o.rotation_euler = Euler((math.radians(rx), math.radians(s * ry), math.radians(s * rz)))
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            if p.get('bevel', 0) > 0:
                bv = o.modifiers.new('bevel', 'BEVEL')
                bv.width = p['bevel']
                bv.segments = 2
                bpy.ops.object.modifier_apply(modifier='bevel')
            res.append(o)
        return res
    if k == 'belt':
        return [build_belt(p)]
    if k == 'star':
        return [build_star(p)]
    if k == 'shield':
        return [build_shield(p)]
    if k == 'police_cap':
        return build_police_cap(p)
    if k == 'webbed_foot':
        return build_webbed_foot(p)
    raise ValueError(f'sharp part desconocida: {k}')


def build_character(spec: dict) -> tuple[bpy.types.Object, list[str]]:
    # 1. Partes orgánicas → remesh suave
    org_parts: list[bpy.types.Object] = [
        ellipsoid('head', spec['head']['loc'], spec['head']['r'], spec['head']['rot_deg'], spec['head']['segs']),
        ellipsoid('cranium', spec['cranium']['loc'], spec['cranium']['r'], spec['cranium']['rot_deg'], spec['cranium']['segs']),
        ellipsoid('cheeks', spec['cheeks']['loc'], spec['cheeks']['r'], spec['cheeks']['rot_deg'], spec['cheeks']['segs']),
        torso_bean(spec['torso']),
    ]
    if spec.get('muzzle'):
        m = spec['muzzle']
        org_parts.append(ellipsoid('muzzle', m['loc'], m['r'], m['rot_deg'], m['segs']))
    if spec.get('neck'):
        nk = spec['neck']
        org_parts.append(ellipsoid('neck', nk['loc'], nk['r'], nk['rot_deg'], nk['segs']))
    for i, ex in enumerate(spec.get('extra_organic', [])):
        sides = (1, -1) if ex.get('mirror_x') else (1,)
        for s in sides:
            lx, ly, lz = ex['loc']
            rx, ry, rz = ex['rot_deg']
            org_parts.append(ellipsoid(f'extra_{i}_{s}', (s * lx, ly, lz), ex['r'], (rx, s * ry, s * rz), ex['segs']))

    org_parts.extend(build_ears(spec['ears']))

    if spec.get('has_legs', True):
        lx, ly, lz_top = spec['leg_x'], spec['leg_y'], spec['leg_top_z']
        foot = spec['foot_r']
        for i, sx in enumerate((-1, 1)):
            x = sx * lx
            org_parts.append(leg(f'leg_{i}', x, ly, foot[2], lz_top, spec['leg_r']))
            org_parts.append(ellipsoid(f'thigh_{i}', (x * 0.95, ly, lz_top - 0.02), (0.075, 0.080, 0.080), segs=20))
            org_parts.append(ellipsoid(f'foot_{i}', (x + math.copysign(0.008, x), ly - 0.042, foot[2]), foot, segs=20))

    if spec.get('flipper'):
        for sx in (-1, 1):
            org_parts.extend(build_flipper(sx, spec['flipper']))
    else:
        sh_base, hd_base = spec['arm_shoulder'], spec['arm_hand']
        for i, sx in enumerate((-1, 1)):
            sh = (sx * sh_base[0], sh_base[1], sh_base[2])
            hd = (sx * hd_base[0], hd_base[1], hd_base[2])
            org_parts.append(capsule(f'arm_{i}', sh, hd, spec['arm_r']))
            org_parts.append(ellipsoid(f'shoulder_{i}', sh, (spec['arm_r'] * 1.25,) * 3, segs=20))
            org_parts.append(ellipsoid(f'hand_{i}', hd, spec['hand_r'], segs=20))

    org_parts.extend(build_tail(spec['tail']))

    bpy.ops.object.select_all(action='DESELECT')
    for o in org_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = org_parts[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    body = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    body.name = 'body_base'
    set_region(body, 'body')

    rm = body.modifiers.new('remesh', 'REMESH')
    rm.mode = 'VOXEL'
    rm.voxel_size = spec['voxel_size']
    sm = body.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
    sm.factor = 0.8
    sm.iterations = 12
    sm.smooth_type = 'LENGTH_WEIGHTED'
    sm.use_only_smooth = True
    for m in list(body.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

    dec = body.modifiers.new('decimate', 'DECIMATE')
    bpy.context.view_layer.update()
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    dec.ratio = min(1.0, spec['body_tris'] / max(tris, 1))
    bpy.ops.object.modifier_apply(modifier='decimate')
    body.data.validate()
    bpy.ops.object.shade_smooth()

    # 2. Partes nítidas (sin remesh, conservan aristas limpias y región exacta)
    sharp_objs: list[bpy.types.Object] = []
    for sp in spec.get('sharp_parts', []):
        sharp_objs.extend(build_sharp_part(sp))

    all_objs = [body, *sharp_objs]
    region_names: list[str] = []
    region_index: dict[str, int] = {}
    for o in all_objs:
        rname = o.get('region', 'body')
        if rname not in region_index:
            region_index[rname] = len(region_names)
            region_names.append(rname)
        # Guardar el índice de región como atributo de cara (se preserva al hacer join())
        attr = o.data.attributes.new(name='region_id', type='INT', domain='FACE')
        attr.data.foreach_set('value', [region_index[rname]] * len(o.data.polygons))

    bpy.ops.object.select_all(action='DESELECT')
    for o in all_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    obj = bpy.context.active_object

    # Apoyar exactamente en z = 0 y ajustar altura a target_height
    min_z = min(v.co.z for v in obj.data.vertices)
    if abs(min_z) > 1e-4:
        for v in obj.data.vertices:
            v.co.z -= min_z
    max_z = max(v.co.z for v in obj.data.vertices)
    if max_z > 1e-4:
        s = spec['target_height'] / max_z
        for v in obj.data.vertices:
            v.co *= s
    obj.data.update()
    obj.data.validate()

    cid = spec['id']
    obj.name = cid
    obj.data.name = cid
    bpy.ops.object.shade_smooth()
    return obj, region_names


def render_silhouettes(char_dir: Path, target_h: float) -> None:
    """Renderiza sil_*.png, shade_*.png e iso.png para medir IoU con compare.py."""
    K = target_h / TARGET_PX_H
    zc = (700 - 360) * K
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.render.film_transparent = False
    sh = sc.display.shading
    sh.color_type = 'SINGLE'
    sh.background_type = 'VIEWPORT'
    sh.background_color = (1, 1, 1)
    sh.show_cavity = False
    sh.show_shadows = False
    sc.view_settings.view_transform = 'Standard'

    cam = bpy.data.objects.get('view_cam') or bpy.data.objects.new('view_cam', bpy.data.cameras.new('view_cam'))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 720 * K
    cam.data.clip_end = 50
    sc.camera = cam

    views = {
        'front': ((0, -5, zc), (90, 0, 0)),
        'side': ((5, 0, zc), (90, 0, 90)),
        'back': ((0, 5, zc), (90, 0, 180)),
    }
    out = char_dir / '_preview'
    out.mkdir(exist_ok=True)
    for sil in (True, False):
        sh.light = 'FLAT' if sil else 'STUDIO'
        sh.single_color = (0, 0, 0) if sil else (0.75, 0.78, 0.85)
        sh.show_object_outline = not sil
        for name, (loc, rot) in views.items():
            cam.location = loc
            cam.rotation_euler = Euler([math.radians(a) for a in rot])
            sc.render.resolution_x, sc.render.resolution_y = 700, 720
            sc.render.filepath = str(out / f"{'sil' if sil else 'shade'}_{name}.png")
            bpy.ops.render.render(write_still=True)


def unwrap_and_dump(obj: bpy.types.Object, out_dir: Path, region_names: list[str]) -> int:
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.008, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    reg_layer = bm.faces.layers.int.get('region_id')
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    uv = bm.loops.layers.uv.active
    pos, nor, uvs, regs = [], [], [], []
    for f in bm.faces:
        rid = f[reg_layer] if reg_layer else 0
        regs.append(rid)
        for lp in f.loops:
            pos.append(tuple(lp.vert.co))
            nor.append(tuple(lp.vert.normal))
            uvs.append(tuple(lp[uv].uv))
    bm.free()

    out_dir.mkdir(parents=True, exist_ok=True)
    np.savez(
        out_dir / 'mesh.npz',
        pos=np.array(pos, np.float32).reshape(-1, 3, 3),
        nor=np.array(nor, np.float32).reshape(-1, 3, 3),
        uv=np.array(uvs, np.float32).reshape(-1, 3, 2),
        reg=np.array(regs, np.int32),
        region_names=np.array(region_names),
    )
    return len(regs)


def main() -> None:
    argv = sys.argv
    spec_path = Path(argv[argv.index('--') + 1])
    spec = json.loads(spec_path.read_text())
    cid = spec['id']
    char_dir = REPO / 'art/blender/characters' / cid
    char_dir.mkdir(parents=True, exist_ok=True)

    clear_scene()
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.unit_settings.scale_length = 1.0

    obj, region_names = build_character(spec)
    render_silhouettes(char_dir, float(spec['target_height']))
    tris = unwrap_and_dump(obj, char_dir / '_build', region_names)
    blend_path = char_dir / f'{cid}.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print(f'[blender_build] {cid}: tris={tris}, regions={region_names}, dims={[round(v, 3) for v in obj.dimensions]}')


if __name__ == '__main__':
    main()

"""(Blender) Desenvuelve UV del gato y vuelca triángulos (posición, normal, UV) a _build/mesh.npz.

Lo usa paint_texture.py (fuera de Blender) para pintar la textura texel por texel.
"""
from pathlib import Path

import bmesh
import bpy
import numpy as np

HERE = Path('/home/labelenacha/CrimeCozyCity/art/blender/characters/cat_biped')


def main() -> dict:
    cat = bpy.data.objects['cat']
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    cat.select_set(True)
    bpy.context.view_layer.objects.active = cat
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.006, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')

    bm = bmesh.new()
    bm.from_mesh(cat.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    uv = bm.loops.layers.uv.active
    pos, nor, uvs = [], [], []
    for f in bm.faces:
        for lp in f.loops:
            pos.append(tuple(lp.vert.co))
            nor.append(tuple(lp.vert.normal))
            uvs.append(tuple(lp[uv].uv))
    bm.free()
    out = HERE / '_build'
    out.mkdir(exist_ok=True)
    np.savez(out / 'mesh.npz', pos=np.array(pos, np.float32).reshape(-1, 3, 3),
             nor=np.array(nor, np.float32).reshape(-1, 3, 3), uv=np.array(uvs, np.float32).reshape(-1, 3, 2))
    bpy.ops.wm.save_mainfile()
    return {'tris': len(pos) // 3}


result = main()

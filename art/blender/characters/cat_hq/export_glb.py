"""(Blender) Exporta el gato (malla + esqueleto + clips) a public/models/characters/cat.glb."""
from pathlib import Path

import bpy

REPO = Path('/home/labelenacha/CrimeCozyCity')
GLB = REPO / 'public/models/characters/cat.glb'


def main() -> dict:
    rig = bpy.data.objects['cat_rig']
    cat = bpy.data.objects['cat']
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    rig.animation_data.action = None
    for o in bpy.context.scene.objects:
        o.select_set(False)
    rig.select_set(True)
    cat.select_set(True)
    bpy.context.view_layer.objects.active = rig
    GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(GLB), export_format='GLB', use_selection=True, export_yup=True,
        export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
        export_anim_single_armature=True, export_def_bones=False, export_apply=True,
        export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='AUTO')
    rig.animation_data.action = bpy.data.actions['idle']
    bpy.ops.wm.save_mainfile()
    return {'glb_kb': GLB.stat().st_size // 1024}


result = main()

"""Guarda cat.blend y exporta public/models/characters/cat.glb (malla + esqueleto + clips)."""
import bpy, os

REPO = "/home/labelenacha/CrimeCozyCity"
scn = bpy.data.scenes["cat"]
bpy.context.window.scene = scn
rig = bpy.data.objects["cat_rig"]
cat = bpy.data.objects["cat"]
bpy.data.orphans_purge(do_recursive=True)
cat.data.name = "cat"
glb = os.path.join(REPO, "public/models/characters/cat.glb")
os.makedirs(os.path.dirname(glb), exist_ok=True)
rig.animation_data.action = None
for o in scn.objects:
    o.select_set(False)
rig.select_set(True)
cat.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=glb, export_format='GLB', use_selection=True, export_yup=True,
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_anim_single_armature=True, export_def_bones=True, export_apply=True,
    export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='AUTO')
rig.animation_data.action = bpy.data.actions["idle"]
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(REPO, "art/blender/characters/cat.blend"))
CAT_EXPORT = {"glb_kb": os.path.getsize(glb) // 1024}

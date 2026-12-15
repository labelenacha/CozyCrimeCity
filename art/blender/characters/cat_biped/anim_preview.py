"""(Blender) Renderiza cuadros de cada clip (perfil y 3/4) en _preview/anim_<clip>_<cuadro>_<vista>.png."""
import math
from pathlib import Path

import bpy
from mathutils import Euler

OUT = Path('/home/labelenacha/CrimeCozyCity/art/blender/characters/cat_biped/_preview')
FRAMES = {'idle': [1, 36], 'walk': [1, 5, 9, 13], 'run': [1, 4, 7, 10], 'jump': [3, 10], 'fall': [5], 'land': [1]}


def main() -> dict:
    sc = bpy.context.scene
    rig = bpy.data.objects['cat_rig']
    cam = bpy.data.objects['view_cam']
    sc.camera = cam
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.color_type = 'TEXTURE'
    sc.display.shading.light = 'STUDIO'
    sc.render.resolution_x = sc.render.resolution_y = 400
    cam.data.ortho_scale = 1.3
    views = {'side': ((5, 0, 0.45), (90, 0, 90)), 'q': ((3.5, -3.5, 2.2), (68, 0, 45))}
    files = []
    for clip, frames in FRAMES.items():
        rig.animation_data.action = bpy.data.actions[clip]
        for f in frames:
            sc.frame_set(f)
            for v, (loc, r) in views.items():
                cam.location = loc
                cam.rotation_euler = Euler([math.radians(a) for a in r])
                sc.render.filepath = str(OUT / f'anim_{clip}_{f:02d}_{v}.png')
                bpy.ops.render.render(write_still=True)
                files.append(sc.render.filepath)
    rig.animation_data.action = bpy.data.actions['idle']
    sc.frame_set(1)
    return {'n': len(files)}


result = main()

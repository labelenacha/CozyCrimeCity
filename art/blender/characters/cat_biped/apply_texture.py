"""(Blender) Asigna textures/cat_albedo.png al gato y renderiza vistas texturizadas en _preview/tex_*.png."""
import math
from pathlib import Path

import bpy
from mathutils import Euler

HERE = Path('/home/labelenacha/CrimeCozyCity/art/blender/characters/cat_biped')
K = 1.0 / 682


def material() -> bpy.types.Material:
    path = str(HERE / 'textures' / 'cat_albedo.png')
    img = bpy.data.images.get('cat_albedo.png') or bpy.data.images.load(path)
    img.filepath = path
    img.reload()
    mat = bpy.data.materials.get('cat_fur') or bpy.data.materials.new('cat_fur')
    mat.use_nodes = True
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
    return mat


def render_tex() -> None:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.color_type = 'TEXTURE'
    sh.light = 'STUDIO'
    sh.show_object_outline = False
    sh.background_type = 'VIEWPORT'
    sh.background_color = (1, 1, 1)
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.get('view_cam')
    if not cam:
        cam = bpy.data.objects.new('view_cam', bpy.data.cameras.new('view_cam'))
        sc.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.clip_end = 50
    sc.camera = cam
    views = {
        'front': ((0, -5, (700 - 360) * K), (90, 0, 0), 720 * K, (700, 720)),
        'side': ((5, 0, (700 - 360) * K), (90, 0, 90), 720 * K, (700, 720)),
        'back': ((0, 5, (700 - 360) * K), (90, 0, 180), 720 * K, (700, 720)),
    }
    yaw, pitch, d = math.radians(45), math.radians(35.264), 6
    views['iso'] = ((d * math.cos(pitch) * math.sin(yaw), -d * math.cos(pitch) * math.cos(yaw), 0.4 + d * math.sin(pitch)),
                    (90 - 35.264, 0, 45), 1.4, (600, 600))
    views['iso_back'] = ((-d * math.cos(pitch) * math.sin(yaw), d * math.cos(pitch) * math.cos(yaw), 0.4 + d * math.sin(pitch)),
                         (90 - 35.264, 0, 225), 1.4, (600, 600))
    for name, (loc, rot, scale, (w, h)) in views.items():
        cam.location = loc
        cam.rotation_euler = Euler([math.radians(a) for a in rot])
        cam.data.ortho_scale = scale
        sc.render.resolution_x, sc.render.resolution_y = w, h
        sc.render.filepath = str(HERE / '_preview' / f'tex_{name}.png')
        bpy.ops.render.render(write_still=True)
    cam.data.ortho_scale = 720 * K


def main() -> dict:
    cat = bpy.data.objects['cat']
    mat = material()
    cat.data.materials.clear()
    cat.data.materials.append(mat)
    render_tex()
    bpy.ops.wm.save_mainfile()
    return {'ok': True}


result = main()

"""Renders de revisión del gatito: frente, 3/4, perfil, espalda e isométrica (como en el juego)."""
import bpy, math, os
from mathutils import Vector

scn = bpy.data.scenes["cat"]
cam = bpy.data.objects["preview_cam"]
OUT = "/home/labelenacha/CrimeCozyCity/art/blender/characters/_preview/"
os.makedirs(OUT, exist_ok=True)


def aim(yaw_deg, pitch_deg, target=Vector((0, 0.03, 0.33)), dist=3):
    y, p = math.radians(yaw_deg), math.radians(pitch_deg)
    d = Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
    cam.location = target + d * dist
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()


PREVIEW_FILES = []
for name, yaw, pitch in (("front", 0, 5), ("three_q", 35, 15), ("side", 90, 5), ("back", 180, 5), ("iso", 45, 35.264)):
    aim(yaw, pitch)
    scn.render.filepath = OUT + f"cat_{name}.png"
    bpy.ops.render.render(write_still=True, scene="cat")
    PREVIEW_FILES.append(scn.render.filepath)

"""
Ejecutar dentro de Blender después de `cat_from_reference.py`:
    exec(open("<repo>/art/blender/characters/cat_texture.py").read())

Importa _build/cat_hull.obj en la colección "cat_model", lo reduce al presupuesto de triángulos
y le proyecta los colores de la referencia: cada cara toma la vista (frente, espalda, perfil)
que mejor la ve y desde la que no está tapada por otra parte del modelo.
"""
import bpy, bmesh, json, os
from mathutils import Vector
from mathutils.bvhtree import BVHTree

REPO = "/home/labelenacha/CrimeCozyCity"
BUILD = os.path.join(REPO, "art/blender/characters/_build")
ATLAS_SRC = os.path.join(BUILD, "cat_atlas.png")
ATLAS_DST = os.path.join(REPO, "art/blender/characters/cat_atlas.png")
TARGET_TRIS = 2800
BACK_VIEW_MAX_Z = 0.36  # m
INWARD_PX = 5.0  # cuánto se mete el muestreo hacia dentro en caras rasantes

meta = json.load(open(os.path.join(BUILD, "cat_atlas.json")))
PX = meta["px"]
W, H = meta["size"]
T = meta["tiles"]
VW = meta["views"]

scn = bpy.data.scenes.get("cat") or bpy.data.scenes.new("cat")
bpy.context.window.scene = scn
coll = bpy.data.collections.get("cat_model")
if coll is None:
    coll = bpy.data.collections.new("cat_model")
    scn.collection.children.link(coll)
for o in list(coll.objects):
    if o.type == 'MESH':
        bpy.data.objects.remove(o, do_unlink=True)

# ---- importar
before = set(bpy.data.objects)
bpy.ops.wm.obj_import(filepath=os.path.join(BUILD, "cat_hull.obj"), forward_axis='Y', up_axis='Z')
obj = next(o for o in bpy.data.objects if o not in before)
for c in obj.users_collection:
    c.objects.unlink(obj)
coll.objects.link(obj)
obj.name = obj.data.name = "cat"

# ---- reducir triángulos
tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
smooth = obj.modifiers.new("smooth", 'LAPLACIANSMOOTH')   # borra los escalones de los vóxeles
smooth.lambda_factor = 0.8
smooth.iterations = 6
smooth.use_volume_preserve = True
smooth.use_normalized = True
mod = obj.modifiers.new("decimate", 'DECIMATE')
mod.ratio = TARGET_TRIS / tris
mod.use_collapse_triangulate = True
dg = bpy.context.evaluated_depsgraph_get()
me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
old = obj.data
obj.modifiers.clear()
obj.data = me
bpy.data.meshes.remove(old)
me.name = "cat"
for p in me.polygons:
    p.use_smooth = True

# ---- proyección de la referencia
bm = bmesh.new()
bm.from_mesh(me)
bm.faces.ensure_lookup_table()
bvh = BVHTree.FromBMesh(bm)
uv = bm.loops.layers.uv.new("UVMap")

DIRS = {
    'front': Vector((0, -1, 0)),
    'back': Vector((0, 1, 0)),
    'right': Vector((-1, 0, 0)),
    'left': Vector((1, 0, 0)),
}


def to_uv(view, p):
    X, Y, Z = p.x / PX, p.y / PX, p.z / PX
    if view == 'front':
        t, col, row = T['front'], X + VW['front']['cx'], VW['front']['foot'] - Z
    elif view == 'back':
        t, col, row = T['back'], VW['back']['cx'] - X, VW['back']['foot'] - Z
    else:
        t, col, row = T['side'], VW['side']['cy'] - Y, VW['side']['foot'] - Z
    col = min(max(col, 0.5), t['w'] - 0.5)
    row = min(max(row, 0.5), t['h'] - 0.5)
    return ((t['x'] + col) / W, 1.0 - (t['y'] + row) / H)


# Un píxel de pelaje liso del perfil (lomo del gato).
FUR_UV = None


def visible(c, d):
    hit = bvh.ray_cast(c + d * 0.004, d, 2.0)
    return hit[0] is None


FUR_UV = ((T['side']['x'] + 70.5) / W, 1.0 - (T['side']['y'] + 88.5) / H)
counts = {k: 0 for k in DIRS}
for f in bm.faces:
    c = f.calc_center_median()
    n = f.normal
    ranked = sorted(DIRS.items(), key=lambda kv: -n.dot(kv[1]))
    # En la vista trasera la cola tapa la nuca: usarla solo para la grupa y las patas traseras.
    if c.z > BACK_VIEW_MAX_Z:
        ranked = [kv for kv in ranked if kv[0] != 'back']
    view = None
    for name, d in ranked:
        if n.dot(d) > 0.05 and visible(c, d):
            view = name
            break
    if view is None:
        # Caras que miran hacia arriba/abajo: el perfil muestra el lomo y la coronilla tal cual.
        side_first = sorted(ranked, key=lambda kv: kv[0] not in ('left', 'right'))
        view = next((name for name, d in side_first if visible(c, d)), ranked[0][0])
    # Reverso de orejas y nuca: pelaje liso (ninguna vista de la hoja lo muestra bien).
    if c.z > BACK_VIEW_MAX_Z and n.y > 0.35:
        for l in f.loops:
            l[uv].uv = FUR_UV
        counts['fur'] = counts.get('fur', 0) + 1
        continue
    counts[view] += 1
    # Muestrear hacia el interior de la silueta: evita que las caras rasantes (lomo, coronilla)
    # tomen el contorno oscuro del sprite.
    d = DIRS[view]
    n_ip = n - d * n.dot(d)
    graze = max(0.0, (n_ip.length - 0.6) / 0.4)   # solo caras casi rasantes
    shift = -n_ip.normalized() * (INWARD_PX * PX * graze) if n_ip.length > 1e-6 else Vector()
    for l in f.loops:
        l[uv].uv = to_uv(view, l.vert.co + shift)

bm.to_mesh(me)
bm.free()

# ---- material con el atlas (filtro "Closest": se conservan los píxeles)
import shutil
shutil.copyfile(ATLAS_SRC, ATLAS_DST)
img = bpy.data.images.get("cat_atlas.png")
if img:
    img.filepath = ATLAS_DST
    img.reload()
else:
    img = bpy.data.images.load(ATLAS_DST)
mat = bpy.data.materials.get("cat_atlas") or bpy.data.materials.new("cat_atlas")
mat.use_nodes = True
nt = mat.node_tree
for nd in list(nt.nodes):
    if nd.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'):
        nt.nodes.remove(nd)
bsdf = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
tex = nt.nodes.new('ShaderNodeTexImage')
tex.image = img
tex.interpolation = 'Closest'
nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 1.0
me.materials.clear()
me.materials.append(mat)

CAT_STATS = {"tris": sum(len(p.vertices) - 2 for p in me.polygons), "views": counts,
             "dims": [round(d, 3) for d in obj.dimensions]}

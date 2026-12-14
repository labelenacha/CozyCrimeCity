"""
Genera el gato protagonista como modelo de cajas para Blockbench (cat.bbmodel), a partir de la hoja
de referencia art/references/characters/cat_sheet.webp.

- Geometría: cajas medidas sobre las vistas frente / perfil / espalda (1 texel = 3 px de la hoja).
- Textura: cada cara de cada caja se pinta con la zona correspondiente de la hoja (paleta original,
  sin suavizado) y se empaqueta en un atlas.
- Rig: huesos root, body, head, ear.L/R, tail.1-4, leg.FL/FR/BL/BR.
- Animaciones: idle, walk, run, jump, fall, land (CLAUDE.md §2).

Ejes (Blockbench / glTF): +Y arriba, el gato mira a +Z, su izquierda es +X. Origen en el suelo.
Uso: python cat_bbmodel.py <cat_sheet.webp> <salida.bbmodel>   (numpy + pillow)
"""
import base64
import io
import json
import math
import sys
import uuid

import numpy as np
from PIL import Image

S = 3.0  # píxeles de la hoja por texel

# Recortes de la hoja: (left, top, right, bottom) con margen de 4 px
CROPS = {
    'front': (49, 234, 162, 407),   # fila 2, cuadro 1
    'side': (219, 455, 400, 605),   # fila 3, cuadro 2
    'back': (51, 648, 162, 809),    # fila 4, cuadro 1
}
# Mapeo mundo (px de la hoja) -> recorte. front: col = X + 58, row = 163 - Y
# side: col = Z + 100, row = 140 - Y (perfil derecho; cabeza a la derecha)
# back: col = 54 - X, row = 150 - Y
VIEW = {'front': (58, 163), 'side': (100, 140), 'back': (54, 150)}


def uid():
    return str(uuid.uuid4())


class Sheet:
    def __init__(self, path):
        sheet = Image.open(path).convert('RGBA')
        self.views = {}
        for k, box in CROPS.items():
            im = sheet.crop(box)
            a = np.array(im)
            a[..., 3] = np.where(a[..., 3] > 100, 255, 0)
            self.views[k] = a
        # Paleta fija con los colores clave de la referencia (k-means sobre la hoja + rosados).
        self.palette = PALETTE.astype(int)

    def snap(self, rgb):
        d = ((self.palette - rgb) ** 2).sum(1)
        return self.palette[d.argmin()]

    def sample_rect(self, view, c0, c1, r0, r1, w, h, flip=False, fallback=None, no_outline=False):
        """Remuestrea el rectángulo [c0,c1)x[r0,r1) del recorte a w x h texels (moda por bloque)."""
        a = self.views[view]
        out = np.zeros((h, w, 3), np.uint8)
        for j in range(h):
            for i in range(w):
                x0 = c0 + (c1 - c0) * i / w
                x1 = c0 + (c1 - c0) * (i + 1) / w
                y0 = r0 + (r1 - r0) * j / h
                y1 = r0 + (r1 - r0) * (j + 1) / h
                xs = slice(int(math.floor(min(x0, x1))), max(int(math.ceil(max(x0, x1))), int(math.floor(min(x0, x1))) + 1))
                ys = slice(int(math.floor(min(y0, y1))), max(int(math.ceil(max(y0, y1))), int(math.floor(min(y0, y1))) + 1))
                blk = a[ys, xs] if (ys.start >= 0 and xs.start >= 0) else a[0:0, 0:0]
                px = blk[blk[..., 3] > 0][:, :3] if blk.size else np.zeros((0, 3))
                if len(px) == 0:
                    out[j, i] = fallback if fallback is not None else self.palette[0]
                    continue
                snapped = np.array([self.snap(p) for p in px])
                if no_outline:
                    # Sin el contorno marrón oscuro del sprite (para caras de arriba/abajo).
                    keep = snapped.sum(1) > 330
                    snapped = snapped[keep] if keep.any() else np.array([fallback if fallback is not None else FUR])
                vals, counts = np.unique(snapped, axis=0, return_counts=True)
                out[j, i] = vals[counts.argmax()]
        if flip:
            out = out[:, ::-1]
        return out


# ------------------------------------------------------------------ medidas (px de la hoja, mundo)
FUR = np.array([240, 193, 131], np.uint8)
CREAM = np.array([251, 234, 205], np.uint8)
PALETTE = np.array([
    [240, 193, 131],   # pelaje
    [206, 142, 88],    # rayas
    [251, 234, 205],   # crema (hocico, pecho, patitas)
    [218, 168, 124],   # sombra del pelaje (pecho, patas del fondo)
    [88, 44, 28],      # contorno y ojos
    [236, 152, 146],   # rosado (interior de orejas, nariz)
    [244, 170, 158],   # rubor
    [255, 255, 255],   # brillo de los ojos
], np.uint8)


def T(v):
    """px de la hoja -> texels (entero)."""
    return int(round(v / S))


class Box:
    def __init__(self, name, bone, x, y, z, src=None, inflate=0.0):
        """x, y, z: (min, max) en px de la hoja. src: overrides por cara."""
        self.name, self.bone = name, bone
        self.frm = [T(x[0]), T(y[0]), T(z[0])]
        self.to = [T(x[1]), T(y[1]), T(z[1])]
        self.src = src or {}
        self.inflate = inflate

    @property
    def size(self):
        return [self.to[i] - self.frm[i] for i in range(3)]


def proj(view, face, b):
    """Rectángulo de origen por proyección de la cara en su vista (px del recorte)."""
    (x0, y0, z0), (x1, y1, z1) = [v * S for v in b.frm], [v * S for v in b.to]
    cf, ff = VIEW['front']
    cs, fs = VIEW['side']
    cb, fb = VIEW['back']
    if view == 'front':
        return (x0 + cf, x1 + cf, ff - y1, ff - y0)
    if view == 'back':
        return (cb - x0, cb - x1, fb - y1, fb - y0)   # col decrece con X: imagen izquierda = +X
    # side: west usa z creciente (cabeza a la derecha), east espejado
    return (z0 + cs, z1 + cs, fs - y1, fs - y0)


def face_image(sheet, b, face):
    sx, sy, sz = b.size
    dims = {'north': (sx, sy), 'south': (sx, sy), 'east': (sz, sy), 'west': (sz, sy), 'up': (sx, sz), 'down': (sx, sz)}
    w, h = dims[face]
    w, h = max(w, 1), max(h, 1)
    spec = b.src.get(face, 'proj')
    if isinstance(spec, np.ndarray):          # color liso
        return np.tile(spec, (h, w, 1))
    if isinstance(spec, tuple):               # (vista, c0, c1, r0, r1, flip)
        v, c0, c1, r0, r1, flip = spec
        return sheet.sample_rect(v, c0, c1, r0, r1, w, h, flip=flip, fallback=FUR, no_outline=True)
    if face == 'south':
        c0, c1, r0, r1 = proj('front', face, b)
        return sheet.sample_rect('front', c0, c1, r0, r1, w, h, fallback=FUR)
    if face == 'north':
        c0, c1, r0, r1 = proj('back', face, b)
        # imagen izquierda = +X; en la cara norte la u va de +X a -X: c0 (=cb - x0) es la derecha
        return sheet.sample_rect('back', c1, c0, r0, r1, w, h, fallback=FUR)
    if face in ('west', 'east'):
        c0, c1, r0, r1 = proj('side', face, b)
        # west (-X): u de -Z a +Z = perfil tal cual; east (+X): u de +Z a -Z = espejado
        return sheet.sample_rect('side', c0, c1, r0, r1, w, h, flip=(face == 'east'), fallback=FUR,
                                 no_outline=b.bone == 'head')
    if face in ('up', 'down'):
        # Franja del perfil justo dentro del borde superior/inferior, repetida a lo ancho.
        cs, fs = VIEW['side']
        y = b.to[1] * S - 9 if face == 'up' else b.frm[1] * S + 9
        row = fs - y
        strip = sheet.sample_rect('side', b.frm[2] * S + cs, b.to[2] * S + cs, row - 3, row + 3, h, 1,
                                  fallback=FUR, no_outline=True)
        # filas = Z: arriba de la textura = norte (-Z) -> índice 0 = z mínimo
        col = strip[0][:, None, :]                       # (sz, 1, 3)
        img = np.repeat(col, w, axis=1)                  # (sz, sx, 3)
        if face == 'down':
            img = img[::-1]
        return img
    raise ValueError(face)


def build_boxes():
    B = []
    # ---- cabeza (frente: cols 18..98, filas 48..105 ; perfil: col 108..166)
    head_src = {'north': FUR.copy()}
    B.append(Box('head_cube', 'head', (-36, 36), (60, 112), (8, 66), head_src))
    B.append(Box('cheeks', 'head', (-40, 40), (60, 96), (12, 63), {'north': FUR.copy(), 'up': FUR.copy()}))
    B.append(Box('head_top', 'head', (-30, 30), (108, 116), (14, 60), {'north': FUR.copy()}))
    # ---- orejas: tres escalones (base ancha, punta hacia afuera)
    for side, bone in ((1, 'ear.L'), (-1, 'ear.R')):
        def ex(a, b):
            lo, hi = sorted((a * side, b * side))
            return (lo, hi)
        ear_side = {'east': FUR.copy(), 'west': FUR.copy(), 'up': FUR.copy(), 'down': FUR.copy()}
        B.append(Box(f'{bone.replace(".", "_")}_cube1', bone, ex(13, 40), (110, 119), (27, 39), dict(ear_side)))
        B.append(Box(f'{bone.replace(".", "_")}_cube2', bone, ex(19, 40), (119, 125), (28, 38), dict(ear_side)))
        B.append(Box(f'{bone.replace(".", "_")}_cube3', bone, ex(25, 40), (125, 131), (29, 37), dict(ear_side)))
        B.append(Box(f'{bone.replace(".", "_")}_cube4', bone, ex(31, 40), (131, 137), (30, 36), dict(ear_side)))
    # ---- cuerpo (perfil cols 38..140 ; ancho de la grupa en la espalda)
    # Grupa: solo la parte baja de la vista trasera (la de arriba trae contornos de cola y cabeza).
    B.append(Box('body_cube', 'body', (-30, 30), (33, 81), (-62, 36),
                 {'down': CREAM.copy(), 'north': ('back', 24, 84, 84, 118, False)}))
    B.append(Box('chest', 'body', (-26, 26), (33, 75), (30, 48), {'down': CREAM.copy(), 'up': FUR.copy()}))
    # ---- patas (de pie). Texturas: zonas de patas de la hoja
    leg_front_side = ('side', 124, 140, 108, 141, False)
    leg_back_side = ('side', 28, 46, 108, 141, False)
    paw = CREAM.copy()
    legs = {
        'leg.FL': ((9, 27), (15, 33), ('front', 60, 78, 128, 163, False)),
        'leg.FR': ((-27, -9), (15, 33), ('front', 28, 46, 128, 163, False)),
        'leg.BL': ((9, 27), (-60, -42), None),
        'leg.BR': ((-27, -9), (-60, -42), None),
    }
    for bone, (xr, zr, front_src) in legs.items():
        is_front = bone.startswith('leg.F')
        side_src = leg_front_side if is_front else leg_back_side
        src = {
            'west': side_src, 'east': side_src[:5] + (True,),
            'south': front_src if front_src else side_src,
            'north': ('back', 26, 46, 118, 151, False) if not is_front else side_src,
            'down': paw, 'up': FUR.copy(),
        }
        B.append(Box(bone.replace('.', '_') + '_cube', bone, xr, (0, 36), zr, src))
    # ---- cola: escalera de segmentos siguiendo el perfil
    tail = [
        ('tail.1', (-6, 6), (60, 84), (-70, -55)),
        ('tail.2', (-6, 6), (81, 102), (-78, -64)),
        ('tail.3', (-6, 6), (99, 118), (-85, -70)),
        ('tail.4', (-6, 6), (115, 134), (-92, -76)),
    ]
    for bone, xr, yr, zr in tail:
        src = {'south': FUR.copy(), 'north': FUR.copy(), 'up': FUR.copy(), 'down': FUR.copy()}
        if bone == 'tail.4':
            src = {k: CREAM.copy() for k in ('south', 'north', 'up', 'down')}
        B.append(Box(bone.replace('.', '_') + '_cube', bone, xr, yr, zr, src))
    return B


# ------------------------------------------------------------------ huesos
def T3(p):
    return [round(v / S, 2) for v in p]


BONES = [
    # nombre, padre, pivote (px de la hoja)
    ('root', None, (0, 0, 0)),
    ('body', 'root', (0, 50, -10)),
    ('head', 'body', (0, 66, 22)),
    ('ear.L', 'head', (28, 110, 33)),
    ('ear.R', 'head', (-28, 110, 33)),
    ('tail.1', 'body', (0, 66, -60)),
    ('tail.2', 'tail.1', (0, 84, -70)),
    ('tail.3', 'tail.2', (0, 102, -76)),
    ('tail.4', 'tail.3', (0, 118, -82)),
    ('leg.FL', 'body', (18, 36, 24)),
    ('leg.FR', 'body', (-18, 36, 24)),
    ('leg.BL', 'body', (18, 36, -51)),
    ('leg.BR', 'body', (-18, 36, -51)),
]


# ------------------------------------------------------------------ atlas
def pack(images, width=256):
    """Empaquetado en estantes. images: lista de arrays (h, w, 3). Devuelve atlas y posiciones."""
    order = sorted(range(len(images)), key=lambda i: -images[i].shape[0])
    x = y = shelf = 0
    pos = [None] * len(images)
    pad = 1
    for i in order:
        h, w = images[i].shape[:2]
        if x + w + pad > width:
            x, y, shelf = 0, y + shelf + pad, 0
        pos[i] = (x, y)
        x += w + pad
        shelf = max(shelf, h)
    height = 1
    while height < y + shelf + pad:
        height *= 2
    atlas = np.zeros((height, width, 4), np.uint8)
    atlas[..., :3] = FUR
    atlas[..., 3] = 255
    for i, img in enumerate(images):
        px, py = pos[i]
        h, w = img.shape[:2]
        atlas[py:py + h, px:px + w, :3] = img
    return atlas, pos


# ------------------------------------------------------------------ animaciones
def kf(channel, t, x=0.0, y=0.0, z=0.0, interp='linear'):
    return {'channel': channel, 'data_points': [{'x': round(x, 3), 'y': round(y, 3), 'z': round(z, 3)}],
            'uuid': uid(), 'time': round(t, 4), 'color': -1, 'interpolation': interp}


def animations(bone_uuid):
    anims = []

    def anim(name, length, loop, tracks):
        animators = {}
        for bone, keys in tracks.items():
            animators[bone_uuid[bone]] = {'name': bone, 'type': 'bone', 'keyframes': keys}
        anims.append({'uuid': uid(), 'name': name, 'loop': loop, 'override': False, 'length': length,
                      'snapping': 30, 'selected': False, 'anim_time_update': '', 'blend_weight': '',
                      'start_delay': '', 'loop_delay': '', 'animators': animators})

    def sampled(length, n, fn):
        return [fn(length * i / n, 2 * math.pi * i / n) for i in range(n + 1)]

    # idle: respirar, mirar a los lados, cola que se mece, orejas que se mueven
    anim('idle', 3.0, 'loop', {
        'body': sampled(3.0, 12, lambda t, ph: kf('scale', t, 1 + 0.02 * math.sin(2 * ph), 1 + 0.025 * math.sin(2 * ph), 1, 'catmullrom')),
        'head': sampled(3.0, 12, lambda t, ph: kf('rotation', t, 3 * math.sin(2 * ph), 10 * math.sin(ph), 0, 'catmullrom')),
        'tail.1': sampled(3.0, 12, lambda t, ph: kf('rotation', t, 0, 0, 12 * math.sin(ph * 2), 'catmullrom')),
        'tail.2': sampled(3.0, 12, lambda t, ph: kf('rotation', t, 0, 0, 10 * math.sin(ph * 2 - 0.7), 'catmullrom')),
        'tail.3': sampled(3.0, 12, lambda t, ph: kf('rotation', t, 0, 0, 8 * math.sin(ph * 2 - 1.4), 'catmullrom')),
        'ear.L': [kf('rotation', 0), kf('rotation', 2.2), kf('rotation', 2.35, 0, 0, -15), kf('rotation', 2.5)],
    })

    def gait(name, length, amp, bob, tail_amp, run=False):
        phase = {'leg.FL': 0, 'leg.BR': 0, 'leg.FR': math.pi, 'leg.BL': math.pi}
        if run:
            phase = {'leg.FL': 0, 'leg.FR': 0.4, 'leg.BL': math.pi, 'leg.BR': math.pi + 0.4}
        tracks = {leg: sampled(length, 8, lambda t, ph, o=o: kf('rotation', t, amp * math.sin(ph + o), 0, 0, 'catmullrom'))
                  for leg, o in phase.items()}
        tracks['body'] = sampled(length, 8, lambda t, ph: kf('position', t, 0, bob * abs(math.sin(ph)), 0, 'catmullrom'))
        tracks['head'] = sampled(length, 8, lambda t, ph: kf('rotation', t, 2.5 * math.sin(2 * ph), 0, 0, 'catmullrom'))
        tracks['tail.1'] = sampled(length, 8, lambda t, ph: kf('rotation', t, 0, 0, tail_amp * math.sin(ph), 'catmullrom'))
        tracks['tail.2'] = sampled(length, 8, lambda t, ph: kf('rotation', t, 0, 0, tail_amp * math.sin(ph - 0.8), 'catmullrom'))
        anim(name, length, 'loop', tracks)

    gait('walk', 0.8, 28, 0.6, 10)
    gait('run', 0.45, 45, 1.4, 6, run=True)

    anim('jump', 0.25, 'hold', {
        'body': [kf('rotation', 0), kf('rotation', 0.25, 18, 0, 0)],
        'leg.FL': [kf('rotation', 0), kf('rotation', 0.25, 55, 0, 0)],
        'leg.FR': [kf('rotation', 0), kf('rotation', 0.25, 55, 0, 0)],
        'leg.BL': [kf('rotation', 0), kf('rotation', 0.25, -50, 0, 0)],
        'leg.BR': [kf('rotation', 0), kf('rotation', 0.25, -50, 0, 0)],
        'tail.1': [kf('rotation', 0), kf('rotation', 0.25, -25, 0, 0)],
    })
    anim('fall', 0.6, 'loop', {
        'body': [kf('rotation', 0, -10, 0, 0), kf('rotation', 0.6, -10, 0, 0)],
        'leg.FL': [kf('rotation', 0, 25), kf('rotation', 0.3, 30), kf('rotation', 0.6, 25)],
        'leg.FR': [kf('rotation', 0, 30), kf('rotation', 0.3, 25), kf('rotation', 0.6, 30)],
        'leg.BL': [kf('rotation', 0, -20), kf('rotation', 0.3, -25), kf('rotation', 0.6, -20)],
        'leg.BR': [kf('rotation', 0, -25), kf('rotation', 0.3, -20), kf('rotation', 0.6, -25)],
        'tail.1': [kf('rotation', 0, -30), kf('rotation', 0.6, -30)],
        'tail.2': [kf('rotation', 0, -20), kf('rotation', 0.6, -20)],
    })
    anim('land', 0.35, 'once', {
        'root': [kf('scale', 0, 1.15, 0.78, 1.15), kf('scale', 0.12, 1.05, 0.92, 1.05), kf('scale', 0.35, 1, 1, 1)],
        'head': [kf('rotation', 0, -10), kf('rotation', 0.35, 0)],
    })
    return anims


# ------------------------------------------------------------------ ensamblado
def main(sheet_path, out_path):
    sheet = Sheet(sheet_path)
    boxes = build_boxes()
    faces_order = ('north', 'east', 'south', 'west', 'up', 'down')
    imgs, refs = [], []
    for bi, b in enumerate(boxes):
        for f in faces_order:
            imgs.append(face_image(sheet, b, f))
            refs.append((bi, f))
    atlas, pos = pack(imgs)
    H, W = atlas.shape[:2]

    tex_uuid = uid()
    buf = io.BytesIO()
    Image.fromarray(atlas).save(buf, 'PNG')
    png = buf.getvalue()

    elements = []
    face_uv = {}
    for (bi, f), (px, py), img in zip(refs, pos, imgs):
        h, w = img.shape[:2]
        face_uv[(bi, f)] = [px, py, px + w, py + h]
    for bi, b in enumerate(boxes):
        el = {
            'name': b.name, 'box_uv': False, 'rescale': False, 'locked': False, 'render_order': 'default',
            'allow_mirror_modeling': True, 'from': b.frm, 'to': b.to, 'autouv': 0, 'color': bi % 8,
            'inflate': b.inflate, 'origin': [0, 0, 0], 'uuid': uid(), 'type': 'cube',
            'faces': {f: {'uv': face_uv[(bi, f)], 'texture': 0} for f in faces_order},
        }
        elements.append(el)

    bone_uuid = {name: uid() for name, _, _ in BONES}
    children = {name: [] for name, _, _ in BONES}
    for el, b in zip(elements, boxes):
        children[b.bone].append(el['uuid'])

    def group(name):
        _, _, pivot = next(x for x in BONES if x[0] == name)
        sub = [group(n) for n, p, _ in BONES if p == name]
        return {'name': name, 'origin': T3(pivot), 'color': 0, 'uuid': bone_uuid[name], 'export': True,
                'mirror_uv': False, 'isOpen': True, 'locked': False, 'visibility': True, 'autouv': 0,
                'children': children[name] + sub}

    model = {
        'meta': {'format_version': '4.10', 'model_format': 'free', 'box_uv': False},
        'name': 'cat', 'model_identifier': 'cat', 'visible_box': [1, 1, 0], 'variable_placeholders': '',
        'variable_placeholder_buttons': [], 'timeline_setups': [], 'unhandled_root_fields': {},
        'resolution': {'width': W, 'height': H},
        'elements': elements,
        'outliner': [group('root')],
        'textures': [{
            'path': '', 'name': 'cat_texture.png', 'folder': '', 'namespace': '', 'id': '0', 'group': '',
            'width': W, 'height': H, 'uv_width': W, 'uv_height': H, 'particle': False, 'use_as_default': False,
            'layers_enabled': False, 'sync_to_project': '', 'render_mode': 'default', 'render_sides': 'auto',
            'frame_time': 1, 'frame_order_type': 'loop', 'frame_order': '', 'frame_interpolate': False,
            'visible': True, 'internal': True, 'saved': True, 'uuid': tex_uuid,
            'source': 'data:image/png;base64,' + base64.b64encode(png).decode(),
        }],
        'animations': animations(bone_uuid),
    }
    with open(out_path, 'w') as fh:
        json.dump(model, fh)
    Image.fromarray(atlas).save(out_path.replace('.bbmodel', '_texture.png'))
    sizes = [b.size for b in boxes]
    print('cubes', len(boxes), 'atlas', W, 'x', H, 'max box', max(max(s) for s in sizes))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])

"""
Reconstrucción 3D del gato a partir de la hoja de referencia (art/references/characters/cat_sheet.webp).

Toma tres vistas del sprite (frente, perfil, espalda), separa las partes (cabeza, orejas, cuerpo,
cuatro patas y cola) y construye cada parte cruzando sus siluetas en una grilla de vóxeles
(1 vóxel = 1 píxel de la referencia = 5 mm). Las secciones horizontales se redondean como
superelipses y la malla se extrae con marching cubes. Además genera el atlas de textura con
las tres vistas, para proyectar los colores originales sobre el modelo en Blender.

Uso (fuera de Blender, con numpy + scipy + scikit-image + pillow):
    python cat_from_reference.py <cat_sheet.webp> <carpeta_salida>
Salida: cat_hull.obj (metros, Z arriba, mirando a -Y) y cat_atlas.png + cat_atlas.json.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage import measure

PX = 0.005  # metros por píxel de la referencia

# Recortes en la hoja (fila, col): top, left, bottom, right (+ margen de 4 px)
CROPS = {
    'front': (238, 53, 403, 158),   # fila 2, cuadro 1: de frente, de pie
    'side': (459, 223, 601, 396),   # fila 3, cuadro 2: perfil derecho caminando
    'back': (652, 55, 805, 158),    # fila 4, cuadro 1: de espaldas
}
MARGIN = 4

# Mapeo de cada vista (coordenadas del recorte) a coordenadas del mundo en píxeles.
# front: X = col - 58, Z = 163 - row   (izquierda de la imagen = derecha del gato = -X)
# side:  Y = -(col - 100), Z = 140 - row  (el gato mira a la derecha de la imagen = -Y)
# back:  X = -(col - 54), Z = 150 - row   (izquierda de la imagen = izquierda del gato = +X)
VIEW = {
    'front': dict(cx=58, foot=163),
    'side': dict(cy=100, foot=140),
    'back': dict(cx=54, foot=150),
}

# Grilla del mundo (en píxeles)
XR = (-60, 61)
YR = (-90, 101)
ZR = (-3, 136)


def load_views(sheet_path):
    sheet = Image.open(sheet_path).convert('RGBA')
    views = {}
    for k, (t, l, b, r) in CROPS.items():
        im = sheet.crop((l - MARGIN, t - MARGIN, r + MARGIN, b + MARGIN))
        a = np.array(im)
        views[k] = (im, a[..., 3] > 100)
    return views


def poly_mask(shape, pts):
    img = Image.new('L', (shape[1], shape[0]), 0)
    ImageDraw.Draw(img).polygon(pts, fill=1)
    return np.array(img, bool)


def grid():
    xs = np.arange(*XR)
    ys = np.arange(*YR)
    zs = np.arange(*ZR)
    return xs, ys, zs


def front_lookup(mask, xs, zs):
    """F[x, z] desde la vista frontal."""
    h, w = mask.shape
    cols = xs + VIEW['front']['cx']
    rows = VIEW['front']['foot'] - zs
    out = np.zeros((len(xs), len(zs)), bool)
    ci = (cols >= 0) & (cols < w)
    ri = (rows >= 0) & (rows < h)
    out[np.ix_(ci, ri)] = mask[np.ix_(rows[ri], cols[ci])].T
    return out


def back_lookup(mask, xs, zs):
    h, w = mask.shape
    cols = VIEW['back']['cx'] - xs
    rows = VIEW['back']['foot'] - zs
    out = np.zeros((len(xs), len(zs)), bool)
    ci = (cols >= 0) & (cols < w)
    ri = (rows >= 0) & (rows < h)
    out[np.ix_(ci, ri)] = mask[np.ix_(rows[ri], cols[ci])].T
    return out


def side_lookup(mask, ys, zs):
    """S[y, z] desde el perfil."""
    h, w = mask.shape
    cols = VIEW['side']['cy'] - ys
    rows = VIEW['side']['foot'] - zs
    out = np.zeros((len(ys), len(zs)), bool)
    ci = (cols >= 0) & (cols < w)
    ri = (rows >= 0) & (rows < h)
    out[np.ix_(ci, ri)] = mask[np.ix_(rows[ri], cols[ci])].T
    return out


def extend_up(fx, until_z_index):
    """Copia la última fila con datos hacia arriba (patas: la vista no muestra la parte alta)."""
    fx = fx.copy()
    zs_with = np.where(fx.any(0))[0]
    if len(zs_with) == 0:
        return fx
    top = zs_with.max()
    for zi in range(top + 1, until_z_index + 1):
        fx[:, zi] = fx[:, top]
    return fx


def extend_up_tapered(fx, until_z_index):
    """Como extend_up, pero estrechando la sección en forma de cúpula (lomo redondeado)."""
    fx = fx.copy()
    zs_with = np.where(fx.any(0))[0]
    if len(zs_with) == 0:
        return fx
    top = zs_with.max()
    cols = np.where(fx[:, top])[0]
    c, hw = (cols.min() + cols.max()) / 2, (cols.max() - cols.min() + 1) / 2
    span = max(until_z_index - top, 1)
    idx = np.arange(fx.shape[0])
    for zi in range(top + 1, until_z_index + 1):
        k = np.sqrt(max(0.0, 1 - ((zi - top) / span) ** 2))
        fx[:, zi] = np.abs(idx - c) <= hw * k
    return fx


def hull(F, S):
    """Volumen V[x, y, z] = F[x, z] & S[y, z]."""
    return F[:, None, :] & S[None, :, :]


def round_slices(V, n=2.3):
    """Redondea cada componente de cada corte horizontal a una superelipse inscrita en su caja."""
    out = np.zeros_like(V)
    X, Y = np.meshgrid(np.arange(V.shape[0]), np.arange(V.shape[1]), indexing='ij')
    for zi in range(V.shape[2]):
        sl = V[:, :, zi]
        if not sl.any():
            continue
        lab, k = ndimage.label(sl)
        for i, obj in enumerate(ndimage.find_objects(lab), start=1):
            x0, x1 = obj[0].start, obj[0].stop
            y0, y1 = obj[1].start, obj[1].stop
            cx, cy = (x0 + x1 - 1) / 2, (y0 + y1 - 1) / 2
            a, b = max((x1 - x0) / 2, 0.5), max((y1 - y0) / 2, 0.5)
            e = (np.abs(X - cx) / a) ** n + (np.abs(Y - cy) / b) ** n <= 1.0
            out[:, :, zi] |= e & (lab == i)
    return out


def build(views):
    xs, ys, zs = grid()
    zi_of = lambda z: int(z - ZR[0])
    fim, fm = views['front']
    sim, sm = views['side']
    bim, bmk = views['back']

    # Quitar bigotes (líneas de 1-2 px) de las siluetas.
    st = np.ones((3, 3), bool)
    fm_o = ndimage.binary_opening(fm, st, iterations=2)
    sm_o = ndimage.binary_opening(sm, st, iterations=1)
    bm_o = ndimage.binary_opening(bmk, st, iterations=2)
    fh, fw = fm.shape
    sh, sw = sm.shape
    bh, bw = bmk.shape
    rows_f = np.arange(fh)[:, None]
    cols_f = np.arange(fw)[None, :]
    rows_s = np.arange(sh)[:, None]
    cols_s = np.arange(sw)[None, :]
    rows_b = np.arange(bh)[:, None]
    cols_b = np.arange(bw)[None, :]

    parts = {}

    # ---- cabeza (sin orejas): frente filas 50..104 ; perfil polígono de la cabeza
    f_head = fm_o & (rows_f >= 49) & (rows_f <= 104)
    s_head = sm_o & poly_mask(sm.shape, [(104, 30), (178, 30), (178, 84), (160, 90), (140, 88),
                                         (122, 82), (108, 74), (102, 55)])
    parts['head'] = round_slices(hull(front_lookup(f_head, xs, zs), side_lookup(s_head, ys, zs)), n=2.2)

    # ---- orejas: silueta frontal, banda fina en Y (la vista de perfil las superpone)
    f_ears = fm_o & (rows_f >= 30) & (rows_f < 56) & ~((cols_f > 38) & (cols_f < 78) & (rows_f < 50))
    F_ears = front_lookup(f_ears, xs, zs)
    S_band = np.zeros((len(ys), len(zs)), bool)
    S_band[(ys >= -42) & (ys <= -27), :] = True
    S_band[:, zs < 100] = False
    parts['ears'] = round_slices(hull(F_ears, S_band), n=2.0)

    # ---- cuerpo: perfil sin cola/patas ; ancho desde el pecho (frente) y la grupa (espalda)
    s_body = sm_o & poly_mask(sm.shape, [(36, 56), (112, 54), (122, 76), (140, 84), (152, 98),
                                         (152, 112), (36, 112)])
    S_body = side_lookup(s_body, ys, zs)
    f_chest = fm_o & (rows_f >= 96) & (rows_f <= 136) & (cols_f >= 22) & (cols_f <= 92)
    b_rump = bm_o & (rows_b >= 86) & (rows_b <= 124) & (cols_b >= 16) & (cols_b <= 92)
    F_chest = extend_up_tapered(front_lookup(f_chest, xs, zs), zi_of(92))
    B_rump = extend_up_tapered(back_lookup(b_rump, xs, zs), zi_of(88))
    front_half = (ys < -15)[None, :, None]
    body = (F_chest[:, None, :] & front_half) | (B_rump[:, None, :] & ~front_half)
    body &= S_body[None, :, :]
    parts['body'] = round_slices(body, n=2.2)

    # ---- patas: perfil por pata ; posición X desde frente (delanteras) o espalda (traseras)
    legs = {
        # nombre: (columnas en perfil, vista X, columnas en esa vista)
        'leg_front_R': ((116, 156), 'front', (22, 56)),
        'leg_front_L': ((94, 118), 'front', (56, 86)),
        'leg_back_R': ((22, 52), 'back', (56, 86)),
        'leg_back_L': ((56, 92), 'back', (20, 52)),
    }
    for name, ((c0, c1), view, (v0, v1)) in legs.items():
        s_leg = sm_o & (rows_s >= 100) & (cols_s >= c0) & (cols_s < c1)
        S_leg = side_lookup(s_leg, ys, zs)
        if view == 'front':
            m = fm_o & (rows_f >= 120) & (cols_f >= v0) & (cols_f < v1)
            F_leg = extend_up(front_lookup(m, xs, zs), zi_of(45))
        else:
            m = bm_o & (rows_b >= 116) & (cols_b >= v0) & (cols_b < v1)
            F_leg = extend_up(back_lookup(m, xs, zs), zi_of(45))
        parts[name] = round_slices(hull(F_leg, S_leg), n=2.0)

    # ---- cola: tubo de sección circular siguiendo el perfil, centrado en X = 0
    s_tail = sm_o & (cols_s < 47) & (rows_s < 76)
    d = ndimage.distance_transform_edt(s_tail)
    R = ndimage.maximum_filter(d, size=11)
    halfw = np.sqrt(np.clip(2 * R * d - d * d, 0, None))
    H = np.zeros((len(ys), len(zs)))
    cols = VIEW['side']['cy'] - ys
    rows = VIEW['side']['foot'] - zs
    ci = (cols >= 0) & (cols < sw)
    ri = (rows >= 0) & (rows < sh)
    H[np.ix_(ci, ri)] = halfw[np.ix_(rows[ri], cols[ci])].T
    tail_x = 0.0
    parts['tail'] = np.abs(xs[:, None, None] - tail_x) <= H[None, :, :]

    V = np.zeros((len(xs), len(ys), len(zs)), bool)
    for p in parts.values():
        V |= p
    return V, parts, (xs, ys, zs)


def mesh_from_volume(V, coords, sigma=1.6):
    xs, ys, zs = coords
    f = ndimage.gaussian_filter(V.astype(np.float32), sigma=sigma)
    f = np.pad(f, 1)
    verts, faces, normals, _ = measure.marching_cubes(f, level=0.5)
    verts -= 1
    world = np.stack([xs[0] + verts[:, 0], ys[0] + verts[:, 1], zs[0] + verts[:, 2]], axis=1) * PX
    return world, faces


def write_obj(path, verts, faces):
    with open(path, 'w') as fh:
        fh.write('# gato reconstruido desde la referencia\n')
        for v in verts:
            fh.write(f'v {v[0]:.5f} {v[1]:.5f} {v[2]:.5f}\n')
        for f in faces:
            fh.write(f'f {f[0] + 1} {f[2] + 1} {f[1] + 1}\n')


def write_atlas(views, out_dir):
    """Atlas con las tres vistas (píxeles transparentes rellenados con el color más cercano)."""
    tiles = {}
    for k, (im, mask) in views.items():
        a = np.array(im)
        idx = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
        filled = a[idx[0], idx[1]]
        filled[..., 3] = 255
        tiles[k] = Image.fromarray(filled)
    W, H = 512, 256
    atlas = Image.new('RGBA', (W, H), (239, 167, 98, 255))
    layout = {}
    x = 0
    for k in ('front', 'side', 'back'):
        t = tiles[k]
        atlas.paste(t, (x, 0))
        layout[k] = dict(x=x, y=0, w=t.width, h=t.height)
        x += t.width + 2
    atlas.convert('RGB').save(os.path.join(out_dir, 'cat_atlas.png'))
    meta = dict(size=[W, H], px=PX, margin=MARGIN, views=VIEW, tiles=layout)
    with open(os.path.join(out_dir, 'cat_atlas.json'), 'w') as fh:
        json.dump(meta, fh, indent=2)


if __name__ == '__main__':
    sheet, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    views = load_views(sheet)
    V, parts, coords = build(views)
    verts, faces = mesh_from_volume(V, coords)
    write_obj(os.path.join(out, 'cat_hull.obj'), verts, faces)
    write_atlas(views, out)
    print('voxels', int(V.sum()), 'verts', len(verts), 'faces', len(faces),
          'size m', np.round(verts.max(0) - verts.min(0), 3).tolist())

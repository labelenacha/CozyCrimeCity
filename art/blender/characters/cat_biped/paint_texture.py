"""Pinta la textura del gato bípedo (colores planos) proyectando las vistas de la hoja de modelado.

Uso: python3 art/blender/characters/cat_biped/paint_texture.py
Entrada: _build/mesh.npz (de uv_dump.py) y refs/*.png (de make_refs.py).
Salida: textures/cat_albedo.png (1024², solo colores de la paleta).

Cada texel toma el color de la vista que mejor mira esa zona (frente, perfil, espalda, arriba;
la panza va en crema). Antes de proyectar, las referencias se reducen a la paleta y su color se
extiende hacia el fondo, para que los bordes donde la silueta 3D no calza exacto no tomen blanco.
"""
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
K = 1.0 / 682
HEAD_Z = 0.56  # bajo esta altura es cuerpo (cuello en z ≈ 0,55)
TAIL_HALF_W = 0.06  # medio ancho de la cola en la vista de espalda (m)
N = 1024

PALETTE = {
    'base': '#FEB660', 'stripe': '#ED8338', 'cream': '#FEEBC6', 'pink': '#FE9882',
    'nose': '#94432D', 'eye': '#2E180C', 'line': '#502817', 'white': '#FFFFFF', 'mouth': '#E08070',
}
NAMES = list(PALETTE)
COLORS = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in PALETTE.values()], np.float32)
FACE_ONLY = [NAMES.index(n) for n in ('pink', 'nose', 'eye', 'line', 'white', 'mouth')]


def quantize(rgb: np.ndarray) -> np.ndarray:
    """Índice de paleta más cercano para cada píxel."""
    d = ((rgb[..., None, :].astype(np.float32) - COLORS) ** 2).sum(-1)
    return d.argmin(-1)


def bleed(idx: np.ndarray, fg: np.ndarray, steps: int = 80) -> np.ndarray:
    """Extiende los índices del primer plano hacia el fondo (vecino más cercano aproximado)."""
    idx, fg = idx.copy(), fg.copy()
    for _ in range(steps):
        if fg.all():
            break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src_fg = np.roll(fg, (dy, dx), (0, 1))
            src_idx = np.roll(idx, (dy, dx), (0, 1))
            take = ~fg & src_fg
            idx[take] = src_idx[take]
            fg = fg | take
    return idx


def load_ref(name: str) -> tuple[np.ndarray, np.ndarray]:
    rgb = np.array(Image.open(HERE / 'refs' / f'{name}.png').convert('RGB'))
    fg = rgb.min(-1) < 235
    idx = quantize(rgb)
    # Fondo: blanco del recorte; los blancos internos (brillo de ojos) se mantienen.
    return bleed(idx, fg), fg


def sample(idx: np.ndarray, px: np.ndarray, py: np.ndarray) -> np.ndarray:
    h, w = idx.shape
    return idx[np.clip(py.round().astype(int), 0, h - 1), np.clip(px.round().astype(int), 0, w - 1)]


def rasterize(mesh: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Posición y normal 3D interpoladas para cada texel cubierto por algún triángulo."""
    P = np.zeros((N, N, 3), np.float32)
    Nn = np.zeros((N, N, 3), np.float32)
    cov = np.zeros((N, N), bool)
    for pos, nor, uv in zip(mesh['pos'], mesh['nor'], mesh['uv']):
        t = uv * N - 0.5
        x0, y0 = np.floor(t.min(0)).astype(int) - 1
        x1, y1 = np.ceil(t.max(0)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, N - 1), min(y1, N - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        (ax, ay), (bx, by), (cx, cy) = t
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        w0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        w1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        w2 = 1 - w0 - w1
        inside = (w0 >= -0.03) & (w1 >= -0.03) & (w2 >= -0.03)
        if not inside.any():
            continue
        W = np.stack([w0, w1, w2], -1)[inside]
        X, Y = xs[inside], ys[inside]
        rows = N - 1 - Y  # UV v=0 abajo → fila de imagen arriba
        P[rows, X] = W @ pos
        Nn[rows, X] = W @ nor
        cov[rows, X] = True
    Nn /= np.linalg.norm(Nn, axis=-1, keepdims=True) + 1e-9
    return P, Nn, cov


def top_mapping(mesh: dict, top_fg: np.ndarray) -> tuple[float, float, float, float]:
    """Escala y desplazamiento de la vista superior (Gemini la dibujó a otra escala)."""
    v = mesh['pos'].reshape(-1, 3)
    head = v[v[:, 2] > HEAD_Z]
    model_w = head[:, 0].max() - head[:, 0].min()
    y_front = head[:, 1].min()
    rows = np.where(top_fg.any(1))[0]
    r0 = rows.min()
    band = top_fg[r0:r0 + int(0.4 * (rows.max() - r0))]
    widths = band.sum(1)
    # Las manos asoman a los lados en la vista superior: se usa un percentil, no el máximo.
    row = int(np.argsort(widths)[int(0.7 * (len(widths) - 1))])
    cols = np.where(band[row])[0]
    ref_w = cols.max() - cols.min()
    s = model_w / ref_w
    return s, (cols.max() + cols.min()) / 2, float(r0), float(y_front)


def main() -> None:
    m = dict(np.load(HERE / '_build' / 'mesh.npz'))
    P, Nn, cov = rasterize(m)
    X, Y, Z = P[..., 0], P[..., 1], P[..., 2]
    nx, ny, nz = Nn[..., 0], Nn[..., 1], Nn[..., 2]

    front, _ = load_ref('front')
    side, _ = load_ref('side')
    back, _ = load_ref('back')
    top, top_fg = load_ref('top')
    s, tcx, tr0, y_front = top_mapping(m, top_fg)

    head = Z > HEAD_Z
    scores = np.stack([
        -ny * np.where(head, 1.6, 1.0),  # 0 frente
        ny,                               # 1 espalda
        np.abs(nx),                       # 2 perfil
        nz * 0.9,                         # 3 arriba
        -nz,                              # 4 abajo (panza)
    ], -1)
    view = scores.argmax(-1)

    out = np.full((N, N), NAMES.index('base'))
    sel = view == 0
    out[sel] = sample(front, 350 + X[sel] / K, 700 - Z[sel] / K)
    sel = view == 1
    # En la vista de espalda la cola sube pegada a la columna: en la espalda del cuerpo se toma el color
    # de al lado de la cola (no se pintan sus rayas sobre el lomo).
    bx = X.copy()
    spine = sel & (np.abs(X) < TAIL_HALF_W) & (Z > 0.12) & (Z < HEAD_Z) & (Y < 0.18)
    bx[spine] = np.where(X[spine] >= 0, 1, -1) * (TAIL_HALF_W + 0.02)
    out[sel] = sample(back, 350 - bx[sel] / K, 700 - Z[sel] / K)
    sel = view == 2
    sv = sample(side, 350 + Y[sel] / K, 700 - Z[sel] / K)
    # En el perfil, la cara (ojo, nariz, mejilla) es de la vista lateral: no se repite en los costados.
    face_feat = np.isin(sv, FACE_ONLY) & head[sel]
    sv[face_feat] = NAMES.index('base')
    # En el perfil la mano crema está dibujada delante de la panza: no se pinta en el costado del torso.
    sx, sz = X[sel], Z[sel]
    torso_side = (np.abs(sx) < 0.21) & (sz > 0.12) & (sz < HEAD_Z)
    sv[torso_side & (sv == NAMES.index('cream'))] = NAMES.index('base')
    out[sel] = sv
    sel = view == 3
    out[sel] = sample(top, tcx + X[sel] / s, tr0 + (Y[sel] - y_front) / s)
    out[view == 4] = NAMES.index('cream')
    # El rosado del interior de la oreja (vista frontal) solo va en las orejas, no en el cráneo detrás.
    c, r = np.array([0, -0.030, 0.825]), np.array([0.230, 0.160, 0.125])  # CRANIUM de build_blockout.py
    on_skull = (((P - c) / r) ** 2).sum(-1) < 1.2
    out[(Z > 0.80) & on_skull & (out == NAMES.index('pink'))] = NAMES.index('base')
    # Bajo la cabeza, el rosado y las líneas oscuras de la hoja son sombreado (collar): no son color.
    body = Z < HEAD_Z
    hands = np.abs(X) > 0.22  # las almohadillas rosadas de las manos sí son color
    out[body & ~hands & (out == NAMES.index('pink'))] = NAMES.index('cream')
    out[body & np.isin(out, [NAMES.index(n) for n in ('line', 'eye', 'nose', 'mouth')])] = NAMES.index('stripe')
    out[Z < 0.025] = NAMES.index('cream')  # plantas de las patas

    out = bleed(out, cov, steps=12)  # margen alrededor de las islas UV
    rgb = COLORS[out].astype(np.uint8)
    (HERE / 'textures').mkdir(exist_ok=True)
    Image.fromarray(rgb).save(HERE / 'textures' / 'cat_albedo.png')
    used = np.bincount(out[cov], minlength=len(NAMES))
    print('texels cubiertos', int(cov.sum()), {n: int(c) for n, c in zip(NAMES, used) if c})
    print('vista superior: escala', round(s / K, 3), '× K')


if __name__ == '__main__':
    main()

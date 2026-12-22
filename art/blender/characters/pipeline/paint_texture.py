"""Pintado limpio por regiones 3D + paleta curada plana (cero manchas ni sangrado de perfil/arriba)."""
from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

REPO = Path(__file__).resolve().parents[4]
N = 1024
GROUND_Y = 700
TARGET_PX_H = 682


def bleed_idx(idx: np.ndarray, fg: np.ndarray, steps: int = 80) -> np.ndarray:
    out, mask = idx.copy(), fg.copy()
    for _ in range(steps):
        if mask.all():
            break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            src_m = np.roll(mask, (dy, dx), (0, 1))
            src_i = np.roll(out, (dy, dx), (0, 1))
            take = ~mask & src_m
            out[take] = src_i[take]
            mask = mask | take
    return out


def exterior_bg(arr: np.ndarray, thr: int) -> np.ndarray:
    is_bg = arr.min(axis=-1) >= thr
    h, w = is_bg.shape
    ext = np.zeros_like(is_bg)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        if is_bg[0, x]:
            ext[0, x] = True
            q.append((0, x))
        if is_bg[h - 1, x]:
            ext[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_bg[y, 0] and not ext[y, 0]:
            ext[y, 0] = True
            q.append((y, 0))
        if is_bg[y, w - 1] and not ext[y, w - 1]:
            ext[y, w - 1] = True
            q.append((y, w - 1))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and is_bg[ny, nx] and not ext[ny, nx]:
                ext[ny, nx] = True
                q.append((ny, nx))
    return ext


def quantize_subset(rgb: np.ndarray, colors: np.ndarray, allowed: list[int]) -> np.ndarray:
    sub = colors[allowed]
    d = ((rgb[..., None, :].astype(np.float32) - sub) ** 2).sum(-1)
    best = d.argmin(-1)
    lut = np.array(allowed, dtype=np.int32)
    return lut[best]


def load_ref_quantized(path: Path, colors: np.ndarray, allowed: list[int], thr: int) -> tuple[np.ndarray, np.ndarray]:
    rgb = np.array(Image.open(path).convert('RGB'))
    fg = ~exterior_bg(rgb, thr)
    eroded = np.array(Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))) > 127
    if eroded.any():
        fg = eroded
    idx = quantize_subset(rgb, colors, allowed)
    return bleed_idx(idx, fg, steps=100), fg


def sample(idx: np.ndarray, px: np.ndarray, py: np.ndarray) -> np.ndarray:
    h, w = idx.shape
    return idx[np.clip(py.round().astype(int), 0, h - 1), np.clip(px.round().astype(int), 0, w - 1)]


def rasterize(mesh: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    P = np.zeros((N, N, 3), np.float32)
    Nn = np.zeros((N, N, 3), np.float32)
    R = np.zeros((N, N), np.int32)
    cov = np.zeros((N, N), bool)
    for pos, nor, uv, rid in zip(mesh['pos'], mesh['nor'], mesh['uv'], mesh['reg']):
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
        w2 = 1.0 - w0 - w1
        inside = (w0 >= -0.04) & (w1 >= -0.04) & (w2 >= -0.04)
        if not inside.any():
            continue
        W = np.stack([w0, w1, w2], -1)[inside]
        X, Y = xs[inside], ys[inside]
        rows = N - 1 - Y
        P[rows, X] = W @ pos
        Nn[rows, X] = W @ nor
        R[rows, X] = int(rid)
        cov[rows, X] = True
    Nn /= np.linalg.norm(Nn, axis=-1, keepdims=True) + 1e-9
    return P, Nn, R, cov


def paint_texture(spec_path: Path) -> None:
    spec = json.loads(spec_path.read_text())
    cid = spec['id']
    ps = spec['paint']
    char_dir = REPO / 'art/blender/characters' / cid

    names = list(ps['palette'].keys())
    idx_of = {n: i for i, n in enumerate(names)}
    colors = np.array([[int(h[i : i + 2], 16) for i in (1, 3, 5)] for h in ps['palette'].values()], np.float32)

    m = dict(np.load(char_dir / '_build/mesh.npz'))
    region_names = [str(r) for r in m['region_names']]
    P, Nn, R, cov = rasterize(m)
    X, Y, Z = P[..., 0], P[..., 1], P[..., 2]
    nx, ny, nz = Nn[..., 0], Nn[..., 1], Nn[..., 2]

    K = float(spec['target_height']) / TARGET_PX_H
    thr = int(ps.get('fg_threshold', 240))
    out = np.full((N, N), idx_of[ps['base_key']], dtype=np.int32)

    body_id = region_names.index('body') if 'body' in region_names else 0
    is_body = cov & (R == body_id)

    # 1. Cara frontal (proyección estrictamente frontal + paleta facial curada)
    face_keys = [idx_of[k] for k in (ps.get('front_face_keys') or names)]
    front_face_ref, _ = load_ref_quantized(char_dir / 'refs/front.png', colors, face_keys, thr)
    fz0, fz1 = ps['front_face_z']
    on_face = (
        is_body
        & (Z >= fz0) & (Z <= fz1)
        & (np.abs(X) <= ps['front_face_max_x'])
        & (Y <= ps['front_face_max_y'])
        & (-ny > 0.25)
    )
    out[on_face] = sample(front_face_ref, 350 + X[on_face] / K, GROUND_Y - Z[on_face] / K)

    # 2. Panza frontal (proyección estrictamente frontal + solo colores permitidos de panza/pelaje)
    belly_keys = [idx_of[k] for k in (ps.get('front_belly_keys') or [ps['base_key'], ps['bottom_key']])]
    front_belly_ref, _ = load_ref_quantized(char_dir / 'refs/front.png', colors, belly_keys, thr)
    bz0, bz1 = ps['front_belly_z']
    on_belly = (
        is_body
        & (Z >= bz0) & (Z <= bz1)
        & (np.abs(X) <= ps['front_belly_max_x'])
        & (Y <= ps['front_belly_max_y'])
        & (-ny > 0.25)
    )
    out[on_belly] = sample(front_belly_ref, 350 + X[on_belly] / K, GROUND_Y - Z[on_belly] / K)

    # 3. Opcional: espalda (para manchas/rayas)
    if ps.get('use_back_projection'):
        b_keys = [idx_of[k] for k in (ps.get('back_keys') or names)]
        back_ref, _ = load_ref_quantized(char_dir / 'refs/back.png', colors, b_keys, thr)
        on_back = is_body & (ny > 0.25) & (Z <= spec['head_z'] + 0.08)
        out[on_back] = sample(back_ref, 350 - X[on_back] / K, GROUND_Y - Z[on_back] / K)

    # 4. Reglas 3D de regiones orgánicas (orejas, patitas, cola, franjas)
    for rule in ps.get('rules', []):
        ck = idx_of[rule['color_key']]
        rk = rule['kind']
        mask = (
            is_body
            & (Z >= rule.get('z_min', -10.0)) & (Z <= rule.get('z_max', 10.0))
            & (Y >= rule.get('y_min', -10.0)) & (Y <= rule.get('y_max', 10.0))
        )
        if rule.get('only_front'):
            mask = mask & (-ny > 0.15)
        if rk == 'z_below':
            mask = mask & (Z < rule['z'])
        elif rk == 'z_above':
            mask = mask & (Z > rule['z'])
        elif rk == 'z_band':
            pass
        elif rk == 'y_above':
            mask = mask & (Y > rule['y'])
        elif rk == 'x_abs_above':
            mask = mask & (np.abs(X) > rule['x'])
        elif rk == 'ellipsoid':
            c = np.array(rule['loc'], np.float32)
            r = np.array(rule['r'], np.float32)
            mask = mask & ((((P - c) / r) ** 2).sum(-1) <= 1.0)
        elif rk == 'sphere_mirror':
            lx, ly, lz = rule['loc']
            r = np.array(rule['r'], np.float32)
            m1 = (((P - np.array([lx, ly, lz], np.float32)) / r) ** 2).sum(-1) <= 1.0
            m2 = (((P - np.array([-lx, ly, lz], np.float32)) / r) ** 2).sum(-1) <= 1.0
            mask = mask & (m1 | m2)
        out[mask] = ck

    # 5. Piezas nítidas (gorra, visera, placa, estrella, cinturón, pico, patas palmeadas): color 100 % sólido y exacto!
    for rid, rname in enumerate(region_names):
        if rname in ps.get('region_colors', {}):
            ck = idx_of[ps['region_colors'][rname]]
            out[cov & (R == rid)] = ck

    # Margen de sangrado alrededor de islas UV (sin mezclar colores)
    out = bleed_idx(out, cov, steps=14)
    rgb = colors[out].astype(np.uint8)
    tex_dir = char_dir / 'textures'
    tex_dir.mkdir(exist_ok=True)
    out_path = tex_dir / f'{cid}_albedo.png'
    Image.fromarray(rgb, mode='RGB').save(out_path)
    used = np.bincount(out[cov], minlength=len(names))
    print(f'[paint_texture] {cid}: texels={int(cov.sum())}', {n: int(c) for n, c in zip(names, used) if c})


if __name__ == '__main__':
    paint_texture(Path(sys.argv[1]))

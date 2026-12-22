"""Recorta automáticamente las 5 vistas ortográficas de model_sheet_biped.png.

Detecta las 5 columnas de vistas (front, side, back, threeq, top) separadas sobre fondo blanco,
normaliza las 4 vistas de pie a la misma altura (682 px) y línea de suelo (y=700) en lienzos
700×720, y guarda la vista superior en 520×560.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

REPO = Path(__file__).resolve().parents[4]
W, H = 700, 720
GROUND_Y = 700
TARGET_PX_H = 682


def find_five_bands(fg: np.ndarray) -> list[tuple[int, int]]:
    """Encuentra 5 bandas horizontales [x0, x1] correspondientes a las 5 vistas."""
    col_counts = fg.sum(axis=0)
    # Suavizado ligero para no partir una vista por un hueco de 1-2 px
    active = col_counts > max(3, int(fg.shape[0] * 0.004))
    bands: list[tuple[int, int]] = []
    in_band = False
    start = 0
    for x, a in enumerate(active):
        if a and not in_band:
            start = x
            in_band = True
        elif not a and in_band:
            if x - start >= 20:
                bands.append((start, x))
            in_band = False
    if in_band and len(active) - start >= 20:
        bands.append((start, len(active)))

    # Fusionar bandas muy cercanas si hay más de 5
    while len(bands) > 5:
        gaps = [bands[i + 1][0] - bands[i][1] for i in range(len(bands) - 1)]
        idx = int(np.argmin(gaps))
        bands[idx] = (bands[idx][0], bands[idx + 1][1])
        bands.pop(idx + 1)

    # Si hay menos de 5 (p. ej. dos vistas se tocan), dividir la más ancha en su mínimo local
    while len(bands) < 5:
        widths = [b[1] - b[0] for b in bands]
        idx = int(np.argmax(widths))
        x0, x1 = bands[idx]
        mid_lo = x0 + (x1 - x0) // 4
        mid_hi = x1 - (x1 - x0) // 4
        split = mid_lo + int(np.argmin(col_counts[mid_lo:mid_hi]))
        bands[idx : idx + 1] = [(x0, split), (split, x1)]

    return bands


def normalize_standing(im: Image.Image, fg: np.ndarray, x0: int, x1: int) -> Image.Image:
    """Recorta una vista de pie y la escala a TARGET_PX_H apoyada en GROUND_Y."""
    sub_fg = fg[:, x0:x1]
    ys = np.where(sub_fg.any(axis=1))[0]
    xs = np.where(sub_fg.any(axis=0))[0]
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    bx0, bx1 = x0 + int(xs.min()), x0 + int(xs.max()) + 1
    pad = 4
    crop = im.crop((max(0, bx0 - pad), max(0, y0 - pad), min(im.width, bx1 + pad), min(im.height, y1 + pad)))
    cur_h = max(1, y1 - y0)
    scale = TARGET_PX_H / cur_h
    new_w = max(1, round(crop.width * scale))
    new_h = max(1, round(crop.height * scale))
    resized = crop.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new('RGB', (W, H), 'white')
    px = (W - new_w) // 2
    py = GROUND_Y - new_h + round(pad * scale)
    canvas.paste(resized, (px, py))
    return canvas


def normalize_top(im: Image.Image, fg: np.ndarray, x0: int, x1: int) -> Image.Image:
    sub_fg = fg[:, x0:x1]
    ys = np.where(sub_fg.any(axis=1))[0]
    xs = np.where(sub_fg.any(axis=0))[0]
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    bx0, bx1 = x0 + int(xs.min()), x0 + int(xs.max()) + 1
    pad = 8
    crop = im.crop((max(0, bx0 - pad), max(0, y0 - pad), min(im.width, bx1 + pad), min(im.height, y1 + pad)))
    canvas = Image.new('RGB', (520, 560), 'white')
    scale = min(460 / max(1, crop.width), 500 / max(1, crop.height))
    nw, nh = max(1, round(crop.width * scale)), max(1, round(crop.height * scale))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas.paste(resized, ((520 - nw) // 2, (560 - nh) // 2))
    return canvas


def make_refs(spec_path: Path) -> None:
    spec = json.loads(spec_path.read_text())
    cid = spec['id']
    sheet = REPO / 'art/references/characters' / cid / 'model_sheet_biped.png'
    if not sheet.exists():
        sheet = REPO / 'art/references/characters' / cid / 'model_sheet_biped.jpg'
    if not sheet.exists():
        raise FileNotFoundError(f'No se encontró model_sheet_biped para {cid}')

    out_dir = REPO / 'art/blender/characters' / cid / 'refs'
    out_dir.mkdir(parents=True, exist_ok=True)

    im = Image.open(sheet).convert('RGB')
    arr = np.array(im)
    thr = int(spec.get('fg_threshold', 240))
    fg = arr.min(axis=-1) < thr
    # Quitar ruido aislado en bordes
    fg_img = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(3))
    fg = np.array(fg_img) > 127

    bands = find_five_bands(fg)
    names = ['front', 'side', 'back', 'threeq', 'top']
    for name, (x0, x1) in zip(names[:4], bands[:4]):
        normalize_standing(im, fg, x0, x1).save(out_dir / f'{name}.png')
    normalize_top(im, fg, bands[4][0], bands[4][1]).save(out_dir / 'top.png')
    print(f'[make_refs] {cid}: bands={bands} -> {out_dir}')


if __name__ == '__main__':
    make_refs(Path(sys.argv[1]))

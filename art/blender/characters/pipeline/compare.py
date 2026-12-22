"""Compara la silueta renderizada con refs/{front,side,back}.png y mide IoU por vista (Checkpoint 1)."""
from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[4]
VIEWS = ['front', 'side', 'back']


def ref_mask(path: Path, thr: int = 240) -> np.ndarray:
    arr = np.array(Image.open(path).convert('RGB'))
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
    return ~ext


def sil_mask(path: Path) -> np.ndarray:
    return np.array(Image.open(path).convert('RGB')).min(axis=-1) < 128


def compare_char(spec_path: Path) -> dict[str, float]:
    spec = json.loads(spec_path.read_text())
    cid = spec['id']
    thr = int(spec['paint'].get('fg_threshold', 240))
    char_dir = REPO / 'art/blender/characters' / cid
    rows: list[list[Image.Image]] = [[], [], []]
    ious: dict[str, float] = {}
    for v in VIEWS:
        ref_im = Image.open(char_dir / 'refs' / f'{v}.png').convert('RGB')
        ref = ref_mask(char_dir / 'refs' / f'{v}.png', thr)
        mdl = sil_mask(char_dir / '_preview' / f'sil_{v}.png')
        inter, union = int((ref & mdl).sum()), int((ref | mdl).sum())
        iou = inter / max(1, union)
        ious[v] = iou
        print(f'[compare] {cid} {v:5s} IoU={iou:.3f}  sobra={int((mdl & ~ref).sum()):6d} px  falta={int((ref & ~mdl).sum()):6d} px')
        ov = np.full(ref.shape + (3,), 255, np.uint8)
        ov[ref & mdl] = (170, 170, 170)
        ov[mdl & ~ref] = (40, 190, 90)
        ov[ref & ~mdl] = (220, 40, 160)
        rows[0].append(ref_im)
        rows[1].append(Image.open(char_dir / '_preview' / f'shade_{v}.png').convert('RGB'))
        rows[2].append(Image.fromarray(ov))

    w, h = 700, 720
    sheet = Image.new('RGB', (w * len(VIEWS), h * 3), 'white')
    for r, imgs in enumerate(rows):
        for c, im in enumerate(imgs):
            sheet.paste(im, (c * w, r * h))
    d = ImageDraw.Draw(sheet)
    for r, label in enumerate(['referencia', 'modelo', 'diferencia (verde=sobra, magenta=falta)']):
        d.text((8, r * h + 8), label, fill=(80, 40, 20))
    out_path = char_dir / '_preview' / 'compare.png'
    sheet.resize((sheet.width // 2, sheet.height // 2)).save(out_path)
    return ious


if __name__ == '__main__':
    compare_char(Path(sys.argv[1]))

"""Compara la silueta renderizada con la referencia, vista por vista.

Uso: python3 art/blender/characters/cat_biped/compare.py
Imprime IoU por vista y escribe _preview/compare.png:
  fila 1: referencia | fila 2: sombreado del modelo | fila 3: superposición
  (verde = sobra modelo, magenta = falta modelo, gris = coincide).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
VIEWS = ['front', 'side', 'back']


def mask(path: Path, thr: int = 225) -> np.ndarray:
    a = np.array(Image.open(path).convert('RGB')).astype(int)
    return a.min(2) < thr


def main() -> None:
    rows = [[], [], []]
    for v in VIEWS:
        ref_img = Image.open(HERE / 'refs' / f'{v}.png').convert('RGB')
        ref = mask(HERE / 'refs' / f'{v}.png')
        mdl = mask(HERE / '_preview' / f'sil_{v}.png', 128)
        inter, union = (ref & mdl).sum(), (ref | mdl).sum()
        print(f'{v:6s} IoU {inter / union:.3f}   sobra {(mdl & ~ref).sum():6d} px   falta {(ref & ~mdl).sum():6d} px')
        ov = np.full(ref.shape + (3,), 255, np.uint8)
        ov[ref & mdl] = (170, 170, 170)
        ov[mdl & ~ref] = (40, 190, 90)
        ov[ref & ~mdl] = (220, 40, 160)
        rows[0].append(ref_img)
        rows[1].append(Image.open(HERE / '_preview' / f'shade_{v}.png').convert('RGB'))
        rows[2].append(Image.fromarray(ov))
    w, h = 700, 720
    sheet = Image.new('RGB', (w * len(VIEWS), h * 3), 'white')
    for r, imgs in enumerate(rows):
        for c, im in enumerate(imgs):
            sheet.paste(im, (c * w, r * h))
    d = ImageDraw.Draw(sheet)
    for r, label in enumerate(['referencia', 'modelo', 'diferencia']):
        d.text((8, r * h + 8), label, fill=(80, 40, 20))
    sheet.resize((sheet.width // 2, sheet.height // 2)).save(HERE / '_preview' / 'compare.png')


if __name__ == '__main__':
    main()

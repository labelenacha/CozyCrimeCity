"""Pone cada render de _preview/ junto a su hoja de referencia (Python del sistema con Pillow).

Uso: python3 art/blender/city/preview_sheet.py
Escribe _preview/vs_<pieza>.png (render a la izquierda, referencia a la derecha) y
_preview/vs_roads.png (las cinco calles en planta e isométrica, en fila, sobre la hoja del kit).
"""
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
PREVIEW = HERE / '_preview'
REFS = HERE.parents[1] / 'references/city'
ROADS = ['road_straight', 'road_corner', 'road_tee', 'road_cross', 'road_end']
REF = {'house_small': 'house_small.jpg', 'tree_autumn': 'tree_lamp.jpg', 'street_lamp': 'tree_lamp.jpg'}
H = 640


def fit(img: Image.Image, h: int) -> Image.Image:
    return img.resize((round(img.width * h / img.height), h), Image.LANCZOS)


def side_by_side(left: Image.Image, right: Image.Image) -> Image.Image:
    left, right = fit(left.convert('RGB'), H), fit(right.convert('RGB'), H)
    out = Image.new('RGB', (left.width + right.width + 10, H), (255, 255, 255))
    out.paste(left, (0, 0))
    out.paste(right, (left.width + 10, 0))
    return out


def main() -> None:
    for name, ref in REF.items():
        side_by_side(Image.open(PREVIEW / f'{name}.png'), Image.open(REFS / ref)).save(PREVIEW / f'vs_{name}.png')
    tile = 320
    row = Image.new('RGB', (tile * 5, tile * 2), (255, 255, 255))
    for i, name in enumerate(ROADS):
        row.paste(Image.open(PREVIEW / f'top_{name}.png').convert('RGB').resize((tile, tile)), (i * tile, 0))
        row.paste(Image.open(PREVIEW / f'{name}.png').convert('RGB').resize((tile, tile)), (i * tile, tile))
    kit = Image.open(REFS / 'road_kit.jpg').convert('RGB')
    kit = kit.resize((tile * 5, round(kit.height * tile * 5 / kit.width)))
    out = Image.new('RGB', (tile * 5, row.height + kit.height + 10), (255, 255, 255))
    out.paste(row, (0, 0))
    out.paste(kit, (0, row.height + 10))
    out.save(PREVIEW / 'vs_roads.png')
    print('ok:', sorted(p.name for p in PREVIEW.glob('vs_*.png')))


if __name__ == '__main__':
    main()

"""Atlas de paleta compartido por las piezas de ciudad (Python del sistema con Pillow).

Uso: python3 art/blender/city/make_palette.py
Lee los colores de src/render/palette.ts (en orden) y escribe:
  public/textures/palette.png   64 × 64 px: 16 × 16 celdas de 4 px de color plano (fila 0 arriba).
  art/blender/city/palette.json {nombre: {hex, cell: [col, fila], uv: [u, v]}}; la UV es el centro
                                de la celda en convención de Blender (v = 0 abajo).
Las piezas apuntan sus UV al centro de la celda; con filtro NEAREST cada cara queda de un color.
"""
import json
import re
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parents[3]
PALETTE_TS = REPO / 'src/render/palette.ts'
PNG = REPO / 'public/textures/palette.png'
JSON = Path(__file__).resolve().parent / 'palette.json'
CELLS = 16
CELL_PX = 4


def read_palette() -> dict[str, str]:
    text = PALETTE_TS.read_text()
    return dict(re.findall(r"^\s*(\w+):\s*'(#[0-9a-fA-F]{6})'", text, re.M))


def main() -> None:
    colors = read_palette()
    if len(colors) > CELLS * CELLS:
        raise SystemExit('demasiados colores para el atlas')
    size = CELLS * CELL_PX
    img = Image.new('RGB', (size, size), (255, 0, 255))  # magenta = celda libre (se nota si se usa)
    table = {}
    for i, (name, hexc) in enumerate(colors.items()):
        col, row = i % CELLS, i // CELLS
        rgb = tuple(int(hexc[k:k + 2], 16) for k in (1, 3, 5))
        for y in range(CELL_PX):
            for x in range(CELL_PX):
                img.putpixel((col * CELL_PX + x, row * CELL_PX + y), rgb)
        u = (col + 0.5) / CELLS
        v = 1 - (row + 0.5) / CELLS
        table[name] = {'hex': hexc, 'cell': [col, row], 'uv': [round(u, 6), round(v, 6)]}
    PNG.parent.mkdir(parents=True, exist_ok=True)
    img.save(PNG)
    JSON.write_text(json.dumps(table, indent=2) + '\n')
    print(f'{len(colors)} colores → {PNG.relative_to(REPO)} y {JSON.relative_to(REPO)}')


if __name__ == '__main__':
    main()

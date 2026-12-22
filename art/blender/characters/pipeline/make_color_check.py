"""Arma la lámina _preview/color_check.png (referencia 2D arriba vs. 3D frente/perfil/espalda + iso abajo)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parents[4]


def make_color_check(spec_path: Path) -> Path:
    spec = json.loads(spec_path.read_text())
    cid = spec['id']
    char_dir = REPO / 'art/blender/characters' / cid
    prev = char_dir / '_preview'
    refs = char_dir / 'refs'

    w, h = 700, 720
    canvas = Image.new('RGB', (w * 3, h * 2 + 600), 'white')
    for i, v in enumerate(('front', 'side', 'back')):
        canvas.paste(Image.open(refs / f'{v}.png').convert('RGB'), (i * w, 0))
        canvas.paste(Image.open(prev / f'tex_{v}.png').convert('RGB'), (i * w, h))
    canvas.paste(Image.open(prev / 'tex_iso.png').convert('RGB'), (50, h * 2))
    canvas.paste(Image.open(prev / 'tex_iso_back.png').convert('RGB'), (w + 50, h * 2))

    out = prev / 'color_check.png'
    canvas.resize((canvas.width // 2, canvas.height // 2), Image.Resampling.LANCZOS).save(out)
    print(f'[color_check] {cid} -> {out}')
    return out


if __name__ == '__main__':
    make_color_check(Path(sys.argv[1]))

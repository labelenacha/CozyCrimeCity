"""Recorta las vistas de la hoja de modelado del gato bípedo a una escala y línea de suelo comunes.

Uso: python3 art/blender/characters/cat_biped/make_refs.py

Escala: K metros por píxel de la hoja, fijada para que la punta de las orejas quede a 1,0 m
(src/data/player.ts). Cada recorte mide 700×720 px (1,05 × 1,08 m) con el suelo a 20 px del borde inferior.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[4]
SHEET = ROOT / 'art/references/characters/cat/model_sheet_biped.jpg'
OUT = Path(__file__).resolve().parent / 'refs'

K = 1.0 / 682  # m/px: del suelo (y=1110) a la punta de las orejas (y≈428) = 1,0 m
GROUND = 1110
W, H = 700, 720

# Centro horizontal de cada vista en la hoja (px): centro de la cabeza; en el perfil, centro de los pies.
CENTERS = {'front': 309, 'side': 816, 'back': 1358, 'threeq': 1884}


def crop(im: Image.Image, cx: int, top: int) -> Image.Image:
    canvas = Image.new('RGB', (W, H), 'white')
    box = (cx - W // 2, top, cx + W // 2, top + H)
    part = im.crop((max(box[0], 0), max(box[1], 0), min(box[2], im.width), min(box[3], im.height)))
    canvas.paste(part, (max(-box[0], 0), max(-box[1], 0)))
    return canvas


def isolate(img: Image.Image, seed=(350, 450)) -> Image.Image:
    """Deja solo la figura conectada al punto semilla (quita pedazos de vistas vecinas)."""
    rgb_min = Image.fromarray(__import__('numpy').array(img).min(axis=2))
    gray = rgb_min.point(lambda v: 255 if v < 225 else 0).filter(ImageFilter.MaxFilter(9))
    ImageDraw.floodfill(gray, seed, 128)
    keep = gray.point(lambda v: 255 if v == 128 else 0).filter(ImageFilter.MinFilter(9))
    white = Image.new('RGB', img.size, 'white')
    return Image.composite(img, white, keep)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    im = Image.open(SHEET).convert('RGB')
    for name, cx in CENTERS.items():
        isolate(crop(im, cx, GROUND + 20 - H)).save(OUT / f'{name}.png')
    # Vista superior: escala propia (Gemini no la dibujó a la misma escala); solo se usa para anchos.
    top = Image.new('RGB', (520, 560), 'white')
    top.paste(im.crop((2160, 540, 2680, 1100)), (0, 0))
    top.save(OUT / 'top.png')
    print('ok', OUT)


if __name__ == '__main__':
    main()

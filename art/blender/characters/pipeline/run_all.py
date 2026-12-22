"""Orquestador CLI del pipeline Pydantic → Blender headless → IoU → Textura → Rig → color_check → GLB."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from specs import CHARACTERS

PIPE_DIR = Path(__file__).resolve().parent
REPO = PIPE_DIR.parents[3]
BLENDER_CMD = ['flatpak', 'run', 'org.blender.Blender', '-b', '--factory-startup']


def run(cmd: list[str], label: str) -> None:
    print(f'\n==> {label}')
    res = subprocess.run(cmd, check=False)
    if res.returncode != 0:
        raise RuntimeError(f'Falló {label} (exit {res.returncode})')


def process_one(cid: str, skip_refs: bool = False, only_silhouette: bool = False) -> None:
    if cid not in CHARACTERS:
        raise KeyError(f'Personaje desconocido: {cid}. Opciones: {sorted(CHARACTERS)}')
    spec = CHARACTERS[cid]
    char_dir = REPO / 'art/blender/characters' / cid
    build_dir = char_dir / '_build'
    build_dir.mkdir(parents=True, exist_ok=True)
    spec_json = build_dir / 'spec.json'
    spec_json.write_text(spec.model_dump_json(indent=2))

    if not skip_refs and not (char_dir / 'refs/front.png').exists():
        run([sys.executable, str(PIPE_DIR / 'make_refs.py'), str(spec_json)], f'{cid}: make_refs')

    run(
        [*BLENDER_CMD, '--python', str(PIPE_DIR / 'blender_build.py'), '--', str(spec_json)],
        f'{cid}: blender_build',
    )
    run([sys.executable, str(PIPE_DIR / 'compare.py'), str(spec_json)], f'{cid}: compare (Checkpoint 1)')
    if only_silhouette:
        return

    run([sys.executable, str(PIPE_DIR / 'paint_texture.py'), str(spec_json)], f'{cid}: paint_texture (Checkpoint 2)')
    run(
        [
            'flatpak', 'run', 'org.blender.Blender', '-b',
            str(char_dir / f'{cid}.blend'),
            '--python', str(PIPE_DIR / 'blender_rig_export.py'),
            '--', str(spec_json),
        ],
        f'{cid}: blender_rig_export',
    )
    run([sys.executable, str(PIPE_DIR / 'make_color_check.py'), str(spec_json)], f'{cid}: color_check (Checkpoint 3)')
    run([sys.executable, str(PIPE_DIR / 'validate_glb.py'), cid], f'{cid}: validate_glb')


def main() -> int:
    args = sys.argv[1:]
    only_sil = '--silhouette' in args
    targets = [a for a in args if not a.startswith('--')] or list(CHARACTERS.keys())
    for cid in targets:
        process_one(cid, only_silhouette=only_sil)
    print(f'\n✓ Pipeline completado para: {", ".join(targets)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env bash
# Pipeline de las piezas de ciudad, en orden: paleta → piezas (Blender) → glb (Blender) → validación → previews.
# Uso: bash art/blender/city/run_pipeline.sh   (Blender en flatpak, headless; los registros quedan en _build/)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BLENDER=(flatpak run org.blender.Blender -b)
mkdir -p "$HERE/_build"
python3 "$HERE/make_palette.py"
"${BLENDER[@]}" --factory-startup --python "$HERE/build_pieces.py" > "$HERE/_build/build.log" 2>&1
grep '^BUILD' "$HERE/_build/build.log"
"${BLENDER[@]}" "$HERE/city.blend" --python "$HERE/export_glb.py" > "$HERE/_build/export.log" 2>&1
grep '^EXPORT' "$HERE/_build/export.log"
python3 "$HERE/validate_glb.py"
"${BLENDER[@]}" "$HERE/city.blend" --python "$HERE/render_views.py" > "$HERE/_build/render.log" 2>&1
grep '^RENDER' "$HERE/_build/render.log"
python3 "$HERE/preview_sheet.py"

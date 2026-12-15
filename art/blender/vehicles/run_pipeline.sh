#!/usr/bin/env bash
# Pipeline reproducible de las 3 motos: modelado (Blender) → glb → validación → previews.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BLENDER=(flatpak run org.blender.Blender -b)
mkdir -p "$HERE/_build"
"${BLENDER[@]}" --factory-startup --python "$HERE/build_motos.py" > "$HERE/_build/build.log" 2>&1
grep '^BUILD' "$HERE/_build/build.log"
"${BLENDER[@]}" "$HERE/motos.blend" --python "$HERE/export_glb.py" > "$HERE/_build/export.log" 2>&1
grep '^EXPORT' "$HERE/_build/export.log"
python3 "$HERE/validate_glb.py"
"${BLENDER[@]}" "$HERE/motos.blend" --python "$HERE/render_views.py" > "$HERE/_build/render.log" 2>&1
grep '^RENDER' "$HERE/_build/render.log"

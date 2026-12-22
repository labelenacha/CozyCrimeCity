#!/usr/bin/env bash
# Pipeline reproducible del AK-47: modelado (Blender) → glb → validación → previews.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BLENDER=(flatpak run org.blender.Blender -b)
mkdir -p "$HERE/_build"
"${BLENDER[@]}" --factory-startup --python "$HERE/build_ak47.py" > "$HERE/_build/build.log" 2>&1
grep '^BUILD' "$HERE/_build/build.log"
"${BLENDER[@]}" "$HERE/ak47.blend" --python "$HERE/export_glb.py" > "$HERE/_build/export.log" 2>&1
grep '^EXPORT' "$HERE/_build/export.log"
python3 "$HERE/validate_glb.py"
"${BLENDER[@]}" "$HERE/ak47.blend" --python "$HERE/render_views.py" > "$HERE/_build/render.log" 2>&1
grep '^RENDER' "$HERE/_build/render.log"

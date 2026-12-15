#!/usr/bin/env bash
# Pipeline reproducible de los 5 autos: modelado (Blender) → glb → validación → previews.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
BLENDER=(flatpak run org.blender.Blender -b)
mkdir -p "$HERE/_build"
"${BLENDER[@]}" --factory-startup --python "$HERE/build_cars.py" > "$HERE/_build/build_cars.log" 2>&1
grep '^BUILD' "$HERE/_build/build_cars.log"
"${BLENDER[@]}" "$HERE/cars.blend" --python "$HERE/export_cars_glb.py" > "$HERE/_build/export_cars.log" 2>&1
grep '^EXPORT' "$HERE/_build/export_cars.log"
python3 "$HERE/validate_cars_glb.py"
"${BLENDER[@]}" "$HERE/cars.blend" --python "$HERE/render_cars.py" > "$HERE/_build/render_cars.log" 2>&1
grep '^RENDER' "$HERE/_build/render_cars.log"

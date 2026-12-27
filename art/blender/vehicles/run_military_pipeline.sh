#!/usr/bin/env bash
# Vehículos de la base militar: modelado + glb + vistas (Blender, un solo script) → validación.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HERE/_build"
flatpak run org.blender.Blender -b --factory-startup --python "$HERE/build_military.py" > "$HERE/_build/military.log" 2>&1
grep -E '^(BUILD|EXPORT|RENDER)' "$HERE/_build/military.log"
python3 "$HERE/validate_cars_glb.py" tank quad moto_military plane

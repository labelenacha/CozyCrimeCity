#!/usr/bin/env python3
"""Genera imágenes de referencia con la API de Gemini (Nano Banana).

Uso:
  python3 art/tools/gemini_image.py --prompt-file p.txt --ref a.webp [--ref b.png] \
      --out art/references/characters/cat/model_sheet.png [--aspect 16:9] [--size 2K] [--model gemini-3-pro-image]

La clave se lee de la variable de entorno GEMINI_API_KEY (nunca se imprime).
Sin dependencias: solo la biblioteca estándar.
"""
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


def image_part(path: Path) -> dict:
    mime = mimetypes.guess_type(path.name)[0] or "image/png"
    if path.suffix.lower() == ".webp":
        mime = "image/webp"
    return {"inlineData": {"mimeType": mime, "data": base64.b64encode(path.read_bytes()).decode()}}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", help="texto del prompt")
    ap.add_argument("--prompt-file", type=Path, help="archivo con el prompt")
    ap.add_argument("--ref", type=Path, action="append", default=[], help="imagen de referencia (repetible)")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model", default="gemini-3-pro-image")
    ap.add_argument("--aspect", default="1:1")
    ap.add_argument("--size", default="2K", help="1K, 2K o 4K")
    args = ap.parse_args()

    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        print("Falta GEMINI_API_KEY en el entorno", file=sys.stderr)
        return 2
    prompt = args.prompt or (args.prompt_file.read_text() if args.prompt_file else None)
    if not prompt:
        print("Falta --prompt o --prompt-file", file=sys.stderr)
        return 2

    parts = [image_part(p) for p in args.ref] + [{"text": prompt}]
    body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "responseModalities": ["TEXT", "IMAGE"],
            "imageConfig": {"aspectRatio": args.aspect, "imageSize": args.size},
        },
    }
    req = urllib.request.Request(
        API.format(model=args.model),
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code}: {e.read().decode()[:2000]}", file=sys.stderr)
        return 1

    texts, saved = [], 0
    for cand in data.get("candidates", []):
        for part in cand.get("content", {}).get("parts", []):
            if part.get("thought"):
                continue
            if "inlineData" in part:
                out = args.out if saved == 0 else args.out.with_name(f"{args.out.stem}_{saved}{args.out.suffix}")
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(base64.b64decode(part["inlineData"]["data"]))
                print(f"guardada: {out} ({part['inlineData'].get('mimeType')})")
                saved += 1
            elif "text" in part:
                texts.append(part["text"])
        if cand.get("finishReason") not in (None, "STOP"):
            print(f"finishReason: {cand.get('finishReason')}", file=sys.stderr)
    if texts:
        print("texto del modelo:", " ".join(texts)[:1000])
    if data.get("usageMetadata"):
        print("uso:", json.dumps(data["usageMetadata"]))
    if not saved:
        print("No llegó ninguna imagen. Respuesta:", json.dumps(data)[:2000], file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

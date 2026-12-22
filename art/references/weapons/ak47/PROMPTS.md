# Prompts de referencia — AK-47

- **Diseño base entregado:** `art/references/weapons/ak47_ref.jpg`
- **Estado (21 dic 2026):** la cuota de generación de imágenes en Gemini devolvió `RESOURCE_EXHAUSTED` (HTTP 429), así que el modelo 3D se construyó midiendo directamente el perfil ortográfico de `art/references/weapons/ak47_ref.jpg` y se validó con renders desde Blender (`art/blender/weapons/ak47/_preview/`). Si más adelante quieres generar una hoja de modelado adicional en Gemini web, usa el prompt siguiente adjuntando `ak47_ref.jpg`.

## Hoja de modelado ortográfica (`model_sheet.jpg`)

```
The attached pixel-art illustration shows the exact AK-47 assault rifle design for my low-poly 3D game: warm reddish-brown wooden buttstock (angled slightly down), warm brown wooden pistol grip, warm orange-brown wooden handguard, medium-dark metallic grey receiver, dust cover, trigger guard, barrel, gas block, prominent triangular front sight post at the muzzle, and a curved grey metallic banana magazine. Create a clean 3D modeling turnaround / model sheet of THIS EXACT rifle in one wide 16:9 horizontal image, highest resolution. Four aligned views on pure solid white background: LEFT SIDE strict profile (barrel right), RIGHT SIDE strict profile (barrel left), TOP orthographic view, and THREE-QUARTER hero view. Stylized low-poly 3D game prop look, NOT pixel art. Flat matte colors only: no outlines, no line art, no shading, no grime, no ground shadows, no text, no labels, no watermark.
```

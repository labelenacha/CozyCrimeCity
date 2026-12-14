# Guía: de la hoja de referencia a un personaje 3D de calidad (Blender)

> Caso piloto: el gato atigrado naranja. La misma guía sirve para capibara, pato, cerdito y jirafa.
> Fecha: dic 2026.

---

## 1. Por qué fallaron los dos intentos anteriores

| Intento | Qué se hizo | Por qué se ve mal |
|---|---|---|
| Blender v1/v2 (`art/blender/characters/`) | Casco a partir de siluetas + **proyección de la hoja** como textura | La hoja es pixel art de ~115×140 px por gato. Al proyectarla, el contorno marrón, los píxeles y el sombreado 2D quedan "pegados" en la malla y se estiran en los costados y en la parte de arriba. Resultado: manchas, ojos enormes, colores lavados. |
| Blockbench (`art/blockbench/characters/`) | Cajas medidas sobre la hoja, cada cara pintada con su vista | Mismo problema: las vistas no coinciden entre sí y las caras de arriba o de los costados no tienen referencia. Además, las cajas rectas no se ven *chibi*. |

**Causa de fondo:** la hoja de Gemini es una **hoja de sprites animados**, no una **model sheet**.
- No tiene vista superior ni 3/4 en una pose neutra.
- El frente está caminando, el perfil está caminando y la espalda tiene otra pose: no se pueden alinear.
- Trae contorno, pixelado y sombras dibujadas que en 3D tiene que dar el motor (toon + contorno), no la textura.
- La resolución no alcanza para sacar formas ni colores con precisión.

**Conclusión:** la hoja sirve para el **diseño y el carácter**, pero no para modelar. Hacen falta referencias
hechas para modelar, y el modelo se **interpreta** en 3D (formas redondeadas + colores planos + toon), no se calca.

---

## 2. Estilo (✅ decidido el 14 dic 2026)

El modelo tiene que verse como el resto de la ciudad (low-poly redondeado, toon de 3 tonos, paleta pastel,
`src/render/materials.ts` y `src/render/palette.ts`). Estilo acordado:

- **Formas:** redondeadas y suaves (cabeza grande, cuerpo de "frijol", patas cortas tipo cono), ~2–3k triángulos.
- **Color:** colores planos en una textura pequeña (256–512 px) **pintada a mano en Blender**, sin contorno
  ni sombras dibujadas. Las rayas y el pecho crema son pintura, no geometría.
- **Contorno:** marrón oscuro con *inverted hull* (casco invertido), igual que en la hoja, controlado desde el juego.
- **Cara:** ojos, nariz y boca en una zona aparte de la textura, para cambiar expresiones (normal, feliz,
  parpadeo, K.O. con espirales, enojado) intercambiando la zona de UV.
- **Pixel art:** no se replica en la textura. Si se quiere el look pixelado, que venga del post-proceso de render
  a baja resolución (decisión **[PENDIENTE]** en CLAUDE.md), igual para todo el mundo.


---

## 3. Inputs que necesito

### 3.1 Obligatorios

#### A. *Model sheet* ortográfica del gato (lo más importante)
Una sola imagen o varias, **generadas con Gemini a partir de la hoja actual** para conservar el diseño:

- **Vistas:** frente, perfil izquierdo, espalda, **arriba**, y 3/4 frontal.
- **Misma pose en todas:** de pie en cuatro patas, patas rectas y separadas, cola hacia arriba con la curva
  de la hoja, boca cerrada, ojos abiertos, cabeza mirando al frente (no girada).
- **Proyección ortográfica**, sin perspectiva, vistas alineadas en la misma línea de suelo y al mismo tamaño
  (la punta de la oreja y la planta de las patas a la misma altura en frente, perfil y espalda).
- **Sin contorno, sin pixel art, sin sombras ni brillos:** colores planos, como un modelo de arcilla pintado.
- **Resolución:** ≥ 2048 px de ancho; cada vista de al menos 600–800 px de alto.
- **Fondo** blanco o transparente liso, sin texto encima de los dibujos.

Prompt base para Gemini (adjuntar `cat_sheet.webp`):

> Character model sheet / turnaround for 3D modeling of THIS exact orange tabby cat character.
> Orthographic views, same neutral standing pose on four legs in all views, aligned on the same ground line
> and same scale: front, left side, back, top, three-quarter front. Flat colors only, no outlines,
> no shading, no highlights, no pixel art, smooth clean shapes. Keep the exact proportions (big head,
> small body, short legs), stripe pattern, cream chest and muzzle, pink inner ears and cheeks.
> Plain white background, no text, high resolution.

Si Gemini no mantiene alineadas las vistas, mejor pedir **una vista por imagen** con el mismo prompt
y "same pose and scale as previous image", y yo las alineo.

#### B. Mapa de rayas
Vista **superior** y **lateral** del lomo, cabeza y cola mostrando solo el patrón de rayas (naranja oscuro sobre
naranja), plano. Es lo que más delata a un gato atigrado y la hoja actual no muestra el lomo desde arriba.

#### C. Hoja de expresiones de la cara (frente, plano, sin contorno)
Normal · feliz (ojos en arco) · parpadeo · dormido/K.O. · enojado/indignado · sorpresa.
Cada una al mismo encuadre y tamaño, ≥ 1024 px.

#### D. Paleta (hex)
Sacada de las referencias nuevas generadas con Gemini (`model_sheet.jpg`, `stripes.jpg` y `expressions.jpg`), 14 dic 2026:

| Zona | Hex |
|---|---|
| Pelaje base | `#FEB660` |
| Rayas | `#ED8338` |
| Crema (pecho, hocico, patas, punta de la cola) | `#FEEBC6` |
| Rosado (interior de orejas, mejillas) | `#FE9882` |
| Nariz | `#94432D` |
| Interior de la boca | `#E08070` |
| Ojos | `#2E180C` |
| Contorno (*inverted hull*), boca y cejas | `#502817` |

Y que encaje con la ciudad: `src/render/palette.ts` (cielo `#F6E7D8`, pasto `#BFE3C0`, plaza `#F3E3C8`…).

#### E. Captura del juego como referencia de escala y luz
Una captura del juego (cámara isométrica normal) con el placeholder del gato junto a un edificio o banca.
Con eso fijo cuántos píxeles ocupa el gato en pantalla → cuánto detalle vale la pena modelar.

### 3.2 Útiles (no bloquean)
- **Referencias de movimiento**: 2–3 videos o GIFs de gatos reales caminando, trotando y saltando
  (o del estilo de animación que les guste). La fila 3 de la hoja da solo 4 cuadros de caminata.
- **Un "gato de calidad" de referencia** que les guste en 3D (de cualquier juego o artista), solo como
  objetivo de nivel de acabado, **no** para copiarlo.
- **Pose de reposo sentado** y **dormido** en ortográfico si se quieren como poses especiales.

---

## 4. Lo que haré en Blender (con los inputs listos)

Cada paso termina con una **revisión con ustedes**; no avanzo al siguiente sin aprobación.

1. **Montaje de referencias:** las vistas ortográficas como *image empties* alineadas a ejes, escala real
   (≈ 0,9 m hasta las orejas, ≈ 1,05 m hasta la punta de la cola, según `src/data/player.ts`).
2. **Blockout de formas** (esferas/cápsulas con *metaballs* o *subdivision*): cabeza, cuerpo, patas, cola, orejas.
   - ✅ **Checkpoint 1 — silueta:** render ortográfico en las mismas vistas que la model sheet, superpuesto
     a la referencia, con medida automática de coincidencia de silueta. Y render en la cámara del juego.
3. **Malla final low-poly** (retopología o remesh + decimate guiado), ≤ 3k triángulos, *loops* limpios en
   hombros, caderas, cuello y base de la cola para que deforme bien.
4. **UV y textura** de 512 px con colores planos de la paleta; zona de la cara separada para expresiones.
   - ✅ **Checkpoint 2 — color:** turntable + vista isométrica del juego con luz y toon del juego.
5. **Rig cuadrúpedo simple** (~20 huesos): raíz, cadera, columna (2), pecho, cuello, cabeza, orejas (2),
   cola (4), 4 patas × 2–3 huesos. Pesos pintados y revisados en poses extremas.
6. **Animaciones** con los nombres de CLAUDE.md: `idle`, `walk`, `run`, `jump`, `fall`, `land`
   (luego `punch`, `knocked`, `getup`, `drive`). Caminata cuadrúpeda real (patrón lateral de 4 tiempos).
   - ✅ **Checkpoint 3 — movimiento:** GIF/cuadros de cada clip y prueba en el juego.
7. **Contorno** *inverted hull* y material toon en el juego (`cat-model.ts`), exportación a
   `public/models/characters/cat.glb`, origen entre las patas, +Y arriba, mira a +Z.
8. **Validación automática** del `.glb`: triángulos, huesos, nombres de clips, alto, origen, un solo material.

---

## 5. Plan de skill

Sí conviene una skill de proyecto, porque esto se repite para 5 especies y los errores (proyectar la hoja,
no comparar con la referencia, saltarse checkpoints) son fáciles de repetir.

**`.claude/skills/character-from-sheet/`** — se escribe **después** de que el gato quede aprobado, extrayendo
lo que funcionó (no antes, para no codificar un proceso que todavía no probamos).

| Archivo | Contenido |
|---|---|
| `SKILL.md` | Cuándo usarla; checklist de inputs (sección 3) que **bloquea** el trabajo si falta algo; los pasos y checkpoints de la sección 4; reglas: no proyectar sprites, no inventar diseño, comparar siempre con la referencia. |
| `prompts/gemini_model_sheet.md` | Prompts de la sección 3 (model sheet, rayas/patrón, expresiones) parametrizados por especie. |
| `scripts/setup_refs.py` | Carga y alinea las vistas como *image empties* en Blender. |
| `scripts/render_views.py` | Render ortográfico de frente/perfil/espalda/arriba + cámara isométrica del juego. |
| `scripts/silhouette_diff.py` | Compara siluetas render vs. referencia (IoU por vista + imagen de diferencias). |
| `scripts/validate_glb.py` | Verifica presupuesto, huesos, clips, alto, origen y material del `.glb`. |
| `rig/quadruped_rig.py` | Rig cuadrúpedo base reutilizable (gato, capibara, cerdito; jirafa con cuello largo; pato aparte). |

Los scripts ya existentes en `art/blender/characters/` (`cat_rig.py`, `cat_export.py`, `cat_preview.py`)
se reaprovechan donde sirvan.

---

## 6. Checklist rápida para entregar

- [x] Decisión de estilo (sección 2): colores planos + toon + contorno, sin pixel art en la textura
- [x] A. Model sheet ortográfica (5 vistas, misma pose, sin contorno, ≥ 2048 px)
- [x] B. Mapa de rayas (arriba + lado)
- [x] C. Hoja de expresiones
- [x] D. Paleta
- [ ] E. Captura del juego con escala
- [ ] (opcional) referencias de movimiento y de nivel de acabado

Todo queda en `art/references/characters/cat/`:

| Archivo | Contenido |
|---|---|
| `model_sheet.jpg` | Hoja de modelado aprobada: frente, perfil izquierdo, espalda, arriba y 3/4 (2720×1530) |
| `model_sheet_v1.jpg` | Primer intento (cabeza girada en el perfil): solo como referencia secundaria |
| `stripes.jpg` | Mapa de rayas: arriba y perfil |
| `expressions.jpg` | Expresiones: normal, feliz, parpadeo, mareado, enojado y sorprendido |
| `prompts/` | Prompts usados (se generaron en Gemini web con Nano Banana, en la conversación "Cat Character Turnaround") |

# Guía: generar un personaje 3D (de la hoja de Gemini al juego)

> Probado con el gato atigrado naranja (dic 2026). Sirve para capibara, pato, cerdito y jirafa
> cambiando la especie en los prompts y las medidas del modelo.
>
> Resumen del flujo: **hoja de sprites** → **Gemini** genera referencias limpias para modelar →
> **Blender** (scripts) arma forma, color, esqueleto y animaciones → **GLB** → **juego** (toon + contorno).

---

## 1. Por qué no se modela directo desde la hoja de sprites

Las hojas `art/references/characters/<especie>_sheet.webp` son **hojas de sprites animados en pixel art**
(~115×140 px por personaje), no hojas de modelado:
- cada vista está en otra pose (caminando, de espalda, etc.), así que no se pueden alinear;
- no hay vista superior;
- traen contorno, píxeles y sombras dibujadas, que en 3D tienen que venir del motor;
- la resolución no alcanza para medir formas ni colores.

Los dos primeros gatos (proyección de la hoja en Blender y cajas en Blockbench) salieron mal por eso.
**La hoja define el diseño y el carácter; para modelar hacen falta referencias nuevas** (sección 3).

---

## 2. Estilo (✅ decidido el 14 dic 2026)

- **Formas:** redondeadas y suaves, cabeza grande, cuerpo de "frijol", patas cortas. ≤ 3k triángulos.
- **Color:** textura de **colores planos de la paleta** (sin contorno, sombras ni píxeles dibujados).
- **Sombreado:** toon de 3 tonos del juego (`src/render/materials.ts`).
- **Contorno:** marrón oscuro con casco invertido (*inverted hull*), lo pone el juego (`src/render/cat-model.ts`).
- **Pixel art:** no va en la textura; si se adopta, vendrá de un post-proceso para todo el mundo (**[PENDIENTE]**).

---

## 3. Referencias con Gemini

### 3.1 Qué hay que generar

| # | Imagen | Para qué | Archivo |
|---|---|---|---|
| A | **Hoja de modelado**: frente, perfil izquierdo, espalda, arriba y 3/4, misma pose de pie | Medir la forma y proyectar el color | `model_sheet.jpg` |
| B | **Mapa de patrón** (rayas, manchas…): arriba y perfil | Pintar el lomo, que la hoja de sprites no muestra | `stripes.jpg` |
| C | **Expresiones**: normal, feliz, parpadeo, mareado (K.O.), enojado, sorprendido | Cara y futuras expresiones | `expressions.jpg` |

Todo va en `art/references/characters/<especie>/`, con los prompts usados en `prompts/`.
La paleta **no** se le pide a Gemini (inventa los códigos HEX): se saca de las imágenes (sección 3.6).

### 3.2 Dónde generar: Gemini web (recomendado) o API

| | Gemini web (gemini.google.com) | API (`art/tools/gemini_image.py`) |
|---|---|---|
| Requisito | Cuenta con **Google AI Pro** (la del teléfono sirve) | Clave `GEMINI_API_KEY` **con facturación de Google Cloud** |
| Costo | Incluido en la suscripción | Se paga por imagen |
| Estado (dic 2026) | ✅ Es lo que usamos | ⚠️ La clave actual está en el plan gratuito: **0 imágenes** en todos los modelos de imagen (error 429). La suscripción Pro **no** da cupo de API. |
| Ventaja | Sin configuración | Automatizable, guarda directo en el repo |

### 3.3 Paso a paso en Gemini web (con Claude en el navegador integrado)

1. Claude abre `https://gemini.google.com/app` en el **navegador integrado** de la app de Claude.
   **Tú inicias sesión** con la cuenta que tiene el plan Pro (Claude no escribe contraseñas).
2. Claude elige el modo **Neon ("Análisis más detallado")** en el selector de modelo y activa
   **Subidas y herramientas → Crear imagen**. Gemini usa entonces **Nano Banana** (en dic 2026 decía "Nano Banana 3").
3. **Tú adjuntas** la hoja de sprites (`art/references/characters/<especie>_sheet.webp`) con el **+** o
   arrastrándola. Claude no puede usar el selector de archivos del sistema.
4. Claude fija **Relación de aspecto: 16:9**, escribe el prompt A (sección 3.4) y lo envía.
   Cada imagen tarda **1 a 2 minutos**.
5. Claude revisa el resultado con los criterios de la sección 3.5 y, si hace falta, manda la corrección
   **en la misma conversación** (así Gemini mantiene el personaje). Tope sugerido: 3 intentos por imagen.
6. Con la hoja A aprobada, en la misma conversación: prompt B (patrón) y prompt C (expresiones).
7. **Descarga:** menú **⋯ → Descargar** de cada imagen (resolución completa, 2720×1530).
   - Desde el navegador integrado la descarga **sí funciona**, pero tarda unos segundos y llega a
     `~/Downloads/` como `Gemini_Generated_Image_<código>.jpeg`. Los nombres no dicen qué es cada una:
     Claude las identifica mirando el contenido.
   - Ojo: el menú de la imagen también escribe en el portapapeles. Revisa antes de pegar.
   - Claude pide permiso antes de descargar (nombre, origen y tamaño).
8. Claude las copia a `art/references/characters/<especie>/` con los nombres de la tabla 3.1
   y guarda los prompts en `prompts/`.

### 3.4 Prompts que funcionaron (reemplaza `<...>` según la especie)

**A. Hoja de modelado** (con la hoja de sprites adjunta):

```
The attached sprite sheet shows my original game character: a cute chibi <species description: e.g. orange tabby cat (big round head, small bean-shaped body, short legs, cream chest/muzzle/paws, pink inner ears and cheeks, darker orange stripes on head, back, legs and tail, curved tail, big shiny black eyes)>. Create a character turnaround / model sheet of THIS EXACT <species> for 3D modeling, in one wide horizontal 16:9 image, highest resolution. Five ORTHOGRAPHIC views (no perspective), left to right: FRONT, LEFT SIDE (facing left), BACK, TOP (seen from directly above, head pointing up in the image), THREE-QUARTER FRONT. The SAME neutral pose in all five views: standing on all four legs, legs straight and slightly apart, head looking straight forward (not tilted, not turned), mouth closed, eyes open, tail raised with the same gentle curve. All views at exactly the same scale, standing on the same horizontal ground line, ear tips at the same height in front, side and back views, clear space between views. Keep the exact same design, proportions, colors and stripe pattern. Clean smooth illustration, NOT pixel art. Flat colors only: no outlines, no line art, no shading, no gradients, no highlights, no ground shadows. Plain pure white background, no text, no labels, no watermark.
```

**A — corrección** (la primera versión del gato tenía la cabeza girada en el perfil y la vista superior inclinada):

```
Very good design, keep it exactly. Fix these problems for 3D modeling, in the same 16:9 layout with five views: 1) LEFT SIDE view must be a strict profile: head also in pure profile (only one eye visible, nose pointing left), NOT turned toward the viewer; all four paws flat on the ground, legs straight, NOT walking. 2) FRONT view strictly frontal and symmetrical, head not turned. 3) BACK view strictly from behind and symmetrical. 4) TOP view strictly from directly above (bird's eye, 90 degrees down): we see the top of the head, both ears, the back and the tail, no face visible. 5) Same standing pose and same size in all views, all paws on the same ground line. Make the <species> bigger so they fill the image. Flat colors, no outlines, white background, no text.
```

**B. Mapa de patrón:**

```
Perfect, this is the approved model sheet. Now, using exactly this <species>, create a <stripe/spot> pattern reference: two large orthographic views side by side in one 16:9 image, same standing pose and proportions as the model sheet. 1) TOP view (seen from directly above, head pointing up), showing all <stripes> on the head, back and tail. 2) LEFT SIDE strict profile, showing all <stripes> on the head, body, legs and tail. <Base color> base, <pattern color> <stripes>, cream areas cream. <Stripes> must be clear, clean shapes and match the model sheet exactly. Flat colors, no outlines, no shading, no fur texture, white background, no text.
```

**C. Expresiones:**

```
Great. Now a facial expression sheet of exactly this <species> (same head shape and face as the approved model sheet): only the head, seen strictly from the FRONT, orthographic, head straight, identical size and position in every panel, in a 3x2 grid in one 16:9 image. Expressions: 1) neutral, eyes open; 2) happy, eyes closed as upward arcs, small smile; 3) blink, eyes fully closed as straight lines; 4) dizzy / knocked out, cartoon spiral eyes, cute, no injuries; 5) annoyed, frowning eyebrows, little pout; 6) surprised, wide round eyes, small open mouth. Only the eyes, eyebrows and mouth change between panels. Flat colors, no outlines, no shading, white background, no text.
```

**A — versión bípeda** (los personajes van de pie para poder disparar y manejar; se pide en la misma
conversación, después de aprobar la hoja original, así conserva el diseño). Prompt usado para el gato:

```
New design change: this exact same cat character now stands and walks UPRIGHT on its two hind legs, like a cute chibi cartoon character (it will hold a toy water pistol in the game). Keep the exact same head, face, colors, stripe pattern, cream chest and muzzle, pink inner ears and cheeks, and tail. Create a character turnaround / model sheet for 3D modeling in one wide 16:9 image, highest resolution. Five ORTHOGRAPHIC views (no perspective), left to right: FRONT, LEFT SIDE (facing left, strict profile, only one eye visible), BACK, THREE-QUARTER FRONT, and a small TOP view (seen from directly above). The SAME neutral rigging pose in all views: standing upright on two hind legs, feet slightly apart and flat on the ground, body straight, arms held slightly away from the body (A-pose, about 30 degrees down from horizontal) with open front paws as little hands, head looking straight forward, mouth closed, eyes open, tail hanging down behind with a gentle curve at the tip. Chibi proportions: big round head about 40 percent of the total height, short soft body, short arms and legs, big round feet. All views at exactly the same scale on the same ground line, ear tips at the same height, clear space between views. Clean smooth illustration, NOT pixel art. Flat colors only: no outlines, no line art, no shading, no gradients, no highlights, no ground shadows. Plain pure white background, no text, no labels, no watermark.
```

**Arreglos rápidos** si algo sale mal:
- Con contorno, sombras o pixel art → `Same image but remove all outlines and shading, flat colors only, not pixel art.`
- El personaje cambió → `The <species> changed. Match the original sheet exactly: same proportions and pattern.`
- Las vistas no se alinean → pedir **una vista por imagen**, cada una con `Same pose, same size and same framing as the previous image.`

### 3.5 Cómo revisar la hoja de modelado antes de aceptarla

- [ ] Frente y espalda **simétricos**, cabeza sin girar.
- [ ] Perfil **estricto**: un solo ojo visible, cuatro patas apoyadas, sin dar un paso.
- [ ] Vista superior **cenital** (no se ve la cara).
- [ ] Misma pose, tamaño y línea de suelo en todas las vistas.
- [ ] Colores planos, sin contorno, sin pixel art, fondo blanco.
- [ ] Es **el mismo personaje** que la hoja de sprites (proporciones, colores, patrón).

Aunque la hoja pase la revisión, Gemini no es 100 % consistente entre vistas. En el gato, la cola sube
más en el frente que en el perfil, y en la espalda tapa la nuca. Los scripts lo compensan (sección 4.3).

### 3.6 Paleta

Se saca de las imágenes generadas (cuantización de colores) y se anota aquí y en `paint_texture.py`.
Paleta del gato:

| Zona | Hex |
|---|---|
| Pelaje base | `#FEB660` |
| Rayas | `#ED8338` |
| Crema (pecho, hocico, patas, punta de la cola) | `#FEEBC6` |
| Rosado (interior de orejas, mejillas) | `#FE9882` |
| Nariz | `#94432D` |
| Interior de la boca | `#E08070` |
| Ojos | `#2E180C` |
| Contorno, boca y cejas | `#502817` |

### 3.7 Por API (cuando la clave tenga facturación)

```bash
fish -c 'python3 art/tools/gemini_image.py --prompt-file art/references/characters/cat/prompts/model_sheet.txt --ref art/references/characters/cat_sheet.webp --out art/references/characters/cat/model_sheet.png --aspect 16:9 --size 2K'
```

- La clave está como variable universal de **fish**; desde zsh/bash hay que correrlo vía `fish -c`.
- Modelo por defecto `gemini-3-pro-image` (Nano Banana Pro); `--model gemini-3.1-flash-image` es más barato.
- El script manda cada pedido por separado: para B y C, adjunta también la hoja A aprobada con un segundo `--ref`.

---

## 4. Modelado en Blender (scripts en `art/blender/characters/cat_biped/`)

> **Postura (15 dic 2026): los personajes son bípedos.** El gato actual está en `cat_biped/`
> (escala 1,0 m hasta las orejas, esqueleto con brazos y manos). `cat_hq/` es el gato cuadrúpedo anterior
> y la tabla de problemas de 4.3 viene de él; las mismas reglas se aplicaron al bípedo.
> En el bípedo, la cola de la vista de espalda sube pegada a la columna: `paint_texture.py` toma el color
> de al lado de la cola para el lomo, y no pinta en el costado del torso la mano que el perfil dibuja delante.

Blender corre con el **add-on MCP** y Claude ejecuta cada script con
`exec(open('<ruta>').read(), ns)`. Los marcados "sistema" corren con `python3` normal.
Para una especie nueva: copiar la carpeta a `art/blender/characters/<especie>_hq/` y ajustar las medidas.

### 4.1 Orden de los scripts

| # | Script | Dónde | Qué hace |
|---|---|---|---|
| 1 | `make_refs.py` | sistema | Recorta frente, perfil, espalda, 3/4 y arriba de la hoja A a **una escala** (0,9 m hasta las orejas) y **una línea de suelo**, y borra pedazos de las vistas vecinas → `refs/` |
| 2 | `build_blockout.py` | Blender | Arma la forma con elipsoides, conos y curvas (medidas en metros en `HEAD`, `BODY_*`, `LEGS`, `EAR`, `TAIL`…), las funde con *remesh* por vóxeles, suaviza y reduce a ~2800 triángulos. Origen en el suelo, mira a −Y. |
| 3 | `render_views.py` + `compare.py` | Blender + sistema | Renderiza las siluetas en el encuadre de `refs/` y mide la coincidencia (IoU) por vista → `_preview/compare.png` (magenta = falta, verde = sobra). |
| 4 | `uv_dump.py` | Blender | UV automático y volcado de triángulos → `_build/mesh.npz` |
| 5 | `paint_texture.py` | sistema | Pinta `textures/cat_albedo.png` (1024²): cada texel toma el color de la vista que mejor lo mira, reducido a la paleta. |
| 6 | `apply_texture.py` | Blender | Asigna la textura y renderiza `_preview/tex_*.png` |
| 7 | `rig_anim.py` | Blender | Esqueleto cuadrúpedo (23 huesos), pesos automáticos corregidos y clips `idle`, `walk`, `run`, `jump`, `fall`, `land` |
| 8 | `anim_preview.py` | Blender | Cuadros de cada clip → `_preview/anim_*.png` |
| 9 | `export_glb.py` | Blender | Exporta a `public/models/characters/cat.glb` |
| 10 | `validate_glb.py` | sistema | Revisa triángulos ≤ 3000, clips, huesos, material con textura, origen en el suelo y que mire a +Z |

`_preview/` y `_build/` no se versionan: se regeneran.

### 4.2 Revisiones

1. **Silueta** (después del paso 3): IoU ≥ 0,85 en frente, perfil y espalda, más un render isométrico.
   El gato llegó a 0,88 / 0,86 / 0,90 en 5 rondas de ajuste de medidas.
2. **Color** (paso 6): vistas texturizadas comparadas lado a lado con la hoja.
3. **Movimiento** (paso 8) y **en el juego**: el personaje carga sin errores, con los 6 clips, y las
   pruebas pasan (`npm run typecheck`, `npm test`, `npm run test:e2e`).

### 4.3 Problemas que ya aparecieron (y cómo se resolvieron)

| Síntoma | Causa | Solución (ya en los scripts) |
|---|---|---|
| Recortes con pedazos de la vista vecina, nariz cortada | Vistas muy juntas en la hoja | Recortes de 700 px de ancho + `isolate()` en `make_refs.py` |
| Malla con origen en la cabeza | `join()` hereda el origen del primer objeto | `transform_apply(location=True)` después de unir |
| Orejas como cuernitos | Cono enterrado en el cráneo | Base de la oreja más ancha y más alta (`EAR`) |
| Borde duro en las caderas | Tapa plana del cilindro de la pata | Elipsoides de hombro y anca (`haunch_*`) |
| Collar rosado bajo la cabeza | Sombreado del cuello en la hoja cuantizado como rosado | Bajo la cabeza, rosado → crema y oscuros → raya |
| Mancha rosada en la nuca | Interior de la oreja (vista frontal) proyectado sobre el cráneo | Rosado solo fuera del cráneo |
| **Línea de cola en la nuca** | En la vista de espalda la cola tapa la nuca | La nuca se pinta desde la vista superior |
| **La cabeza se infla** al mover una oreja | Los pesos automáticos dieron parte del cráneo a las orejas | `fix_ear_weights()`: las orejas solo mueven lo que sobresale del cráneo y está sobre su base |
| Patas que se cruzan en el galope | Amplitud excesiva | Amplitud 32° en `run` |

### 4.4 Ajustes por especie

- **Medidas:** se toman fila por fila de `refs/side.png` y `refs/front.png` (ancho de la silueta a cada
  altura) y se convierten con `K = 0,9/602` m/px, ajustando 602 al alto real hasta las orejas.
- **Rig:** el de `rig_anim.py` sirve para cuadrúpedos (gato, capibara, cerdito). La jirafa necesita más
  huesos de cuello; el pato es bípedo y necesita su propio esqueleto.
- **Patrón:** gato = rayas; los demás pueden no tenerlo (entonces la imagen B se omite).
- **Altura en el juego:** `PLAYER_MODEL_HEIGHT` en `src/data/player.ts`, o el equivalente para NPCs.

---

## 5. En el juego

- `src/render/cat-model.ts` carga el GLB, lo normaliza al alto pedido, aplica el material toon con la
  textura y agrega el **contorno** (copia de la malla con caras invertidas, inflada según la normal antes
  del skinning, así sigue la animación). Color `#502817`, grosor 0,011 m.
- Los clips se eligen según `AnimState` (`src/systems/locomotion.ts`); `walk` y `run` ajustan su velocidad
  a la del personaje.
- Para verlo: `npm run dev` (o la configuración `dev-alt` de `.claude/launch.json` en el puerto 5174 si la
  5173 está ocupada).

---

## 6. Pendientes y mejoras conocidas del gato

- Algunas manchas crema en los costados del pecho y las patas delanteras (la silueta no calza exacta con la hoja).
- El rosado del interior de las orejas quedó tenue.
- Animaciones hechas por código: funcionan, pero un animador las haría con más gracia.
- Al caminar rápido las patas resbalan un poco (igual que el modelo anterior).
- Expresiones: `expressions.jpg` ya existe, pero la cara todavía no cambia en el juego.

---

## 7. Plan de skill

Cuando se haga el segundo personaje, conviene convertir esta guía en una skill de proyecto
(`.claude/skills/character-from-sheet/`), con:
- la checklist de la sección 3 como requisito antes de empezar;
- los prompts de 3.4 parametrizados por especie;
- los scripts de la sección 4 generalizados (medidas en un archivo de datos por especie).

Así se extrae de dos casos reales y no de uno solo.

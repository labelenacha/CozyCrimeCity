# H2 — Barrio modular: diseño

> Fecha: 14 dic 2026. Hito: H2 del [ROADMAP](../../../ROADMAP.md). Reglas generales: [CLAUDE.md](../../../CLAUDE.md).

## 1. Intención

Que la ciudad deje de estar escrita a mano (cajas sueltas en `src/world/greybox.ts`) y pase a
**armarse desde un archivo de datos** con piezas en grilla. Es la base que necesitan H3 (autos que
circulan por calles con carriles) y H4 (peatones por senderos, tráfico por carriles). Debe correr a
60 FPS en un móvil de gama media.

**Definición de hecho:** un barrio de ~8×8 celdas generado desde un archivo de datos, a 60 FPS en
móvil de gama media (medido por simulación, ver §5), **con las primeras piezas finales de Blender ya en
el juego** (kit de calle completo, casa, árbol otoñal y farol). El arte está en el camino crítico de H2.

### Metas
- Mapa en datos → generador → render instanciado + colisiones + grafo de navegación.
- Cambiar el barrio = editar el archivo del mapa, sin tocar código.
- Las piezas se ven en greybox si falta su `.glb`, y con arte final cuando existe (reemplazo transparente).
- Primeras piezas finales de Blender: kit de calle, casa, árbol otoñal y farol.

### No metas (H2)
- Autos, peatones o tráfico en movimiento (H3/H4). Solo se construye el grafo y se dibuja en depuración.
- Editor visual de mapas.
- Varios barrios o carga por zonas (streaming).
- Interiores de casas.

### Anti-metas (sería un fracaso aunque funcione)
- Bajar de 60 FPS en móvil por tener un objeto de dibujo por pieza.
- Que el gatito se trabe en cordones, esquinas o bordes de lotes.
- Perder lo que hacía divertido el greybox de H1 (escaleras, rampas, cosas a las que saltar).

## 2. Decisiones tomadas

| Decisión | Valor | Quién |
|---|---|---|
| Tamaño de celda | **6 m** | equipo |
| Tamaño del barrio | **8×8 celdas = 48 × 48 m** | propuesta aceptada |
| Formato del mapa | grilla de caracteres en TS (`src/data/maps/`) | propuesta aceptada |
| Imágenes de referencia | **Gemini por la interfaz web**, generadas por Claude con el navegador (no el script de API) | equipo |
| Arte final en H2 | **Sí**: H2 no se cierra sin las piezas de Blender en el juego | equipo |
| Revisiones de arte | **Solo al final**, ya en el juego (sin checkpoints intermedios) | equipo |
| Verificación de 60 FPS | **Solo simulación** en el navegador (sin prueba en teléfono físico) | equipo |

## 3. Enfoques considerados

1. **Grilla de caracteres en TS + auto-tiling** *(elegido)*. Cada celda es un carácter (`#` calle,
   `H` casa…). El generador deduce la pieza de calle (recta, esquina, T, cruce, final) y su rotación
   mirando las 4 vecinas. Se lee el barrio "de un vistazo" en el código, es trivial de testear con
   Vitest y casi imposible de dejar inconsistente.
2. **Lista JSON de piezas con tipo y rotación.** Control total, pero hay que escribir la rotación de
   cada esquina a mano y es fácil dejar calles que no conectan. Más verboso para 64 celdas.
3. **Editor externo (Tiled, `.tmj`).** Edición visual cómoda, pero agrega herramienta, formato y
   dependencia para un mapa de 8×8. Se puede reconsiderar si el mapa crece mucho después del MVP.

## 4. Diseño

### 4.1 Medidas de la celda (6 m)

Celda de calle (perfil transversal, de borde a borde):

```
| vereda 0,8 | carril 2,2 | carril 2,2 | vereda 0,8 |   = 6,0 m
```

- **Calzada:** 4,4 m, dos carriles de 2,2 m, a nivel 0. Circulación por la **derecha**.
- **Vereda:** 0,8 m a cada lado, elevada **0,15 m** (cordón). El autostep del jugador (≤ 0,35 m) la sube solo.
- Las veredas continúan por las esquinas; en cruces y T se marcan **cruces peatonales** (franjas pintadas).
- Un **final de calle** (`end`) cierra con vereda en el extremo.
- Las celdas que no son calle (lotes) están a nivel 0,15 m (mismo nivel que la vereda) para que
  caminar de la vereda al lote no tenga escalón.

Cálculo de referencia: auto compacto previsto en H3 ≈ 1,7 m de ancho → cabe en carril de 2,2 m.

### 4.2 Formato del mapa

`src/data/maps/barrio-1.ts`:

```ts
export const BARRIO_1: CityMapDef = {
  name: 'barrio-1',
  cell: 6,
  rows: [
    'H#HHTH#H',
    '########',
    'H#PPTH#H',
    'H#PP.H#H',
    '########',
    'T#HHJH#T',
    'H#H.HH#H',
    'H#HHHT#H',
  ],
  seed: 1,
};
```
(El diseño final del barrio lo arma el builder respetando: calles conectadas en una red,
una plaza de 2×2, al menos un lote de juegos `J`, y que todo lote toque una calle.)

| Carácter | Celda | Contenido |
|---|---|---|
| `#` | calle | pieza de calle según vecinas (recta / esquina / T / cruce / final) + faroles |
| `H` | lote de casa | casa (huella ≈ 4 × 4 m) mirando a la calle vecina; jardín y árbol opcional |
| `P` | plaza | piso de plaza; si el bloque `P` es 2×2, se trata como una sola plaza con bancas y fuente/kiosco |
| `T` | parque | pasto con 2–4 árboles y una banca |
| `J` | lote de juegos | escalera + terraza, rampa y cajas para saltar (lo de H1, compactado en 6×6) |
| `.` | baldío | pasto |

Fila 0 = norte (−Z), columna 0 = oeste (−X). El centro del mapa queda en el origen del mundo.
Variación determinista con `seed` (qué casa, qué color, rotación de árboles), para que el barrio
sea siempre el mismo.

### 4.3 Generador (lógica pura, sin Three.js)

`src/world/city/` — testeable con Vitest:

- `parseMap(def) → CityGrid`: valida caracteres, tamaño rectangular.
- `resolveRoads(grid) → RoadPiece[]`: para cada `#`, máscara de vecinas N/E/S/O → `{ kind: 'straight'|'corner'|'tee'|'cross'|'end', rotation: 0|90|180|270 }`.
- `layoutCity(grid) → CityLayout`: lista de **instancias** `{ piece: PieceId, x, z, rotY, variant }`
  (calles, casas, árboles, faroles, bancas…), con reglas de props:
  - faroles en veredas cada 2 celdas de calle, alternando lados; nunca en cruces;
  - casas orientadas hacia una calle vecina (prioridad N, E, S, O);
  - árboles en parques/jardines con posición jitter dentro de la celda, sin solaparse.
- `buildColliders(layout, pieces) → ColliderBox[]`: cajas (centro, medidas, rotación Y) a partir de
  las colisiones declaradas por cada pieza en coordenadas locales.
- `buildNavGraph(grid) → { lanes, walkways }`:
  - **carriles**: nodos en el centro de cada carril en los bordes de celda; aristas dirigidas
    (por la derecha); en cruces/T/esquinas, conexiones de giro (recto, izquierda, derecha); en `end`, vuelta en U.
  - **senderos**: nodos en las veredas (bordes y esquinas) y aristas no dirigidas; cruces
    peatonales unen veredas opuestas en cruces y T. Plazas y parques suman nodos en su interior.

### 4.4 Catálogo de piezas (datos)

`src/data/city-pieces.ts`: una entrada por `PieceId`:

```ts
{ id: 'road_straight', model: 'models/city/road_straight.glb', greybox: greyboxRoadStraight,
  colliders: [ /* cajas locales */ ], castShadow: false }
```

PieceIds del H2: `road_straight`, `road_corner`, `road_tee`, `road_cross`, `road_end`,
`lot_ground`, `plaza_floor`, `house_small` (con 2–3 variantes de color), `tree_autumn`,
`street_lamp`, `bench`, `playground` (escalera/rampa/cajas).

- **Greybox** de cada pieza: geometría simple generada en código, colores de la paleta.
- **Colisiones** de cada pieza declaradas en datos (cajas). Escaleras siguen la regla de CLAUDE.md:
  se ven con peldaños, colisionan como rampa invisible (se reutiliza `rampTransform`/`stairsRamp`).
- Bordes invisibles alrededor del mapa (como hoy).

### 4.5 Render instanciado

`src/render/city-renderer.ts`:
- Por cada `PieceId`, por cada sub-malla (geometría + material) de su modelo → **una `InstancedMesh`**
  con todas sus instancias. Objetivo: **< 40 draw calls de la ciudad en la pasada principal**, y
  **< 100 en total por cuadro** según `renderer.info.render.calls` (incluye pasada de sombras, gato,
  contorno, sombra blob y base). *(Criterio fijado por Claude.)*
- Las variantes de color de las casas se hacen con **color por instancia** (`InstancedMesh.setColorAt`
  o desplazamiento de UV en el atlas), no con mallas separadas, para no multiplicar draw calls.
  *(Decisión de Claude.)*
- Materiales toon compartidos (`toonMaterial`) o la textura de paleta compartida de los `.glb`.
- Sombras: casas, árboles y faroles proyectan; suelo y calles solo reciben.
- El suelo exterior al mapa: pasto plano grande para que no se vea el "fin del mundo" (el mapa queda
  como maqueta sobre una base, con la niebla actual).

### 4.6 Carga de modelos

`src/render/model-library.ts`:
- `GLTFLoader` con caché por URL; carga todas las piezas al iniciar (pantalla de carga existente).
- Si el `.glb` no existe o falla → se usa el greybox de la pieza, con aviso en consola (no error).
- Normaliza: escala 1 u = 1 m, pivot en la base (lo garantiza el pipeline de arte).

### 4.7 Depuración

- Panel F3: draw calls (ya existe), instancias totales.
- Tecla/opción para **dibujar el grafo de navegación** (líneas de carriles con flechas y senderos),
  necesario para validar H4 a ojo.

### 4.8 Arte (pista Arte)

1. **Referencias en Gemini (web):** Claude maneja la interfaz web de Gemini en el navegador con la
   sesión del equipo; si pide iniciar sesión, se le pide al equipo que lo haga. kit de calle visto desde arriba/isométrico,
   casa cozy pequeña (frente, lado, isométrica), árbol otoñal, farol. Estilo: low-poly redondeado,
   colores planos de la paleta, coherente con el gato. Se guardan en `art/references/city/`.
   Todo original; las imágenes de inspiración son solo de estilo.
2. **Blender vía MCP:** modelar a partir de esas referencias, cumpliendo presupuestos
   (calle y props ≤ 500 tris; casa ≤ 5k; árbol y farol ≤ 500), pivot en la base, 1 u = 1 m,
   **textura de paleta compartida** `public/textures/palette.png` (atlas de colores planos) para que
   todas las piezas compartan un material.
   Fuentes en `art/blender/city/` con scripts reproducibles (como el gato).
3. **Exportar** a `public/models/city/<pieza>.glb` y validar (tris, pivot, escala).
4. **Revisión:** una sola, al final, con todo ya en el juego.

"Kit de calle" = las **5 piezas** (`road_straight`, `road_corner`, `road_tee`, `road_cross`, `road_end`);
son geometría plana y barata. *(Decisión de Claude.)*

Las piezas de calle deben medir exactamente 6 × 6 m y calzar entre sí sin rendijas.

### 4.9 Lo que pasa con el greybox de H1

`src/world/greybox.ts` se retira: lo reutilizable (rampas, escaleras y sus tests) pasa a
`src/world/city/`, y las cosas para saltar viven en la pieza `playground` (`J`).
El spawn del jugador se mueve a una vereda o la plaza del nuevo mapa.

## 5. Pruebas

- **Vitest:** parseo y validación del mapa; auto-tiling (todas las combinaciones de vecinas → pieza
  y rotación correctas); layout determinista con la misma semilla; colisiones de piezas rotadas;
  grafo: carriles fuertemente conexos en la red de calles, todo lote alcanzable por senderos,
  rampas/escaleras subibles (tests actuales migrados).
- **Playwright:** el juego carga con el nuevo mapa en escritorio y móvil; el gatito puede ir
  caminando desde el spawn hasta un punto al otro lado del barrio (usando `teleport` + movimiento),
  sin caer bajo el suelo.
- **Rendimiento (simulación, sin teléfono físico):** prueba Playwright en viewport móvil horizontal con
  CPU ralentizada 4× (CDP `Emulation.setCPUThrottlingRate`) recorriendo el barrio; criterio: tiempo
  medio de cuadro ≤ 16,7 ms y percentil 95 ≤ 25 ms, más los límites de draw calls de §4.5.
  *(Proxy fijado por Claude: no reemplaza a un teléfono real, pero es lo acordado.)*

## 6. Lo que queda al builder

- Diseño exacto de la grilla del barrio (respetando las reglas de 4.2).
- Formas del greybox de cada pieza y su paleta dentro de `PALETTE`.
- Detalle de cómo se trocea el `.glb` en `InstancedMesh` y la estructura interna de módulos.
- Densidad exacta de props (faroles, bancas, árboles) mientras se respete el presupuesto.
- Diseño del atlas de paleta (tamaño, orden de colores).

## 7. Decisiones que se actualizan en CLAUDE.md / ROADMAP al cerrar

- Tamaño de celda: 6 m. Mapa inicial: un barrio de 8×8.
- Pista Arte H1: corregir la mención a Blockbench (el gato final se hizo en Blender).

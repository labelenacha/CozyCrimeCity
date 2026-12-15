# H2 — Barrio modular: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** reemplazar el greybox a mano de H1 por un barrio de 8×8 celdas de 6 m generado desde un archivo de datos, con render instanciado, colisiones y grafo de navegación, y con las primeras piezas finales de Blender en el juego.

**Architecture:** lógica pura en `src/world/city/` (mapa → auto-tiling → layout de instancias → cajas de colisión → grafo de navegación), testeada con Vitest y sin Three.js. El render (`src/render/city-*.ts`) arma una `InstancedMesh` por sub-malla de cada pieza, usando el `.glb` de `public/models/city/` si existe o el greybox de la pieza si no. La física recibe las cajas ya calculadas.

**Tech Stack:** TypeScript strict, Three.js 0.187 (`GLTFLoader`, `InstancedMesh`), Rapier 0.21, Vitest, Playwright, Blender vía MCP, web de Gemini con el navegador integrado.

**Spec:** [docs/superpowers/specs/2026-12-14-h2-barrio-modular-design.md](../specs/2026-12-14-h2-barrio-modular-design.md)

## Global Constraints

- Celda **6 m**; mapa **8×8**; fila 0 = norte (−Z), columna 0 = oeste (−X); centro del mapa en el origen.
- Perfil de calle: vereda 0,8 m | carril 2,2 m | carril 2,2 m | vereda 0,8 m. Vereda y lotes a **0,15 m**; calzada a 0. Circulación por la **derecha**.
- Ejes: +Y arriba, 1 u = 1 m; pivot de cada pieza en la base, centrado.
- Presupuestos: calle y props ≤ 500 tris; casa ≤ 5k; árbol y farol ≤ 500.
- Draw calls: ciudad **< 40** en la pasada principal; **< 100** por cuadro en total (`renderer.info.render.calls`, sombras incluidas).
- Rendimiento (simulación): viewport móvil horizontal, CPU 4× más lenta, cuadro medio **≤ 16,7 ms** y p95 **≤ 25 ms**.
- Escaleras: se ven con peldaños, colisionan como rampa invisible. Autostep ≤ 0,35 m.
- Docs, comentarios y commits en español; identificadores en inglés; nombres de assets en `snake_case` inglés.
- Nada de lógica de `src/world/city/` importa `three`.
- Arte original; referencias generadas en **la web de Gemini** (no `art/tools/gemini_image.py`).
- Revisión de arte con el equipo **solo al final** (tarea 11).

## Review Focus

1. **Bordes entre vereda y lote o calle en ángulos y esquinas:** el gatito no debe trabarse al pasar de la calzada (0) a la vereda (0,15) en diagonal, ni quedar atrapado en la esquina interior de un cruce. → test e2e en la tarea 7 que recorre una diagonal por un cruce.
2. **El mapa mal escrito** (fila más corta, carácter desconocido, calle aislada, lote sin calle vecina) debe fallar con un mensaje que diga fila/columna, no con un barrio roto. → tests en la tarea 1.
3. **Falta un `.glb` o viene mal** (404, sin mallas): el juego debe cargar igual con greybox y solo avisar en consola con `console.warn` (el smoke test cuenta los `console.error`). → test en la tarea 6.
4. **Piezas rotadas cuyas colisiones no coinciden con lo que se ve** (casa girada 90°, cajas de juegos). → test de rotación en la tarea 4 y verificación visual con el panel en la tarea 7.
5. **El gatito cae fuera de la maqueta o reaparece mal** tras cambiar el spawn al nuevo mapa. → e2e de respawn en la tarea 7.

---

## Estructura de archivos

| Archivo | Responsabilidad |
|---|---|
| `src/world/city/types.ts` | Tipos compartidos: `CityMapDef`, `CellKind`, `CityGrid`, `Side`, `RoadKind`, `PieceId`, `PieceInstance`, `ColliderBox`, grafo. |
| `src/world/city/map.ts` | `parseMap`, `cellCenter`, `neighbors`. |
| `src/world/city/roads.ts` | `roadMask`, `resolveRoad`. |
| `src/world/city/rng.ts` | `mulberry32(seed)` determinista. |
| `src/world/city/layout.ts` | `layoutCity` → instancias de piezas y props. |
| `src/world/city/ramps.ts` | `Ramp`, `Stairs`, `rampTransform`, `stairsBlocks`, `stairsRamp` (movido desde `greybox.ts`). |
| `src/world/city/colliders.ts` | Cajas de losas (calle/lote) desde la máscara + colisiones de piezas rotadas. |
| `src/world/city/nav.ts` | `buildNavGraph` (carriles y senderos). |
| `src/world/city/physics.ts` | `buildCityColliders(rapier, world, boxes, bounds)`: único archivo de `city/` que toca Rapier. |
| `src/data/maps/barrio-1.ts` | El mapa del barrio. |
| `src/data/city-pieces.ts` | Catálogo de piezas: modelo, colisiones locales, sombras, variantes de color. |
| `src/render/city-greybox.ts` | Geometría greybox de cada `PieceId`. |
| `src/render/model-library.ts` | Carga y caché de `.glb` → partes (geometría + material toon). |
| `src/render/city-renderer.ts` | `InstancedMesh` por parte; color por instancia. |
| `src/render/nav-debug.ts` | Dibujo del grafo (tecla N con el panel visible). |
| `art/references/city/` | Referencias de Gemini. |
| `art/blender/city/` | Scripts y `.blend` de las piezas. |
| `public/models/city/*.glb`, `public/textures/palette.png` | Arte exportado. |

Se borran: `src/world/greybox.ts`, `tests/unit/greybox.test.ts` (sus tests pasan a `tests/unit/city-ramps.test.ts`).

---

### Task 1: Mapa en datos y validación

**Files:**
- Create: `src/world/city/types.ts`, `src/world/city/map.ts`, `src/data/maps/barrio-1.ts`
- Test: `tests/unit/city-map.test.ts`

**Interfaces:**
- Produces:
  - `type CellKind = 'road' | 'house' | 'plaza' | 'park' | 'playground' | 'empty'` (caracteres `# H P T J .`).
  - `interface CityMapDef { name: string; cell: number; rows: readonly string[]; seed: number; spawn: { col: number; row: number } }`
  - `interface CityGrid { cols: number; rows: number; cell: number; seed: number; kinds: CellKind[] /* row-major */; spawn: { col: number; row: number } }`
  - `type Side = 'N' | 'E' | 'S' | 'W'`
  - `parseMap(def: CityMapDef): CityGrid` — lanza `Error` con fila y columna.
  - `kindAt(grid, col, row): CellKind | null` (null fuera del mapa).
  - `cellCenter(grid, col, row): { x: number; z: number }` — `x = (col - (cols-1)/2) * cell`, `z = (row - (rows-1)/2) * cell`.
  - `mapBounds(grid): { halfX: number; halfZ: number }`.
  - `BARRIO_1: CityMapDef` (8×8, `cell: 6`).

- [ ] **Step 1: Escribir los tests**

```ts
describe('parseMap', () => {
  it('lee BARRIO_1 como 8×8 de 6 m', () => {
    const g = parseMap(BARRIO_1);
    expect([g.cols, g.rows, g.cell]).toEqual([8, 8, 6]);
  });
  it('centra el mapa en el origen', () => {
    const g = parseMap(BARRIO_1);
    expect(cellCenter(g, 0, 0)).toEqual({ x: -21, z: -21 });
    expect(cellCenter(g, 7, 7)).toEqual({ x: 21, z: 21 });
    expect(mapBounds(g)).toEqual({ halfX: 24, halfZ: 24 });
  });
  it('rechaza filas de distinto largo', () => expect(() => parseMap(def(['##', '#']))).toThrow(/fila 1/));
  it('rechaza caracteres desconocidos', () => expect(() => parseMap(def(['#X']))).toThrow(/fila 0, columna 1/));
  it('rechaza una calle aislada', () => expect(() => parseMap(def(['H#H', 'HHH']))).toThrow(/calle aislada/));
  it('rechaza un lote sin calle vecina', () => expect(() => parseMap(def(['#.', '##', '..', 'H.']))).toThrow(/sin calle/));
  it('rechaza calles desconectadas entre sí', () => expect(() => parseMap(def(['##.##']))).toThrow(/no conectadas/));
  it('rechaza un spawn fuera del mapa o sobre un edificio', ...);
  it('BARRIO_1 tiene una plaza 2×2 y al menos un lote de juegos', ...);
});
```
(`def(rows)` arma un `CityMapDef` de prueba con `cell: 6`, `seed: 1` y un spawn válido.)

"Lote sin calle vecina" aplica a `house` y `playground` (4-vecindad). `plaza`, `park` y `empty` pueden no tocar calle. Orden de validación: forma → caracteres → calle aislada → calles conectadas → lotes sin calle → spawn. Las calles conectadas se comprueban con un BFS sobre las celdas `road` en 4-vecindad.

- [ ] **Step 2: Correr y ver que falla** — `npx vitest run tests/unit/city-map.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implementar** `types.ts`, `map.ts` y `barrio-1.ts`. El diseño del barrio es libre siempre que cumpla las reglas del spec §4.2, con el spawn en una celda `plaza`.
- [ ] **Step 4: Correr y ver que pasa** — el mismo comando → PASS.
- [ ] **Step 5: Commit** — `git commit -m "H2: mapa del barrio en datos y validación"`.

---

### Task 2: Auto-tiling de calles

**Files:**
- Create: `src/world/city/roads.ts`
- Test: `tests/unit/city-roads.test.ts`

**Interfaces:**
- Consumes: `CityGrid`, `kindAt`, `Side` (tarea 1).
- Produces:
  - `type RoadKind = 'straight' | 'corner' | 'tee' | 'cross' | 'end'`
  - `type QuarterTurns = 0 | 1 | 2 | 3` — `rotY = q * Math.PI / 2` (antihorario visto desde arriba).
  - `roadMask(grid, col, row): Record<Side, boolean>`: qué vecinas son calle.
  - `resolveRoad(mask): { kind: RoadKind; rot: QuarterTurns }`
  - `rotateSide(side: Side, q: QuarterTurns): Side`: un cuarto de vuelta lleva N→W, E→N, S→E, W→S.

Orientación base (rot 0) de cada pieza, que también deben respetar los modelos de Blender:
`straight` N–S · `corner` N+E · `tee` N+E+S (le falta W) · `end` solo N · `cross` todas.

- [ ] **Step 1: Escribir los tests** — tabla exhaustiva de las 15 máscaras no vacías:

```ts
const cases: [Side[], RoadKind, QuarterTurns][] = [
  [['N','S'], 'straight', 0], [['E','W'], 'straight', 1],
  [['N','E'], 'corner', 0], [['N','W'], 'corner', 1], [['S','W'], 'corner', 2], [['E','S'], 'corner', 3],
  [['N','E','S'], 'tee', 0], [['N','E','W'], 'tee', 1], [['N','S','W'], 'tee', 2], [['E','S','W'], 'tee', 3],
  [['N'], 'end', 0], [['W'], 'end', 1], [['S'], 'end', 2], [['E'], 'end', 3],
  [['N','E','S','W'], 'cross', 0],
];
it.each(cases)('%j → %s rot %i', (sides, kind, rot) => expect(resolveRoad(maskOf(sides))).toEqual({ kind, rot }));
it('rotar la orientación base reproduce la máscara', () => { /* para cada caso: rotateSide de los lados base == sides */ });
```

- [ ] **Step 2: Correr y ver que falla.**
- [ ] **Step 3: Implementar** `roads.ts`: probar las 4 rotaciones de la máscara base de cada tipo hasta que coincida.
- [ ] **Step 4: Correr y ver que pasa.**
- [ ] **Step 5: Commit** — `"H2: auto-tiling de calles"`.

---

### Task 3: Layout de piezas y props

**Files:**
- Create: `src/world/city/rng.ts`, `src/world/city/layout.ts`, `src/data/city-pieces.ts` (solo ids y medidas por ahora; los modelos se agregan en la tarea 6)
- Test: `tests/unit/city-layout.test.ts`

**Interfaces:**
- Consumes: tareas 1–2.
- Produces:
  - `type PieceId = 'road_straight' | 'road_corner' | 'road_tee' | 'road_cross' | 'road_end' | 'lot_ground' | 'plaza_floor' | 'house_small' | 'tree_autumn' | 'street_lamp' | 'bench' | 'playground'`
  - `interface PieceInstance { piece: PieceId; x: number; y: number; z: number; rotY: number; variant: number }`
  - `interface CityLayout { grid: CityGrid; instances: PieceInstance[]; spawn: { x: number; y: number; z: number }; landmarks: Record<string, { x: number; y: number; z: number }> }`
  - `layoutCity(grid: CityGrid): CityLayout`
  - `mulberry32(seed: number): () => number`
  - En `city-pieces.ts`: `SIDEWALK = 0.8`, `LANE = 2.2`, `CURB = 0.15`, `HOUSE_FOOTPRINT = 4`, `HOUSE_VARIANTS = 3`.

Reglas: cada `road` → `road_<kind>` en el centro de la celda con `rotY` de `resolveRoad`. Cada celda que no es calle lleva `lot_ground` a `y = 0`, cuya losa llega a 0,15; el bloque de plaza lleva además `plaza_floor`. `house` → `house_small` en `y = CURB`, mirando (+Z local) hacia la primera calle vecina en orden N, E, S, O, con `variant` = `floor(rng*HOUSE_VARIANTS)`. `park` → 2–4 `tree_autumn` + 1 `bench`, con jitter y sin solaparse (distancia ≥ 1,5 m). El bloque `plaza` 2×2 → 4 `bench` alrededor del centro del bloque. `playground` → 1 `playground` centrado. `street_lamp` → en celdas `straight` con `(col+row) % 2 === 0`, sobre la vereda (a `3 - SIDEWALK/2` del centro, del lado izquierdo o derecho según la paridad de `col`), en `y = CURB`. `spawn` = centro de la celda spawn a `y = CURB`. `landmarks.playground` = base de la escalera del lote `J`, en coordenadas de mundo.

- [ ] **Step 1: Escribir los tests**
  - `layoutCity(parseMap(BARRIO_1))` dos veces da exactamente las mismas instancias (determinismo).
  - Hay una instancia `road_*` por cada celda `road`, y su tipo coincide con `resolveRoad`.
  - Ningún `street_lamp` cae en una celda `tee`, `cross`, `corner` o `end`; cada farol está dentro de una franja de vereda (`|offset| ≥ 3 - SIDEWALK`).
  - Cada `house_small` mira a una celda vecina que es calle: rotar (0, 0, 1) por `rotY` apunta a esa vecina.
  - Los árboles de un parque quedan dentro de su celda y a ≥ 1,5 m entre sí.
  - Cambiar `seed` cambia variantes o posiciones de árboles; mantenerla no cambia nada.
- [ ] **Step 2: Correr y ver que falla.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr y ver que pasa.**
- [ ] **Step 5: Commit** — `"H2: layout del barrio (piezas y props)"`.

---

### Task 4: Colisiones (losas, piezas rotadas, rampas)

**Files:**
- Create: `src/world/city/ramps.ts` (mover `Ramp`, `Stairs`, `rampTransform`, `stairsBlocks`, `stairsRamp` desde `src/world/greybox.ts` sin cambiar su comportamiento), `src/world/city/colliders.ts`, `src/world/city/physics.ts`
- Modify: `src/data/city-pieces.ts` (colisiones locales por pieza)
- Test: `tests/unit/city-ramps.test.ts` (los tests actuales de `greybox.test.ts`, adaptados), `tests/unit/city-colliders.test.ts`

**Interfaces:**
- Consumes: tareas 1–3.
- Produces:
  - `interface ColliderBox { center: {x,y,z}; halfExtents: {x,y,z}; rotation: {x,y,z,w} }`
  - `slabColliders(grid): ColliderBox[]`: para cada `road`, una franja de vereda (0,8 × 0,15 × 6) por cada lado **sin** vecina calle, y un cuadrado de esquina (0,8 × 0,15 × 0,8) en cada esquina cuyos dos lados sí tienen vecina calle. Para cada no-calle, una losa de 6 × 0,15 × 6. La calzada es el suelo (y = 0).
  - `pieceColliders(layout): ColliderBox[]`: las cajas locales de `CITY_PIECES[id].colliders` rotadas por `rotY` y trasladadas a cada instancia. Las rampas y escaleras de `playground` se declaran como `Ramp`/`Stairs` locales y se convierten con `rampTransform`.
  - `buildCityColliders(rapier, world, boxes: ColliderBox[], bounds): void`: suelo, cajas y bordes invisibles a `±halfX/halfZ` (como los de hoy).
  - Pieza `playground` (local, 6 × 6): terraza 3 × 1,2 m de alto con escalera de 4 peldaños de 0,3 × 0,6; rampa de 2 × 5 a 1,5 m de alto con terraza; 3 cajas escalonadas de 0,6/1,1/1,6 m. Todo dentro de la celda.

- [ ] **Step 1: Escribir los tests**
  - Los tests de rampas y escaleras de `greybox.test.ts`, ahora contra `ramps.ts` y contra las rampas y escaleras declaradas en `playground`.
  - Una calle `straight` (N–S) genera exactamente 2 franjas, centradas en x = ±2,6 del centro de la celda, con tope en y = 0,15.
  - Un `cross` genera 0 franjas y 4 cuadrados de esquina.
  - Una `house_small` con `rotY = π/2` produce una caja cuyo eje largo intercambia X y Z respecto a `rotY = 0` (comparar las mitades proyectadas).
  - Ninguna caja de pieza sobresale de su celda.
- [ ] **Step 2: Correr y ver que falla.**
- [ ] **Step 3: Implementar.** Borrar `src/world/greybox.ts` y `tests/unit/greybox.test.ts` solo cuando `stage.ts` y `main.ts` dejen de importarlos (tarea 7). Hasta entonces, `greybox.ts` reexporta desde `ramps.ts`.
- [ ] **Step 4: Correr** `npm test` → todo PASS.
- [ ] **Step 5: Commit** — `"H2: colisiones del barrio generadas desde el mapa"`.

---

### Task 5: Grafo de navegación

**Files:**
- Create: `src/world/city/nav.ts`
- Test: `tests/unit/city-nav.test.ts`

**Interfaces:**
- Consumes: tareas 1–2.
- Produces:
  - `interface NavNode { id: string; x: number; y: number; z: number }`
  - `interface NavEdge { from: string; to: string; crosswalk?: boolean }`
  - `interface NavGraph { lanes: { nodes: NavNode[]; edges: NavEdge[] /* dirigidas */ }; walkways: { nodes: NavNode[]; edges: NavEdge[] /* no dirigidas, una por par */ } }`
  - `buildNavGraph(grid: CityGrid): NavGraph`

Carriles: en cada celda `road`, por cada lado abierto, dos nodos en el borde de la celda: `in` (entra) y `out` (sale). Se ubican a ±1,1 m del eje, a la **derecha** del sentido de marcha: para una dirección `d = (dx, dz)`, derecha = `(-dz, dx)`. Aristas internas: `in(A) → out(B)` para todo lado abierto `B ≠ A`; en un `end`, `in(N) → out(N)` (vuelta en U). Aristas entre celdas: `out(celda, lado) → in(vecina, lado opuesto)`. Los ids son `lane:<col>,<row>:<side>:<in|out>`.

Senderos: un nodo en el centro de la vereda en cada esquina de cada celda `road` (offset ±(3 − 0,4)). Aristas: a lo largo de cada lado con vereda (sin vecina calle) entre sus dos esquinas. Entre celdas `road` vecinas, cada esquina con la esquina equivalente del otro lado de la frontera. En `tee` y `cross`, por cada lado abierto, un cruce peatonal (`crosswalk: true`) entre las dos esquinas de ese lado. Cada celda no-calle tiene un nodo en su centro (`y = 0,15`), unido a las dos esquinas del lado de cada vecina `road`. Las esquinas van a `y = 0,15`.

- [ ] **Step 1: Escribir los tests**
  - En BARRIO_1, el subgrafo de carriles es **fuertemente conexo** (BFS de ida y en el grafo invertido desde un nodo cualquiera).
  - El subgrafo de senderos es conexo y contiene un nodo por cada celda no-calle.
  - En una celda `straight` N–S, el carril que sale por N está en `x = centro + 1,1` (derecha de ir hacia −Z).
  - Ninguna arista de carril une dos nodos a más de 6 m.
  - Solo `tee` y `cross` tienen aristas `crosswalk`.
- [ ] **Step 2: Correr y ver que falla.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr y ver que pasa.**
- [ ] **Step 5: Commit** — `"H2: grafo de carriles y senderos"`.

---

### Task 6: Catálogo de piezas, greybox y biblioteca de modelos

**Files:**
- Modify: `src/data/city-pieces.ts` (agregar `model`, `castShadow`, `tintPalette`)
- Create: `src/render/city-greybox.ts`, `src/render/model-library.ts`
- Modify: `src/render/palette.ts` (colores de ciudad: asfalto, vereda, franjas, pasto, paredes, techos, tronco, follaje otoñal)
- Test: `tests/unit/model-library.test.ts`

**Interfaces:**
- Consumes: `PieceId` (tarea 3), `toonMaterial`, `toonGradient`.
- Produces:
  - `CITY_PIECES: Record<PieceId, { model: string /* 'models/city/<id>.glb' */; colliders: ...; castShadow: boolean; tintPalette?: readonly string[] }>`. `house_small.tintPalette` tiene `HOUSE_VARIANTS` colores pastel de pared.
  - `interface PiecePart { geometry: THREE.BufferGeometry; material: THREE.Material; tint: boolean }` — `tint` = la malla se llama `*_tint` en el glb, o en el greybox es la parte de paredes.
  - `greyboxParts(id: PieceId): PiecePart[]`, con geometrías en coordenadas locales de la pieza (base en y = 0; la calle con su vereda de 0,15 y franjas de cruce peatonal en tee/cross).
  - `class ModelLibrary { constructor(baseUrl: string); load(id: PieceId): Promise<PiecePart[]>; }`. Cachea por id. Si el GLB falla o no tiene mallas, devuelve `greyboxParts(id)` y hace `console.warn` (nunca `console.error`). `partsFromScene(scene: THREE.Object3D): PiecePart[]` hornea la matriz de mundo de cada malla en su geometría y convierte `MeshStandardMaterial` a `MeshToonMaterial` con el mismo `map` y `toonGradient()`.

- [ ] **Step 1: Escribir los tests** (Three.js corre en Node sin WebGL):
  - `partsFromScene` sobre un grupo con una malla desplazada +2 en X devuelve una geometría cuyo bounding box está desplazado +2 (transformación horneada).
  - Una malla llamada `walls_tint` sale con `tint: true` y otra sin sufijo, con `tint: false`.
  - `ModelLibrary.load` con un loader falso que rechaza devuelve partes greybox no vacías y llama a `console.warn` (espía), no a `console.error`.
  - `greyboxParts` existe y no está vacío para los 12 `PieceId`.
- [ ] **Step 2: Correr y ver que falla.**
- [ ] **Step 3: Implementar.** Inyectar el loader en `ModelLibrary` para poder testearlo (parámetro opcional del constructor).
- [ ] **Step 4: Correr y ver que pasa.**
- [ ] **Step 5: Commit** — `"H2: catálogo de piezas, greybox y carga de modelos"`.

---

### Task 7: Render instanciado e integración en el juego

**Files:**
- Create: `src/render/city-renderer.ts`, `src/render/nav-debug.ts`
- Modify: `src/render/stage.ts` (quitar `addGreybox`; base de pasto de 160 × 160 fuera del mapa), `src/main.ts`, `src/entities/player.ts` (spawn inyectado), `src/data/player.ts` (quitar `spawn` fijo), `tests/e2e/smoke.spec.ts`
- Delete: `src/world/greybox.ts`, `tests/unit/greybox.test.ts`

**Interfaces:**
- Consumes: todo lo anterior.
- Produces:
  - `class CityRenderer { static async build(layout: CityLayout, lib: ModelLibrary): Promise<CityRenderer>; readonly root: THREE.Group; readonly instanceCount: number; }`: una `InstancedMesh` por (pieza, parte), con `setColorAt` para las partes `tint` según `variant`, sombras según `castShadow` y `receiveShadow` siempre.
  - `new Player(rapier, world, spawn: Vec3)`. `respawn()` vuelve a ese spawn.
  - Ganchos nuevos en `window.__ccc`: `drawCalls(): number` (último cuadro), `cityStats(): { instances: number; meshes: number }`, `landmark(name: string): {x,y,z}`, `spawn(): {x,y,z}`.
  - Panel F3: filas `inst` y `meshes`. Tecla `N` con el panel visible: alterna el dibujo del grafo (carriles en un color con flechas, senderos en otro, cruces peatonales resaltados).

- [ ] **Step 1: Actualizar los e2e** en `tests/e2e/smoke.spec.ts`:
  - `teleport(0, 0, 2)` → `teleport(...spawn)` usando `__ccc.spawn()`; la altura del spawn es `≈ 0,15`.
  - "sube la escalera": teletransportar a `landmark('playground')` y esperar `maxY > 1.1`.
  - Nuevo: **cruce en diagonal** (Review Focus 1). Desde la vereda de un cruce, avanzar 2 s en diagonal (W+D) atravesando la calzada; la distancia recorrida es > 4 m y el estado nunca queda en `fall` más de 0,3 s.
  - Nuevo: **respawn** (Review Focus 5). `teleport(0, -20, 0)` → en ≤ 2 s la posición vuelve a `spawn()`.
  - Nuevo: `cityStats().instances > 64` y `drawCalls() < 100`.
- [ ] **Step 2: Correr** `npm run test:e2e` → los nuevos FALLAN.
- [ ] **Step 3: Implementar** `CityRenderer` y `nav-debug.ts`, y en `main.ts`: `parseMap(BARRIO_1)` → `layoutCity` → `buildCityColliders(slab + piece)` → `CityRenderer.build` → `Player` con `layout.spawn`. Borrar el greybox.
- [ ] **Step 4: Verificar en el navegador:** `preview_start {name: "dev"}`, `?debug`. Revisar que no haya errores de consola; que el panel muestre las draw calls (< 100) y las instancias; que con N se vean carriles por la derecha y cruces peatonales. Captura del barrio.
- [ ] **Step 5: Correr** `npm run typecheck && npm test && npm run test:e2e` → todo PASS.
- [ ] **Step 6: Commit** — `"H2: barrio instanciado en el juego"`.

---

### Task 8: Prueba de rendimiento simulada

**Files:**
- Create: `tests/e2e/perf.spec.ts`
- Modify: `package.json` (script `test:perf`), `playwright.config.ts` (el proyecto `perf` solo corre con `PERF=1`; CI no lo corre), `src/main.ts` (gancho `__ccc.cityDrawCalls()`: llamadas de la pasada principal que corresponden a la ciudad, contadas como el número de `InstancedMesh` visibles)

**Interfaces:**
- Consumes: ganchos de la tarea 7.

Decisión: se lanza Chromium con GPU (`--enable-gpu`, `--use-angle=default`, `headless: false` o `--headless=new`). En CI sin GPU el renderizado por software haría el test inútil, así que queda **opt-in** (`npm run test:perf`) y se corre localmente.

- [ ] **Step 1: Escribir el test**: viewport `Pixel 7 landscape`, `cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })`, esperar `data-ready`. Calentar 2 s. Medir 6 s de `requestAnimationFrame` mientras el joystick recorre el barrio. Assertions: media ≤ 16,7 ms, p95 ≤ 25 ms, `drawCalls() < 100`, `cityDrawCalls() < 40`. Imprimir los números medidos.
- [ ] **Step 2: Correr** `npm run test:perf`. Si falla por rendimiento, perfilar (sombras de props, tamaño del shadow map, cantidad de partes por pieza) antes de tocar los umbrales, que vienen del spec y no se cambian.
- [ ] **Step 3: Commit** — `"H2: prueba de rendimiento simulada (opt-in)"`.

---

### Task 9: Referencias en la web de Gemini

**Files:**
- Create: `art/references/city/{road_kit,house_small,tree_autumn,street_lamp}.png`, `art/references/city/PROMPTS.md`

Esta tarea no tiene código. La hace el agente con el navegador integrado (`mcp__Claude_Browser__*`) en `https://gemini.google.com/`. Si la página pide iniciar sesión, se detiene y se le pide al equipo que inicie sesión en el panel; nunca se escriben credenciales.

- [ ] **Step 1:** Abrir Gemini y, para cada pieza, pedir una **model sheet ortográfica** (frente, lado, arriba e isométrica) sobre fondo liso. Base común del prompt (en inglés para mejores resultados):
  > "Original game asset concept, cozy low-poly 3D style with rounded soft shapes, flat pastel colors (mint green, terracotta pink, cream, sky blue, autumn yellow), no outlines, no texture noise, orthographic model sheet with front, side, top and isometric views, plain light background, consistent scale grid."
  - `road_kit`: tramos de 6 × 6 m vistos desde arriba: recta, esquina, T, cruce y final de calle. Dos carriles, veredas crema a cada lado, cruces peatonales en T y cruce.
  - `house_small`: casita de una planta y media, huella de 4 × 4 m, techo terracota, puerta y ventanas al frente, macetas.
  - `tree_autumn`: árbol redondeado de copa en bolas, follaje amarillo-naranja, unos 3 m.
  - `street_lamp`: farol cozy de unos 3 m, poste verde menta y farolito cálido.
- [ ] **Step 2:** Descargar cada imagen elegida a `art/references/city/` (pedir permiso al usuario antes de cada descarga, indicando el archivo). Anotar en `PROMPTS.md` el prompt exacto y la fecha.
- [ ] **Step 3:** Verificar que las imágenes son originales (sin logos ni personajes reconocibles) y coherentes con la paleta.
- [ ] **Step 4: Commit** — `"H2: referencias de piezas de ciudad (Gemini)"`.

---

### Task 10: Piezas en Blender y exportación

**Files:**
- Create: `art/blender/city/make_palette.py` (Python del sistema con Pillow: atlas 16×16 celdas de 4 px de los colores de `palette.ts` → `public/textures/palette.png` y `art/blender/city/palette.json` con la UV de cada color), `art/blender/city/build_pieces.py` (Blender: construye las 8 piezas, UVs en el centro de la celda del color, malla de paredes llamada `walls_tint` en un color claro), `art/blender/city/export_glb.py`, `art/blender/city/validate_glb.py` (sistema), `art/blender/city/city.blend`, `public/models/city/{road_straight,road_corner,road_tee,road_cross,road_end,house_small,tree_autumn,street_lamp}.glb`

Los scripts de Blender se corren por MCP con `exec(open(ruta).read(), ns)`, como en el pipeline del gato.

- [ ] **Step 1: Escribir `validate_glb.py`**. Por cada glb: tris dentro del presupuesto (calle, árbol y farol ≤ 500; casa ≤ 5000); `min Y ≈ 0` (±0,01); centrado en X/Z (±0,05); un solo material con la textura de paleta; las calles miden 6,00 × 6,00 m (±0,01) y la vereda tiene 0,15 m; existe la malla `walls_tint` en la casa; la orientación base de las calles es la de la tarea 2.
- [ ] **Step 2: Correr** `python3 art/blender/city/validate_glb.py` → FALLA (no hay glb).
- [ ] **Step 3:** `make_palette.py`, después `build_pieces.py` (modelado guiado por las referencias de la tarea 9: formas redondeadas, biseles suaves) y `export_glb.py`. Renderizar una vista isométrica de cada pieza para compararla con su referencia y ajustar la silueta hasta que se parezca.
- [ ] **Step 4: Correr** `validate_glb.py` → PASS.
- [ ] **Step 5: Verificar en el juego** (`preview_start dev`, `?debug`): las piezas reemplazan al greybox, las calles calzan sin rendijas, las colisiones coinciden con lo que se ve (pasear por cordones, la casa y los faroles), y las draw calls y la prueba de rendimiento (`npm run test:perf`) siguen dentro del límite. Captura.
- [ ] **Step 6: Commit** — `"H2: piezas de ciudad modeladas en Blender"`.

---

### Task 11: Cierre del hito

**Files:**
- Modify: `CLAUDE.md` (§2 tamaño de celda 6 m y pipeline de piezas de ciudad; §6 decisiones cerradas), `ROADMAP.md` (casillas de H2; tablero de decisiones; corregir la mención a Blockbench en la Pista Arte de H1)

- [ ] **Step 1:** Actualizar los docs.
- [ ] **Step 2:** `npm run build && npm test && npm run test:e2e` → PASS.
- [ ] **Step 3:** Commit `"H2: cerrar hito en docs"` y **revisión final con el equipo**: capturas del barrio, números de rendimiento y lista de lo que quedó fuera.

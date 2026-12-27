# CozyCrimeCity — CLAUDE.md

> Documento vivo. Define la visión, el alcance y las reglas de trabajo del proyecto.
> Todo lo marcado como **[PENDIENTE]** está por decidir con el equipo.

---

## 1. Visión

**CozyCrimeCity** es un juego de **mundo abierto urbano de acción y crimen** con **estética cozy**,
en **3D** y jugable **100 % en el navegador** (escritorio y móvil).
La mecánica es la de un sandbox criminal clásico (robar autos, pelear, disparar, atropellar,
escapar de la policía), presentada en un mundo **tierno, colorido y tipo maqueta** (colores pastel,
animalitos adorables), pero **en contraste directo con armas de fuego reales y daño explícito**
(sangre y NPCs heridos al recibir disparos).

El contraste es el corazón del juego: **estética cozy frente a violencia real**. La ciudad y los
animalitos se ven como un diorama encantador, mientras el jugador empuña armas reales que disparan
balas, hacen sangrar y dejan heridos a los habitantes.

### Pilares
1. **Libertad urbana** — la ciudad es un patio de juegos; el jugador decide qué hacer.
2. **Estética cozy del mundo** — ciudad tipo maqueta, paleta pastel y personajes animalitos tiernos.
3. **Armas reales y daño visible** — nada de pistolas de juguete ni burbujas; armas de fuego reales que disparan balas, producen sangre y dejan a los NPCs dañados y heridos.
4. **Ciudad viva** — peatones, tráfico, tiendas y rutinas que reaccionan al jugador.

---

## 2. Dirección de arte

Referencias de inspiración (imágenes compartidas al iniciar el proyecto):
- Ciudad isométrica en pixel art con calles, cruces peatonales, buses, scooters, cafés con terraza.
- Pueblo isométrico pastel con casas de techo rojizo, árboles otoñales, agua, muelles y tranvía.
- Barrio ilustrado con calles amplias, casitas y habitantes con forma de animalitos.

Son **solo inspiración de estilo**: todo el arte, personajes y ciudad deben ser **originales**.

### Reglas visuales
- **Cámara:** 3D ortográfica con ángulo isométrico, siguiendo al jugador. Efecto "maqueta/diorama".
  **[PENDIENTE: cámara fija o rotable en pasos de 90°]**
- **Estilo:** 3D **low-poly estilizado**, formas redondeadas, sombreado toon / colores planos, contornos suaves.
  **[PENDIENTE: evaluar post-proceso "pixel art 3D" (render a baja resolución escalado)]**
- **Paleta:** pastel cálida — verdes menta, rosados/terracota, celestes de agua, cremas, amarillos otoñales.
- **Personajes:** **animalitos** muy tiernos, pequeños, redondeados y expresivos ("chibi"). Jugador, peatones y policía son animalitos.
  Protagonista: **gato atigrado naranja** (referencia: `art/references/characters/cat_sheet.webp`).
  Postura: **bípedo** (de pie en dos patas, para caminar, disparar y manejar), con la cara, colores y
  patrón de la hoja de referencia (decisión 15 dic 2026; reemplaza la postura cuadrúpeda).
- **Combate, armas reales y daño visual (actualizado 21 dic 2026):**
  - **Armas de fuego reales:** se descartan las armas de juguete anteriores (lanzaburbujas y cañón de confeti).
    El jugador usa armas reales modeladas en 3D con estilo low-poly que encaja con el mundo del juego.
    **Arma básica de todos** (gatito, policía y civiles armados; 23 dic 2026): **pistola 9 mm**. Además: AK-47 y bazuca
    (se recogen), **bombas molotov** (fuego y quemaduras) y **katana** (especial y rara, corta partes del cuerpo).
    Primera arma modelada: **rifle de asalto AK-47** (diseño base entregado en `art/references/weapons/ak47_ref.jpg`:
    culata, empuñadura y guardamanos en tonos madera cálida; cajón de mecanismos, cañón, mira frontal y cargador
    curvo en gris metálico).
  - **Disparos, sangre y heridas:** los disparos lanzan balas reales con fogonazo y traza. Al impactar en un NPC,
    **le sale sangre** (partículas, salpicaduras y manchas visibles) y el personaje queda **dañado y herido**
    (salud/daño por impacto, señales visuales de herida y estado incapacitado/caído al agotarse su vida).
  - **Golpes y atropellos:** golpes cuerpo a cuerpo y atropellos mantienen retroceso/vuelo y aplican daño/heridas
    al NPC.
- **UI:** redondeada, tipografía amigable, iconos tipo pegatina (con ícono y munición del arma real).

### Pipeline de arte
1. **Referencias 2D (Gemini):** el equipo entrega o genera diseños base y referencias/hojas ortográficas
   (vistas de personajes, armas, vehículos, edificios, props) y las deja en `art/references/<categoría>/`.
2. **Modelado en Blender:** se modela en Blender (scripts headless o MCP) usando esas imágenes como guía.
   Archivos fuente `.blend` en `art/blender/<categoría>/`.
3. **Exportación:** a **glTF binario (`.glb`)** en `public/models/<categoría>/`.
4. **Carga en el juego:** Three.js (`GLTFLoader`) desde `public/models/`.

**Armas en Blender (decisión 21 dic 2026):**
- Flujo: diseño base entregado (`art/references/weapons/<arma>_ref.jpg`) → hoja de modelado ortográfica limpia
  generada en **Gemini** (`art/references/weapons/<arma>/model_sheet.jpg`, perfil, frente, arriba y 3/4, colores
  planos sin fondo) → modelado 3D en **Blender** (`art/blender/weapons/<arma>/`) → exportación `.glb` en
  `public/models/weapons/<arma>.glb`.
- **Estilo:** silueta reconocible de arma real adaptada al low-poly del juego (≤ 1.5k triángulos), colores planos
  (madera cálida, metales gris oscuro/claro), sombreado toon del juego y contorno oscuro opcional.
- **Orientación y pivot:** origen en la empuñadura (punto de agarre en la mano del gato bípedo), cañón apuntando a `+Z`
  y eje superior en `+Y`, escalado a las proporciones del personaje (~1 m de alto).
- Primera arma: **AK-47** (`art/references/weapons/ak47_ref.jpg` → `public/models/weapons/ak47.glb`).
- Pistola, molotov y katana (23 dic 2026): `art/blender/weapons/handheld/build_handheld.py` genera los tres `.glb`
  (432 / 388 / 648 tris; headless, con **ruta absoluta** en `--python`). Diseño propio hecho directo en Blender, **sin** hoja de Gemini.

**Personajes en Blender** (decisión 14 dic 2026; reemplaza el intento en Blockbench, que se descartó).
Proceso completo, inputs requeridos y checkpoints: [art/GUIA_PERSONAJE_BLENDER.md](art/GUIA_PERSONAJE_BLENDER.md).
- **Nunca proyectar ni calcar las hojas de sprites** (`*_sheet.webp`): son pixel art de baja resolución con
  vistas en poses distintas. Sirven para el diseño; para modelar se usan *model sheets* ortográficas en
  `art/references/characters/<especie>/`.
- **Estilo (decidido):** formas redondeadas low-poly (≤ 3k tris), textura pequeña pintada a mano con
  **colores planos** de la paleta (sin contorno, sombras ni píxeles dibujados), sombreado **toon** del juego y
  **contorno marrón** con *inverted hull*. Cara en zona de UV aparte para intercambiar expresiones.
  El look pixelado, si se adopta, viene del post-proceso y no de la textura.
- Revisión con el equipo en cada checkpoint: silueta → color → animación.
- El `.glb` va a `public/models/characters/<especie>.glb`; el juego lo normaliza al alto de `src/data/player.ts`.
- Lo de Blockbench (`art/blockbench/`) queda solo como histórico.
- **Gato bípedo (15 dic 2026, el actual):** `art/blender/characters/cat_biped/`, desde
  `art/references/characters/cat/model_sheet_biped.jpg`; mismos scripts y orden que abajo, con esqueleto bípedo
  (brazos y manos para sostener objetos). `cat_hq/` (cuadrúpedo) queda como histórico.
- **Gato cuadrúpedo (dic 2026, histórico):** pipeline reproducible en `art/blender/characters/cat_hq/`, en este orden:
  `make_refs.py` (recorta vistas, sistema) → `build_blockout.py` (malla, Blender) → `uv_dump.py` (Blender) →
  `paint_texture.py` (textura de paleta proyectando las vistas, sistema) → `apply_texture.py` (Blender) →
  `rig_anim.py` (esqueleto + clips, Blender) → `export_glb.py` (Blender) → `validate_glb.py` (sistema).
  `render_views.py` + `compare.py` miden la silueta contra la referencia (IoU) y `anim_preview.py` renderiza clips.
  Los de Blender se corren por MCP con `exec(open(ruta).read(), ns)`. El contorno es un casco invertido en
  `src/render/cat-model.ts`.

Reglas para los modelos:
- **Escala:** 1 unidad de Blender = 1 metro; eje "arriba" correcto al exportar (+Y en glTF).
- **Origen (pivot):** en la base del objeto, centrado (los personajes, entre los pies).
- **Low-poly y presupuesto** (orientativo): personaje ≤ 3k triángulos, vehículo ≤ 5k, edificio ≤ 5k, arma ≤ 1.5k, prop ≤ 500.
- **Materiales:** pocos y simples; preferir color por vértice o una **textura de paleta compartida**
  (atlas de colores) para que muchos objetos usen el mismo material.
- **Ciudad modular** (H2): celda de **6 m**; piezas en grilla para armar barrios con instancing.
  - Perfil de calle: vereda 0,8 | carril 2,2 | carril 2,2 | vereda 0,8 (suman 6 m). Vereda y lotes a **0,15 m** sobre la calzada (0).
  - Orientación base de las piezas de calle: recta N–S, esquina N+E, T N+E+S, fin de calle N (N = −Z, E = +X).
    La casa tiene la puerta hacia +Z.
  - Formato del mapa: grilla de caracteres en `src/data/maps/` (`# H P T J .` = calle, casa, plaza, parque, juegos, baldío);
    fila 0 = norte, columna 0 = oeste. Un mapa mal escrito falla con fila/columna.
  - Pipeline de piezas de ciudad: referencias generadas en la **web de Gemini** en `art/references/city/` (prompts en `PROMPTS.md`) →
    scripts en `art/blender/city/` corridos **headless** con `flatpak run org.blender.Blender -b --factory-startup --python <script>`
    mediante `run_pipeline.sh` (no toca la sesión interactiva del MCP) → `.glb` en `public/models/city/`, validados por `validate_glb.py`.
  - Paleta compartida: atlas `public/textures/palette.png`, generado desde `src/render/palette.ts`. Las mallas `walls_tint`
    (paredes de la casa) se tiñen por instancia. Si falta un `.glb`, el juego usa el greybox de la pieza y solo avisa con `console.warn`.
- **Animaciones:** esqueleto compartido entre personajes humanoides; clips con nombres
  consistentes (`idle`, `walk`, `run`, `jump`, `fall`, `punch`, `shoot`, `knocked`, `getup`, `drive`).
- **Nombres:** `snake_case`, en inglés (`car_compact.glb`, `tree_autumn_01.glb`).

---

## 3. Alcance de gameplay (MVP)

### 3.1 Jugador
- Movimiento a pie analógico (teclado/joystick virtual) sobre la ciudad 3D.
- Caminar, correr, **saltar**, interactuar, entrar/salir de vehículos.
- Barra de vida (corazones). Al "caer" reaparece en un punto seguro (ej. clínica del barrio).

### 3.2 Acciones de crimen (núcleo)
| Acción | Descripción | Presentación y efecto |
|---|---|---|
| **Robar autos** | Acercarse a un vehículo y tomarlo; el conductor (un NPC de los de la calle) cae y quiere recuperarlo. | Le salen nubecitas de enojo, persigue el auto, baja al gatito y le pelea. |
| **Golpear peatones** | Ataque cuerpo a cuerpo básico. | Impacto físico, retroceso, daño y mareo/caída. |
| **Disparar armas** | Armas de fuego reales a distancia con munición y recarga (pistola 9 mm, AK-47, bazuca). | Balas reales, fogonazo, **sangre** al impactar y NPCs **dañados y heridos**. |
| **Lanzar molotov** | Botella en arco que deja un charco de fuego. | Los NPC huyen **en llamas con los brazos en alto** y quedan con quemaduras. |
| **Cortar con katana** | Tajo cuerpo a cuerpo; arma única y escondida. | Cada corte arranca una parte del cuerpo. |
| **Atropellar peatones** | Colisión vehículo ↔ peatón. | Vuelo en arco + rebote + daño y estado herido/caído. |

### 3.3 Vehículos
- Tipos iniciales: auto compacto, scooter, bus/tranvía. **[PENDIENTE: lista final]**
- De la base militar (27 dic 2026): tanque con cañón, quad, moto militar y avioneta de 2 plazas (el segundo asiento va vacío).
- Física arcade (aceleración, frenado, derrape leve, choques con rebote suave; las motos casi no saltan) sobre el controlador de vehículos de Rapier.

### 3.4 Sistema de "búsqueda" (wanted)
- Nivel de búsqueda de 1 a 5 (iconos tiernos, ej. donitas o estrellitas).
- Sube con delitos, baja al esconderse o tras un tiempo sin ser visto.
- La policía es cozy pero persistente: **pingüinos policía armados con pistola 9 mm** a pie y en patrulla que disparan
  al ver a un criminal y también atrapan de cerca. Atrapado → comisaría y multa suave (actualizado: pingüinos policía armados).

### 3.5 Ciudad y NPCs
- Mapa único pequeño pero denso (unos pocos barrios).
- Peatones con rutinas simples (caminar, sentarse en bancas, comprar).
- Tráfico básico que respeta calles y cruces.
- NPCs reaccionan al crimen: huyen, se esconden, llaman a la policía.

### 3.6 Fuera del MVP (por ahora)
- Misiones con historia, personalización de personaje,
  economía/propiedades, ciclo día/noche y clima. Se evaluarán después.

---

## 4. Stack técnico

**Plataforma: 100 % web.** El juego es un sitio web que corre en navegadores de escritorio y móvil.
No hay builds nativos ni instaladores (como mucho, PWA "Agregar a pantalla de inicio").

### Stack (confirmado)
| Capa | Elección | Notas |
|---|---|---|
| Lenguaje | **TypeScript** (strict) | |
| Render 3D | **Three.js** | WebGL2; cámara ortográfica isométrica. |
| Física | **Rapier** (`@dimforge/rapier3d-compat`, WASM) | Colisiones, raycasts y controlador de vehículos. |
| Build / dev server | **Vite** | Hot reload; build estático. |
| Modelos | **Blender** (vía MCP) → **glTF/GLB** | Ver "Pipeline de arte". Compresión Draco/Meshopt para producción. |
| Controles móviles | Joystick virtual + botones en pantalla (HTML/CSS sobre el canvas) | |
| PWA | **vite-plugin-pwa** | Pantalla completa, ícono de inicio, caché de assets. |
| Tests | **Vitest** (lógica) + **Playwright** (smoke test en navegador, viewport móvil) | |
| Servidor multijugador | **Rust** (`server/`: tokio + tokio-tungstenite) | Un solo servidor; WebSocket con JSON. |
| Hosting | Estático (GitHub Pages / Cloudflare Pages / Netlify) | |

### Decisiones técnicas clave
- **Simulación separada del render:** la lógica (estado de jugador, NPCs, búsqueda, armas) no depende
  de Three.js; se puede testear con Vitest sin navegador. Física a paso fijo (ej. 60 Hz) con
  interpolación en el render.
- **Rendimiento móvil es requisito:** objetivo 60 FPS en un teléfono de gama media.
  - `InstancedMesh` para piezas repetidas (árboles, faroles, bancas, tramos de calle).
  - Iluminación simple (1 luz direccional + ambiente/hemisférica); sombras solo cerca de la cámara o falsas (blob shadows).
  - Limitar `devicePixelRatio` (ej. ≤ 1.5) y, si se adopta, render a baja resolución para el estilo pixelado.
  - Pools de objetos (peatones, proyectiles, efectos) y desactivar NPCs/física fuera de cámara.
- **Responsive:** horizontal en móvil (pedir rotar si está en vertical) y escritorio.
- **Datos en archivos** (JSON/TS): vehículos, armas, NPCs y niveles de búsqueda se definen como datos, no en código.

### Estructura de carpetas (propuesta)
```
art/
  references/      # imágenes de Gemini (concept/referencias)
  blender/         # archivos .blend fuente
public/
  models/          # .glb exportados
  textures/        # paleta/atlas
src/
  core/            # loop, tiempo, input, eventos
  world/           # ciudad, carga de piezas, tráfico
  entities/        # jugador, peatones, vehículos, policía
  systems/         # combate, armas, búsqueda, IA
  render/          # escena, cámara, materiales, efectos
  ui/              # HUD y controles táctiles
  data/            # definiciones de vehículos, armas, NPCs
tests/
```

### Comandos
| Comando | Qué hace |
|---|---|
| `pnpm install` | Instala dependencias (Node ≥ 22, pnpm 12). |
| `pnpm run dev` | Servidor de desarrollo con hot reload en `http://localhost:5173` (también accesible desde el teléfono en la red local). |
| `pnpm run typecheck` | Verifica tipos con `tsc`. |
| `pnpm test` | Tests de lógica con Vitest (`tests/unit/`). |
| `pnpm run test:e2e` | Smoke tests con Playwright en escritorio y móvil horizontal (`tests/e2e/`; la primera vez: `pnpm exec playwright install chromium`). |
| `pnpm run test:perf` | Prueba de rendimiento simulada (opt-in; necesita GPU real, CPU 4× más lenta; no corre en CI). |
| `pnpm run server` | Servidor del multijugador en `ws://localhost:8787` (`CCC_ADDR` cambia dirección y puerto). |
| `pnpm run server:data` | Regenera `server/world.json` tras cambiar mapa, armas, autos o reglas en `src/data`. |
| `pnpm run test:server` | Tests del servidor (`cargo test`). |
| `pnpm run build` | Typecheck + build estático en `dist/`. |
| `pnpm run preview` | Sirve el build de `dist/`. |

CI (`.github/workflows/ci.yml`): en cada push y PR corre tipos, Vitest, build y Playwright; en `main` publica `dist/` en GitHub Pages.

### Versiones (H0, dic 2026)
TypeScript 7.0 · Three.js 0.187 · Rapier (`rapier3d-compat`) 0.21 · Vite 8.4 · Vitest 5.1 · Playwright 1.66.

### Convenciones técnicas
- Ejes del mundo: +Y arriba, suelo en el plano XZ, 1 unidad = 1 metro.
- Cámara isométrica: yaw 45°, pitch ≈ 35,26° (`src/core/iso.ts`); el input de pantalla se convierte a dirección en el suelo con `screenToGround`.
- Simulación a 60 Hz fijos (`FixedStepper`); el render interpola con `alpha`.
- El input se lee como **acciones** (`move`, `run`, `jump`, `interact`, `attack`), nunca teclas sueltas.
- `window.__ccc` expone ganchos de depuración que usan los tests de Playwright.
- Lógica de la ciudad en `src/world/city/` (mapa → auto-tiling → instancias → colisiones → grafo): pura, sin `three`; solo `physics.ts` toca Rapier.
- Grafo de navegación: carriles por la derecha, senderos de peatones; cruces peatonales solo en T y cruces.
  Con el panel F3 visible, la tecla **N** muestra el grafo.
- Ganchos `window.__ccc` de H2: `drawCalls`, `cityDrawCalls`, `cityStats`, `landmark`, `spawn`.
- Ganchos `window.__ccc` de H3: `driving`, `vehicles` (con `driver`: id del NPC al volante), `cameraViewHeight`.
- Vehículos (H3): datos en `src/data/vehicles.ts` (`compact`, `scooter`), lógica pura de conducción y robo en `src/systems/driving.ts`, física con `DynamicRayCastVehicleController` en `src/entities/vehicle.ts`. Controles: `E`/`F` subir/bajar, `W`/`S` acelerar/frenar/reversa, `A`/`D` girar, `Espacio` freno de mano (derrape leve); en táctil aparecen botones `Acelerar`, `Frenar` y `Bajar`.
- Conductores (23 dic 2026): son peatones normales (`CityLife.driverOf`), sentados con la misma pose que el gatito
  (`applyDrivingPose` en `src/render/cat-model.ts`); con techo cerrado no se dibujan. Al robarles el auto pasan a la calle
  (`PedestrianSystem.eject`) con `stolenCar`: lo persiguen, bajan al gatito si va a menos de `OWNER.grabSpeed`, le pelean y,
  si queda libre, se suben y vuelven al tráfico. Datos en `OWNER` (`src/data/combat.ts`). Incidentes: `owner_angry`,
  `player_pulled_out`. `pedestrians()` incluye `stolenCar`.
- Ciudad viva (H4): datos en `src/data/npcs.ts` (especies, personalidades `shy`/`brave`/`gossip`, población y
  parámetros del tráfico). Lógica pura: carriles en `src/world/city/lanes.ts` (maniobras por celda con Bézier),
  senderos en `src/world/city/walk.ts`, tráfico en `src/systems/traffic.ts` (reserva de cruces, distancia de
  seguimiento, adelantamiento de vehículos quietos, evita calles tapadas), peatones en `src/systems/pedestrians.ts`
  y bus de incidentes en `src/systems/incidents.ts` (`vehicle_stolen`, `near_miss`, `npc_scared`).
  `src/world/city-life.ts` los une con Rapier: el tráfico usa los mismos `Vehicle` en modo **cinemático** (al robarlo
  vuelve a la física normal) y el spawner mantiene la población en un anillo alrededor del jugador con pools.
  Los peatones se dibujan con instancing (`src/render/pedestrian-renderer.ts`, ~10 draw calls para todos).
  Los vehículos estacionados de un mapa van a mitad de cuadra (lugar para un auto entero a la salida de cada cruce).
- Ganchos `window.__ccc` de H4: `pedestrians`, `traffic`, `incidents`.
- Travesuras (H5): datos en `src/data/combat.ts` (combo, K.O., atropello, empujón, testigos); combo y mareo del gatito
  en `src/systems/combat.ts`; estados `dizzy` → `knocked` → `getup` / `poof`, vuelo parabólico y reacciones en
  `src/systems/pedestrians.ts` (esquivar según `dodgeChance` de la personalidad; el tráfico IA no atropella).
  Incidentes nuevos: `npc_hit` (`detail` `poc`/`bonk`), `npc_knocked`, `npc_run_over`, `npc_poofed`, `police_called`, `player_hit`.
  Efectos en `src/render/effects.ts` (escuchan el bus). Control: `J` (en táctil no hay golpe).
- Ganchos `window.__ccc` de H5: `face`, `playerStunned`, `punches`, `placePedestrian`; `pedestrians()` incluye `y` y `reaction`.
- Armas reales (H6 — **implementado 21 dic 2026**): reemplaza las armas de juguete anteriores (`bubble`/`confetti`)
  por el **rifle de asalto AK-47** (`src/data/weapons.ts`, `src/systems/weapons.ts`, `src/systems/projectiles.ts`,
  `src/systems/pickups.ts`). Modelo 3D low-poly modelado en Blender (`art/blender/weapons/ak47/` →
  `public/models/weapons/ak47.glb`, 1 196 tris) cargado por `src/render/weapon-models.ts` con sombreado toon y contorno.
  Balas trazadoras en `src/render/projectile-renderer.ts`, fogonazo/chispas/salpicaduras y charcos de **sangre** en
  `src/render/effects.ts`, salud/daño/heridas/derribo (`hp`, `wounded`, `wounded_hit`, `downed`) en
  `src/systems/pedestrians.ts` y `src/render/pedestrian-renderer.ts`, y HUD con silueta del AK-47 en `src/ui/weapon-hud.ts`.
  Controles: `K` o clic izquierdo dispara (en PC se apunta al mouse si se movió hace ≤ 2 s; si no, auto-apuntado en un
  cono de 40°), `R` recarga, `Q` cambia de arma; mando: RT dispara (correr queda en RB), cruceta izq./der. cambia,
  abajo recarga; táctil (27 dic 2026): la mitad derecha es un stick de apuntar (arrastrar y mantener dispara en esa dirección; un toque corto, hacia el punto),
  el stick a fondo corre y solo quedan los botones `Acción` y `Saltar`. Al agotar un arma se pasa sola a otra con munición. No se dispara manejando.
  Incidentes: `shot_fired`, `npc_shot` (`detail`: `ak47`), `npc_wounded`, `npc_downed`, `npc_bleed`, `vehicle_shot`, `pickup_taken`.
- Sangre y desmembramiento (23 dic 2026): datos en `DISMEMBER` (`src/data/combat.ts`). El primer balazo deja **marca**;
  desde el segundo, la extremidad alcanzada **se arranca** (`Pedestrian.lost`, `bulletMarks`; en vida pierde a lo más una
  pierna y huye saltando en la otra; el cráneo solo en el tiro mortal o después; sin un brazo suelta el arma). La bazuca arranca 3 partes.
  Atropello a ≥ `RUN_OVER.shatterSpeed` **desmiembra** (también a cuerpos tirados y al ganado); ya no hay pedacitos de partículas.
  `src/render/body-parts.ts` corta el `.glb` según los pesos del esqueleto (nombres de huesos comunes a todas las especies) y
  simula los pedazos; `src/render/blood.ts` dibuja chorros, salpicaduras direccionales y charcos que se expanden (2 `InstancedMesh`; ~2 min).
  Incidente `npc_dismembered` (`detail`: `BodyZone`); `pedestrians()` incluye `bulletMarks` y `lost`.
- Más armas (23 dic 2026): `WeaponId` = `pistol`, `ak47`, `bazooka`, `molotov`, `katana`, con `kind` `gun`/`thrown`/`melee`;
  `BASIC_WEAPON` (pistola) es la inicial del gatito, la de la policía y la de los civiles armados. Todas se usan con `K`/clic y se cambian con `Q`.
  - **Molotov:** fuego en `src/systems/fire.ts` (datos en `FIRE`, `src/data/combat.ts`) y `src/render/fire-renderer.ts`. Quema a peatones,
    policía, ganado, autos y también al gatito. `Pedestrian.burning` (segundos en llamas) y `burns` (0–1, pelaje chamuscado permanente);
    brazos en alto con `raiseArms` (`src/render/cat-model.ts`). En llamas nadie dispara ni atrapa.
  - **Katana:** `CityLife.slash`, sin munición; cada tajo arranca una parte. Hay **una por partida**, en un escondite al azar de `KATANA_SPOTS`
    (`src/data/maps/cozy-world.ts`), y reaparece a los 300 s.
  - Incidentes: `fire_started`, `npc_ignited`, `katana_slash`. Ganchos: `fires()`; `pedestrians()` incluye `burning` y `burns`.
- Ganchos `window.__ccc` de H6: `weapons`, `projectiles`, `pickups`, `aimAt(x, z)` / `aimAt(null)`, `giveWeapon`.
- Búsqueda y policía (H7): datos en `src/data/wanted.ts` (puntos por delito, umbrales, bajada, escondite, dotación y
  velocidades por nivel, atrapar, comisaría). Nivel, testigos y bajada en `src/systems/wanted.ts`; dotación, objetivos y
  atrapar en `src/systems/police.ts`. Los perritos policía son peatones con `role: 'police'` (`PedestrianSystem.setChase`)
  y las patrullas, autos del tráfico con `TrafficSystem.setChase` (en cada cruce eligen la salida hacia el objetivo, no
  esquivan calles tapadas y se quedan quietas a ≤ `TRAFFIC.chaseHold` del objetivo). La comisaría es la celda `station`
  del mapa (`layout.station`: vereda frente a la puerta). Escondite: quieto en una celda de parque (`T`). Multa en
  `fineArsenal` (`src/systems/weapons.ts`). HUD de donitas en `src/ui/wanted-hud.ts`; letrero en `src/render/station-sign.ts`.
  Incidentes nuevos: `wanted_changed` (`detail`: nivel), `player_caught`, `police_deployed`.
- Ganchos `window.__ccc` de H7: `wanted()`, `police()`, `setWanted(level)`, `caught()`, `station()`.
- Multijugador (hito 1, 27 dic 2026): la pantalla de inicio ofrece «Un jugador» (igual que siempre) y «Multijugador» (nombre + personaje;
  `CHARACTERS` en `src/data/online.ts`, gato, jirafa, capibara y patito; solo cambia el aspecto). En línea no hay policía, tráfico, ganado, máscaras, modo letal ni lanzar armas.
  - **Servidor** (`server/src/`): `game.rs` (reglas, sin red, con tests), `world.rs` (datos y rayos), `main.rs` (conexiones). Decide cajitas, munición,
    balas, fuego, vida (100), muertes, quién maneja y explosiones; el cliente mueve a su gato y el servidor rechaza saltos imposibles.
  - **Heridas de los jugadores:** como las de los NPC (`DISMEMBER`), pero las decide el servidor (`Player::tear`) y viajan como bits en el orden de `ZONES`
    (`protocol.ts`). Vivo, un jugador nunca pierde el brazo derecho (el del arma), el cráneo ni la segunda pierna; perder partes no lo frena ni lo desarma.
    Dibuja `PedestrianRenderer.drawPlayers` (misma barra de vida, marcas y muñones); al reaparecer vuelve entero.
  - **Autos:** cada uno lo simula **un solo cliente** (`sim`); en los demás es cinemático (`Vehicle.driveRemote`). Subir y bajar ocurre cuando el servidor lo confirma.
  - **Pasajeros:** con conductor adentro, un toque de `E`/`F` sube de pasajero y dos seguidos (`ONLINE.doubleTap`, 0,4 s) roban el auto; vacío, sube al instante.
    Hasta `seats` por vehículo (motos, quad y tanque: 2). El pasajero no maneja ni dispara, y si roban el auto sigue adentro. Lo decide `enter` en `game.rs` (`steal`).
  - **Peatones** (27 dic 2026): 16 en todo el mapa (`ONLINE.npcs` en `src/data/online.ts`; tras cambiarlo, `pnpm run server:data`). Los mueve el servidor
    (`step_npcs`) por los senderos exportados en `world.json`; son un `Player` con `npc`, así que comparten vida, balas, fuego, atropello y reaparición.
    No ocupan cupo, no toman cajitas ni simulan autos: para contar solo personas se usa `humans()`. Huyen de disparos, heridos, fuego y explosiones.
  - **Cliente** (`src/net/`): `protocol.ts` (mismos mensajes que `game.rs`: cambiar ambos a la vez), `connection.ts`, `interp.ts`, `online.ts` (sesión);
    `src/render/avatar.ts` y `src/ui/online-hud.ts`. Con `CityLife.remoteTargets` ≠ `null` los impactos no se resuelven en el navegador.
  - Datos: `server/world.json` se genera desde `src/data`; un test de Vitest falla si quedó viejo.
  - Para publicarlo: compilar el sitio con `VITE_SERVER_URL=wss://…` y poner el servidor detrás de un proxy con TLS (una página https no puede usar `ws://`).
  - Carga simulada: `cargo run --release --example load -- 32 15` en `server/` (32 jugadores y 16 peatones: 4 % de un núcleo, 9 MB, 65 KB/s por jugador).
  - Gancho `window.__ccc.online()`. `E2E_PORT` cambia el puerto de Playwright si otra carpeta usa el 4173.
- Base militar (27 dic 2026): el mapa creció 60 m al este (30×16 celdas). Celdas `A` losa, `E` entrada, `U` hangar (2×2; la letra va en la
  esquina noroeste), `O` torre de control, `R` pista; la cerca sale sola en los bordes. No usan el azar del mapa ni entran peatones o tráfico.
  Landmarks `base` y `runway`. Edificios en `art/blender/city/buildings.py` (`mil_*`); vehículos en `art/blender/vehicles/build_military.py`
  (`run_military_pipeline.sh`).
  - **Avioneta** (`flies` en `VEHICLES`, datos en `FLIGHT`): vuelo puro en `src/systems/flying.ts`, aplicado por `Vehicle.fly`. Con el stick va
    hacia esa dirección, despega y sube de a poco hasta `FLIGHT.cruise`; suelto planea, baja justo sobre lo que tiene al frente y aterriza
    donde hay espacio (nunca en el mar). Solo se baja en tierra. `Vehicle.airborne` la excluye de peatones, tráfico, balas y props.
  - **Tanque** (`cannon`): dispara con `K`/clic (táctil: botón `Disparar`) hacia donde mira, con el proyectil de la bazuca. Solo en un jugador.
- Panel de depuración: **F3** o la tecla `` ` `` (o `?debug` en la URL).
- Escaleras: se ven con peldaños pero colisionan como **rampa invisible** (el autostep de Rapier
  falla al acercarse despacio). El autostep (≤ 0,35 m) queda para cordones y bordes bajos.
- Movimiento a pie en `src/systems/locomotion.ts` (puro, testeado); la física solo resuelve colisiones.

---

## 5. Reglas para trabajar en este repo
- Idioma del proyecto: **español** (docs, comentarios de diseño, commits). Código e identificadores en inglés.
- Mantener el **contraste estético**: ciudad tipo maqueta y personajes animalitos tiernos en paleta pastel,
  combinados con **armas reales** (pistola 9 mm, AK-47, bazuca, molotov y katana) que disparan balas, producen **sangre**
  y dejan a los NPCs **dañados y heridos** (no volver a armas de juguete como lanzaburbujas o confeti).
- Todo asset y personaje debe ser **original** o basado en los diseños entregados por el equipo; no copiar mapas ni modelos de otros juegos.
- Al modelar en Blender (scripts o MCP): seguir las reglas de escala, pivot, presupuesto y nombres del
  pipeline de arte; guardar la referencia en `art/references/`, el `.blend` en `art/blender/` y exportar el `.glb` en `public/models/`.
- Preferir sistemas simples y data-driven (tablas de vehículos, armas, NPCs en archivos de datos).
- Antes de agregar una mecánica nueva, verificar que esté dentro del alcance de la sección 3; si no, preguntar.
- Mantener este archivo actualizado cuando se tomen decisiones marcadas como **[PENDIENTE]**.

---

## 6. Decisiones pendientes

Plan de trabajo por hitos: ver [ROADMAP.md](ROADMAP.md) (indica en qué hito se necesita cada decisión).

- [x] Stack: TypeScript + Three.js + Rapier + Vite, 100 % web.
- [ ] Cámara fija o rotable.
- [ ] Post-proceso pixelado: sí/no.
- [x] Tamaño de celda de la ciudad modular: 6 m.
- [x] Personajes: animalitos. Protagonista: gato atigrado naranja.
- [x] Armas y combate (rediseño 21 dic 2026): **arma de fuego real (AK-47)** diseñada desde `art/references/weapons/ak47_ref.jpg` → Gemini → modelo 3D en Blender (`public/models/weapons/ak47.glb`), disparos con **sangre** y NPCs **dañados y heridos** (reemplaza lanzaburbujas y cañón de confeti).
- [x] Policía (H7): perritos policía a pie y en patrulla; atrapado → comisaría y multa suave.
- [x] Base militar (27 dic 2026): al este del mapa, sin soldados ni guardias.
- [x] Mapa inicial (H2): un primer barrio de 8×8 celdas (48 m); más barrios más adelante.
- [x] Multijugador (27 dic 2026): servidor único en Rust, con autos compartidos desde el primer hito.
- [ ] Alojamiento del servidor multijugador.
- [ ] Nombre definitivo del juego y de la ciudad.

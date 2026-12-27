# CozyCrimeCity — Roadmap

> Plan de trabajo por **hitos iterativos**. Cada hito termina en una **demo jugable en el navegador**
> (escritorio y móvil) que se puede mostrar y probar. Se avanza al siguiente hito solo cuando el
> anterior cumple su "Definición de hecho".
>
> Visión, estilo y reglas: ver [CLAUDE.md](CLAUDE.md).

---

## Principios de iteración

1. **Primero se juega, después se embellece.** Cada mecánica nace en *greybox* (cubos y cápsulas de
   colores pastel) y recibe arte final más tarde. Así nunca esperamos a un modelo para probar si algo es divertido.
2. **Rebanadas verticales.** Cada hito agrega una capacidad completa de punta a punta
   (lógica + física + render + input + HUD mínimo), no capas sueltas.
3. **Lógica testeable.** Toda regla de juego (vida, búsqueda, munición, IA) vive en `src/systems/`
   sin depender de Three.js y se cubre con Vitest.
4. **Móvil desde el día uno.** Cada demo se prueba también en un teléfono (viewport horizontal, controles táctiles).
5. **Contraste cozy + armas reales.** La ciudad y los animalitos mantienen la estética cozy pastel, pero las armas son de fuego reales y los disparos producen sangre y dejan a los NPCs dañados y heridos (actualizado 21 dic 2026).

### Dos pistas en paralelo
- **Pista Código:** los hitos de abajo.
- **Pista Arte:** referencias (Gemini) → Blender (MCP) → `.glb`. Va **un hito por delante**: mientras
  programamos el hito N, se preparan los modelos que reemplazarán el greybox del hito N.

---

## Mapa general

| Hito | Nombre | Resultado jugable |
|---|---|---|
| **H0** | Cimientos | Pantalla con escena 3D isométrica vacía, desplegada en la web. |
| **H1** | Un animalito en la maqueta | Caminar, correr y saltar por un barrio de cubos. |
| **H2** | Barrio modular | Primer barrio armado con piezas en grilla, con instancing. |
| **H3** | ¡Al volante! | Entrar, conducir y salir de autos; robar un auto con conductor. |
| **H4** | Ciudad viva | Peatones con rutinas y tráfico que circula. |
| **H5** | Travesuras de contacto | Golpear y atropellar con K.O. caricaturesco. |
| **H6** | Armas reales (rediseño) | Disparar arma de fuego real (AK-47 3D), sangre y NPCs dañados/heridos. |
| **H7** | ¡Te buscan! | Nivel de búsqueda 1–5 y policía que persigue. |
| **H8** | Ciclo de juego completo | Vida, caída y reaparición, HUD, minimapa, pausa. |
| **H9** | Arte y encanto | Modelos finales, animaciones, VFX, sonido y música. |
| **H10** | MVP público | Rendimiento móvil, PWA, pruebas y lanzamiento. |

---

## H0 — Cimientos

**Objetivo:** un proyecto que compila, se prueba y se despliega solo.

- [x] Vite + TypeScript strict + Three.js + Rapier (`rapier3d-compat`).
- [x] Estructura de carpetas de CLAUDE.md (`src/core`, `world`, `entities`, `systems`, `render`, `ui`, `data`).
- [x] Bucle de juego: física a paso fijo 60 Hz + render interpolado.
- [x] Cámara ortográfica isométrica con seguimiento suave (*lerp*) a un objetivo.
- [x] Iluminación base cozy: luz direccional cálida + hemisférica, fondo pastel, niebla suave.
- [x] Capa de input abstracta (acciones `move`, `run`, `jump`, `interact`, `attack`…) con teclado + gamepad.
- [x] Vitest + Playwright (smoke test: la página carga y dibuja en viewport móvil).
- [x] CI (GitHub Actions) y despliegue estático automático → https://labelenacha.github.io/CrimeCozyCity/
- [x] Documentar comandos y versiones en CLAUDE.md.

**Definición de hecho:** la URL pública muestra un suelo pastel con un cubo y la cámara isométrica; CI en verde.

**Decisiones a cerrar:** cámara fija o rotable en 90° · hosting definitivo.

---

## H1 — Un animalito en la maqueta

**Objetivo:** que moverse ya se sienta bien.

- [x] Controlador de personaje cinemático de Rapier (cápsula): caminar, correr, **saltar**, gravedad, escalones y rampas.
- [x] Movimiento relativo a la cámara isométrica; rotación suave hacia la dirección de marcha.
- [x] *Coyote time* y *jump buffer* para un salto amable.
- [x] Controles táctiles: joystick virtual + botones (correr, saltar, acción).
- [x] Barrio greybox: bloques-edificio, veredas, una plaza, obstáculos para saltar.
- [x] Sombra *blob* bajo el personaje.
- [x] Máquina de estados de animación (aunque en greybox solo cambie un color/escala): `idle`, `walk`, `run`, `jump`, `fall`, `land`.
- [x] Panel de depuración (FPS, estado, velocidad) con tecla oculta.

**Definición de hecho:** en teléfono y PC se recorre el barrio caminando, corriendo y saltando sin atravesar paredes ni trabarse.

**Pista Arte (preparar para H2/H9):** referencias del **animalito protagonista** y 2–3 especies de peatones;
primer modelo low-poly del protagonista con esqueleto compartido.
- [x] Gato protagonista modelado en **Blender** (primero cuadrúpedo `cat_hq`; bípedo `cat_biped` el 15 dic 2026;
  esqueleto y clips `idle`, `walk`, `run`, `jump`, `fall`, `land`) e integrado en el juego. El intento en Blockbench se descartó.

**Decisiones:** ~~especie del protagonista~~ → **gato atigrado naranja** · ~~postura~~ → **bípedo** (de pie; empezó cuadrúpedo, cambió el 15 dic 2026; ~1 m en el juego).

---

## H2 — Barrio modular

**Objetivo:** la ciudad se arma con piezas y datos, no a mano.

- [x] Fijar **tamaño de celda** (6 m) y catálogo de piezas: calle recta, esquina, cruce, T, vereda, plaza, lote de casa.
- [x] Formato de mapa en datos (JSON o grilla en TS) → generador que instancia piezas.
- [x] `InstancedMesh` para piezas repetidas (árboles, faroles, bancas, tramos de calle).
- [x] Colisionadores estáticos generados desde el mapa.
- [x] Grafo de navegación: **carriles** para autos y **senderos** para peatones (base de H4).
- [x] Carga de `.glb` desde `public/models/` con caché y reemplazo transparente del greybox.
- [x] Primeras piezas finales de Blender: tramo de calle, casa, árbol otoñal, farol.

**Definición de hecho:** un barrio de ~8×8 celdas generado desde un archivo de datos, a 60 FPS en móvil de gama media.

**Resultado:** 119 instancias en 14 `InstancedMesh`; 23 draw calls en el cuadro con las piezas finales, sombras incluidas (11 de la ciudad); 60 FPS con CPU 4× más lenta en la prueba simulada (media 16,67 ms, p95 16,70 ms).

**Decisiones:** ~~tamaño de celda~~ → **6 m** · ~~tamaño del mapa inicial~~ → **8×8** (un barrio; más después) · nombre de la ciudad: pendiente.

---

## H3 — ¡Al volante!

**Objetivo:** conducir es divertido y robar autos funciona.

- [x] Vehículo con controlador de Rapier: aceleración, freno, marcha atrás, derrape leve, choques con rebote.
- [x] Datos de vehículos en `src/data/vehicles` (velocidad, masa, agarre, asientos, color).
- [x] Entrar / salir del vehículo con `interact`; cámara se aleja un poco al conducir.
- [x] Autos estacionados por la ciudad.
- [x] **Robar auto ocupado:** el conductor (un NPC de la calle) es sacado, se enoja, persigue su auto, baja al gatito y le pelea.
- [x] Controles táctiles de conducción (acelerar, frenar, giro con joystick).
- [x] Vehículos iniciales en greybox: auto compacto y scooter.

**Definición de hecho:** se puede tomar cualquier auto, recorrer el barrio, chocar y bajarse; robar uno con conductor dentro.

**Decisiones a cerrar:** lista final de vehículos (¿bus/tranvía en MVP?).

---

## H4 — Ciudad viva

**Objetivo:** la ciudad se siente habitada.

- [x] Peatones animalitos que caminan por senderos, se sientan en bancas, miran vitrinas.
- [x] Tráfico que sigue carriles, frena ante obstáculos y respeta cruces (semáforos simples o prioridad).
- [x] *Spawner* alrededor del jugador + **pools** de objetos; NPCs fuera de cámara se desactivan.
- [x] Reacciones básicas al jugador: esquivar, saludar, asustarse si corre un auto hacia ellos.
- [x] Datos de NPCs en `src/data/npcs` (especie, velocidad, personalidad: tímido / valiente / chismoso).
- [x] Bus de eventos de "incidentes" (base para H5–H7).

**Definición de hecho:** al recorrer el barrio hay ≥ 30 peatones y ≥ 10 autos circulando sin trabarse, a 60 FPS en móvil.

**Resultado:** 32 peatones (5 especies, 3 personalidades) y 10 autos de tráfico. Los cruces funcionan por
**reserva** (pasa un auto a la vez; los peatones cruzan solo si no viene nadie) en lugar de semáforos.
El tráfico adelanta a los vehículos quietos y evita las calles tapadas. Los autos del tráfico se pueden
robar (vuelven a la física normal y los testigos reaccionan). 60 FPS con CPU 4× más lenta en la prueba
simulada (media 16,67 ms, p95 16,80 ms; 74 draw calls como máximo; los peatones suman ~10 gracias al instancing).
Por ahora los peatones no tienen colisión física: los atropellos y golpes llegan en H5.

**Decisiones:** cruces → **prioridad por reserva** (sin semáforos) · especies iniciales: conejita, osito, ratoncito, zorrito, perrito.

---

## H5 — Travesuras de contacto

**Objetivo:** golpear y atropellar, todo en clave de dibujo animado.

- [x] Ataque cuerpo a cuerpo: combo simple (1–2 golpes), área de impacto, retroceso.
- [x] Efectos cozy: estrellitas, nubecitas de polvo, onomatopeyas ("¡poc!", "¡bonk!").
- [x] Estados del NPC: `dizzy` (pajaritos girando) → `knocked` → `getup` o desaparecer en un *puff*.
- [x] Atropello: el peatón sale en arco (ragdoll suave / trayectoria parabólica), rebota y queda mareado.
- [x] NPCs reaccionan al crimen: huyen, se esconden, algunos devuelven el golpe, otros "llaman a la policía" (evento para H7).
- [x] Los NPCs también pueden golpear al jugador (preparación de la vida en H8).

**Definición de hecho:** golpear y atropellar se ve gracioso, nunca violento; tests de la lógica de estados K.O.

**Resultado:** combo "¡poc!" → "¡bonk!" con `J` (botón "¡Poc!" en táctil) que pega al peatón más cercano en un arco al frente.
Un golpe lo marea (pajaritos); el bonk o dos golpes seguidos lo dejan K.O.; pegarle en el suelo lo hace desaparecer en un *puff*.
Atropellar a más de 3 m/s lo lanza en arco con un rebote. Esquivar depende de la personalidad (si no, se congela del susto) y el
tráfico, que ya frena solo, no atropella. Los valientes a veces devuelven un empujón: el gatito queda 1 s mareado (sin vida hasta H8).
Testigos: los tímidos huyen y los chismosos emiten `police_called`. Efectos con un pool de sprites; 64 draw calls en la prueba.
Diseño y plan en `docs/superpowers/`.

---

## H6 — Armas reales (rediseño del 21 dic 2026)

**Objetivo:** disparar a distancia con **armas de fuego reales** modeladas en 3D (empezando por el AK-47), con impactos que sacan **sangre** y dejan a los NPCs **dañados y heridos**.

> **Nota histórica (15 dic 2026):** la primera versión de H6 implementó el sistema base de disparo, apuntado, munición, recarga, cajitas y HUD usando armas de juguete (lanzaburbujas y cañón de confeti). El 21 dic 2026 se decidió reemplazarlas por armas reales con sangre y daño visible a NPCs.

### Base reutilizable ya construida (15 dic 2026)
- [x] Arquitectura data-driven en `src/data/weapons.ts` y lógica en `src/systems/weapons.ts`, `projectiles.ts`, `pickups.ts`.
- [x] Apuntado asistido para vista isométrica (cono de 40° + apuntado con mouse en PC).
- [x] Munición, recarga, cajitas en el mapa y HUD de arma en PC, mando y táctil.

### Rediseño completado (21 dic 2026) — Arma real (AK-47), sangre y heridas
- [x] Diseño base del arma entregado y guardado en `art/references/weapons/ak47_ref.jpg` (AK-47; prompt documentado en `art/references/weapons/ak47/PROMPTS.md`).
- [x] Construir el modelo 3D del AK-47 en Blender (`art/blender/weapons/ak47/`) y exportar `public/models/weapons/ak47.glb` (1 196 triángulos).
- [x] Reemplazar lanzaburbujas y cañón de confeti por el AK-47 real (datos de cadencia, alcance, cargador 30/90, balas trazadoras, fogonazo, chispas y HUD con silueta SVG).
- [x] Añadir salud/daño (`hp`/`maxHp`), estado **herido** (cojera, manchas de sangre, barra de vida y goteo de sangre al huir) y estado **derribado** sangrando en `src/systems/pedestrians.ts` y `src/render/pedestrian-renderer.ts`.
- [x] Añadir VFX de **sangre** (salpicaduras direccionales, gotas y charcos de sangre persistentes en `src/render/effects.ts`) al impactar disparos sobre NPCs.
- [x] Actualizar pruebas unitarias (Vitest) y e2e (Playwright).

### Más armas (23 dic 2026)
- [x] Pistola 9 mm como arma básica del gatito, la policía y los civiles armados; el AK-47 se recoge en el mapa.
- [x] Bombas molotov: charco de fuego, NPCs que huyen en llamas con los brazos en alto y quemaduras permanentes.
- [x] Katana: una por partida, escondida al azar; cada tajo arranca una parte del cuerpo.

**Definición de hecho:** el gato equipa el modelo 3D del AK-47 y dispara balas reales en PC y móvil; al impactar en los NPCs sale sangre y quedan visiblemente dañados y heridos.

---

## H7 — ¡Te buscan!

**Objetivo:** el crimen tiene consecuencias divertidas.

- [x] Sistema de búsqueda 1–5 (iconos tiernos: **donitas**) basado en una tabla de delitos → puntos.
- [x] Testigos: el nivel solo sube si alguien ve el delito.
- [x] Bajada del nivel: escapar de la vista de la policía + tiempo, o esconderse (en los **parques**; no hay callejones ni garajes en el mapa).
- [x] Policía animalita: patrulla a pie y en auto, persigue, intenta "atrapar" (no matar).
- [x] Escalada por nivel definida en datos (más perritos y patrullas, más rápidos). Bloqueos de calle y helicóptero-globo: **fuera** (el barrio de 48 m es muy chico).
- [x] Ser atrapado: animación cozy (te llevan a la comisaría) y penalización suave.

**Definición de hecho:** cometer delitos sube el nivel, la policía persigue de forma creíble y se puede escapar; lógica cubierta con Vitest.

**Resultado:** golpear, disparar, robar con conductor, atropellar o hacer *puff* suma puntos (1–3, +3 si la víctima es
policía) solo si lo ve un civil a ≤ 9 m o un policía a ≤ 10 m con línea de vista; el chismoso que "llama a la policía"
deja el nivel en 1 como mínimo. Cinco donitas arriba al centro; tras 6 s sin que la policía lo vea, parpadean y baja un
nivel cada 4 s (al doble de rápido escondido quieto en un parque, donde además solo lo ven a ≤ 3 m). Perritos policía
con gorrita (1 a 4, de 3 a 4,6 m/s: corriendo a 7 m/s el gatito siempre se escapa) y, desde el nivel 3, patrullas con
barrita de luces que eligen en cada cruce la salida hacia el gatito, adelantan a los estacionados y, cuando lo alcanzan,
se quedan pegadas a él. Si el gatito anda a pie cerca de una patrulla, esta baja un perrito. Atrapado (un toque de 0,5 s a
pie, o 1,5 s encerrado por una patrulla a ≤ 5 m con el auto casi quieto): "¡alto!", *puff*, aparece frente a la
**comisaría** (casa celeste con letrero en la celda 5,0), pierde el cañón de confeti y la reserva de munición vuelve a la
inicial. 65 draw calls sin policía y 78 como máximo a nivel 5 (4 perritos y 3 patrullas). Diseño y plan en `docs/superpowers/`.

**Decisiones:** ~~diseño de la policía~~ → **perritos policía** a pie y en patrulla, que atrapan con un toque y nunca golpean ni disparan ·
~~penalización~~ → **comisaría y multa suave** (sin cañón de confeti, reserva de munición inicial).

---

## H8 — Ciclo de juego completo

**Objetivo:** una sesión de juego con principio, caos y reinicio.

- [ ] Vida en corazones; daño por golpes, choques, proyectiles.
- [ ] "Caer" → reaparecer en la clínica del barrio (con penalización suave).
- [ ] HUD: corazones, arma y munición, nivel de búsqueda, velocímetro al conducir.
- [ ] Minimapa con calles, jugador, policía y puntos de interés.
- [ ] Menú de pausa, opciones (volumen, calidad gráfica, controles), pantalla de título.
- [ ] Guardado simple en `localStorage` (opciones y estadísticas).
- [ ] Aviso "gira tu teléfono" en vertical.

**Definición de hecho:** se puede jugar 15 minutos seguidos en móvil sin bloqueos, con todos los sistemas activos.

---

## H9 — Arte y encanto

**Objetivo:** que se vea y suene como un diorama tierno.

- [ ] Reemplazar todo el greybox por modelos finales de Blender (presupuestos de CLAUDE.md).
- [ ] Textura de paleta compartida (atlas) y materiales toon.
- [ ] Animaciones con esqueleto compartido: `idle`, `walk`, `run`, `jump`, `fall`, `punch`, `shoot`, `knocked`, `getup`, `drive`.
- [ ] Variedad de especies y colores para peatones y policía.
- [ ] VFX pulidos (polvo al correr, humo de escape, fogonazos, sangre y marcas de heridas).
- [ ] Sonido: pasos, motores, disparos reales, impactos, sirenas; música ambiente relajada.
- [ ] Evaluar post-proceso "pixel art 3D" y contornos suaves.
- [ ] Detalles de vida: cafés con terraza, muelles, agua, árboles otoñales.

**Definición de hecho:** las capturas del juego transmiten de inmediato el contraste entre el diorama tierno y la acción con armas reales.

**Decisiones a cerrar:** post-proceso pixelado sí/no.

---

## H10 — MVP público

**Objetivo:** lanzar una versión jugable a cualquiera con un enlace.

- [ ] Perfilado en teléfono de gama media: 60 FPS objetivo, `devicePixelRatio ≤ 1.5`, LOD y culling.
- [ ] Compresión de modelos (Draco/Meshopt) y texturas; carga progresiva con pantalla de carga cozy.
- [ ] PWA (`vite-plugin-pwa`): pantalla completa, ícono, caché offline de assets.
- [ ] Pruebas Playwright de recorrido principal en viewport móvil y escritorio.
- [ ] Sesión de playtest con 3–5 personas y ronda de ajustes.
- [ ] Página de inicio con nombre, capturas y botón "Jugar".

**Definición de hecho:** URL pública estable, instalable como app, probada en Android, iOS y escritorio.

**Decisiones a cerrar:** nombre definitivo del juego.

---

## Después del MVP (ideas a evaluar)

Fuera del alcance actual según CLAUDE.md §3.6; se priorizarán tras el lanzamiento:

- Misiones con historia y personajes recurrentes.
- Ciclo día/noche y clima (lluvia, hojas al viento).
- Radio en los vehículos con estaciones originales.
- Más barrios, vehículos (bus, tranvía, bote) y armas.
- Personalización del animalito (gorritos, ropa).
- Economía: tiendas, dinero, propiedades.
- Actividades secundarias (carreras, entregas, minijuegos).
- Multijugador: hito 1 hecho (27 dic 2026; ver `docs/superpowers/specs/2026-12-27-multijugador-design.md`). Falta alojar el servidor,
  más personajes, y llevar peatones, tráfico y policía al mundo compartido.

---

## Tablero de decisiones pendientes (por hito)

| Decisión | Se necesita en |
|---|---|
| Cámara fija o rotable | H0 |
| ~~Especie~~ (gato) y proporciones del protagonista | H1 |
| ~~Tamaño de celda, tamaño del mapa y barrios~~ (6 m, 8×8) · nombre de la ciudad pendiente | H2 |
| Lista final de vehículos | H3 |
| ~~Tipo de armas y proyectiles~~ (arma real AK-47 con balas, sangre y NPCs heridos; rediseño 21 dic 2026) | H6 |
| ~~Diseño de la policía y penalización~~ (perritos policía; comisaría y multa suave) | H7 |
| Post-proceso pixelado | H9 |
| Nombre del juego y de la ciudad | H10 |

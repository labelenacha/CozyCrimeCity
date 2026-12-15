# H6 — Armas de juguete: diseño

Aprobado por el equipo el 15 dic 2026 (armas: lanzaburbujas y cañón de confeti).

## Intención
El gatito hace travesuras **a distancia** con armas de juguete, y tiene que sentirse igual de cómico que el
"¡poc!" del H5: burbujas que envuelven, confeti que estalla, nunca daño real. El H6 deja además los incidentes
de disparo que usarán los testigos, la búsqueda (H7) y la vida (H8).

## Objetivos
- **Dos armas** definidas en datos (`src/data/weapons.ts`):
  - **Lanzaburbujas** (arma inicial): cadencia alta (~5 tiros/s), alcance corto (~7 m), proyectil lento (~9 m/s),
    cargador grande (12) con reserva generosa. Al tocar a un peatón la burbuja lo **envuelve**: flota ~1,2 s
    a ~0,6 m del suelo, revienta con un "¡plop!" y queda `dizzy` (el mismo ciclo del H5). Una segunda burbuja
    mientras está mareado lo deja K.O. (mismo `hitMemory`). Contra un auto o una pared solo revienta.
  - **Cañón de confeti**: lento (~1 tiro/s), alcance largo (~14 m), proyectil rápido (~18 m/s), cargador chico (3)
    y poca reserva. Estalla al primer contacto o al final del alcance con un "¡paf!" de confeti: **K.O. a todos los
    peatones** en un radio (~1,8 m), con empujón hacia afuera; a uno que ya estaba K.O. lo hace *puff* (igual que el golpe).
- **Munición y recarga:** cargador + reserva por arma. Recarga automática al vaciar el cargador y manual con `R`;
  dura un tiempo por arma (~0,8 s burbujas, ~1,5 s confeti) y se cancela al cambiar de arma. Sin munición total,
  el disparo hace un "clic" (efecto de palabra) y no sale nada.
- **Cambio de arma** entre las que se tienen (`Q`, botón táctil "Cambiar"). Se empieza solo con el lanzaburbujas.
- **Apuntado cómodo:**
  - **PC con mouse:** si el mouse se movió sobre el canvas en los últimos ~2 s, se apunta al punto del suelo bajo
    el cursor (rayo de la cámara al plano a la altura del gatito). Clic izquierdo también dispara.
  - **Asistido (táctil, gamepad, teclado sin mouse):** el objetivo más cercano dentro del alcance del arma y de un
    cono de ~40° al frente; si no hay nadie, recto hacia donde mira el gatito.
  - Al disparar, el gatito gira hacia la dirección de tiro.
- **Autos:** las burbujas revientan sin efecto. El confeti empuja con un impulso a los autos con física
  (estacionados o robados); un auto del tráfico (cinemático) frena del susto un momento y su conductor muestra
  nubecitas de enojo. Nadie sale del auto.
- **Recoger en el mundo:** cajitas de pegatina en puntos fijos del mapa (datos): de **munición** (rellena la reserva del
  arma indicada) y del **cañón de confeti** (lo da si no se tiene; si se tiene, da munición). Desaparecen al tomarlas y
  reaparecen tras ~30 s. Se toman al pasar por encima (sin botón).
- **Testigos y reacciones:** un disparo a un peatón cuenta como travesura (los tímidos huyen, los chismosos llaman a la
  policía, los valientes pueden devolver el empujón si el gatito está cerca, igual que con el golpe).
- **Incidentes nuevos:** `shot_fired` (`detail`: id del arma), `npc_shot` (`detail`: `bubble`/`confetti`),
  `vehicle_shot` y `pickup_taken`.
- **HUD mínimo:** una pegatina en una esquina con el ícono del arma, `cargador / reserva` y un indicador de recarga.
- **Controles:** `K` o clic izquierdo dispara, `R` recarga, `Q` cambia de arma. Gamepad: gatillo derecho (RT) dispara
  (correr queda solo en RB), cruceta izquierda/derecha cambia, cruceta abajo recarga. Táctil: botones "¡Fiu!" y "Cambiar"
  junto a "¡Poc!" (la recarga táctil es solo automática). Disparar y golpear son acciones separadas.

## Fuera del alcance
Disparar desde el vehículo (opcional en el MVP; se deja para más adelante), vida y daño (H8), la policía (H7),
modelos finales de las armas y el clip `shoot` de Blender (H9; ahora las armas son greybox y la pose es procedural),
sonido (H9), rueda de armas (con 2 armas basta un botón de cambio).

## Lo que no puede pasar
Armas con aspecto de armas reales, sangre o heridas, peatones que quedan flotando o trabados tras una burbuja,
proyectiles que atraviesan paredes, apuntado que obliga a precisión de píxel en el móvil.

## Enfoques considerados
1. **Proyectiles simulados en lógica pura (`src/systems/`) con un *callback* de obstáculos** (elegido): la posición
   avanza en línea recta a paso fijo; el choque con peatones es por distancia (como el golpe) y con el mundo se
   consulta a Rapier mediante un rayo inyectado desde fuera. Se testea con Vitest y es barato en móvil.
2. **Cuerpos de Rapier para cada proyectil:** colisiones "gratis", pero peatones no tienen cuerpos (tendrían que
   tenerlos) y crear/destruir cuerpos con pools en Rapier es más caro y menos determinista para los tests.
3. **Disparo instantáneo (*hitscan*) con efecto visual:** lo más simple, pero se pierde el encanto de ver volar la
   burbuja y el confeti, que es justamente el tono del juego.

## Decisiones de construcción
- `src/data/weapons.ts`: tabla de armas (cadencia, alcance, velocidad del proyectil, cargador, reserva inicial y máxima,
  tiempo de recarga, efecto, radio de estallido, color) + apuntado (cono, memoria del mouse) + cajitas (reaparición).
- `src/systems/weapons.ts` (puro): inventario, cadencia, munición y recarga; elección del objetivo asistido
  (reutilizando la idea de `pickTarget` de `combat.ts`).
- `src/systems/projectiles.ts` (puro): pool de proyectiles, avance, choque con peatones/autos por distancia y con el
  mundo por *callback*, estallido de área.
- `src/systems/pedestrians.ts`: reacción nueva `bubbled` (flota y luego `dizzy`) y un método para recibir un disparo
  (`shoot`) que reutiliza el camino del golpe (testigos, devolución, K.O., *puff*).
- `src/systems/pickups.ts` (puro): cajitas, recogida por distancia y reaparición. Puntos definidos junto al mapa.
- `src/core/input.ts`: acciones `shoot`, `reload`, `switchWeapon` y puntero (posición en pantalla + "se movió hace poco").
- Render: proyectiles y cajitas con `InstancedMesh` (pocos draw calls); arma greybox en la mano del gatito;
  efectos nuevos en `src/render/effects.ts` (burbuja que revienta, confeti, "¡plop!", "¡paf!", "clic"); pose de
  burbuja en `pedestrian-renderer.ts`. HUD en `src/ui/`.
- Ganchos `window.__ccc`: `weapons()` (arma actual, munición, recarga), `projectiles()`, `pickups()`,
  `aimAt(x, z)` para forzar el apuntado en Playwright.

## Queda a criterio del implementador
Valores finos (cadencias, velocidades, radios, tiempos), dónde van exactamente las cajitas en el mapa, la forma
greybox de las armas y los proyectiles, el detalle visual de los efectos y del HUD (respetando la UI redondeada y
de pegatinas), y cómo se reparte la lógica de autos impactados entre `city-life.ts` y `main.ts`.

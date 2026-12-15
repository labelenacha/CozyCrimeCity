# H6 — Armas de juguete: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** el gatito dispara un lanzaburbujas y un cañón de confeti a peatones y autos, con munición, recarga, cambio de arma,
apuntado cómodo en PC y móvil, y cajitas para recoger en el barrio.

**Architecture:** toda la regla de juego es pura en `src/systems/` (armas, proyectiles, cajitas, reacción `bubbled` del
peatón) y se testea con Vitest; el choque de proyectiles con el mundo se consulta a Rapier por un *callback* inyectado.
`src/world/city-life.ts` y `src/main.ts` lo conectan con la física, el input y el render (instancing + efectos del H5).

**Tech Stack:** TypeScript strict, Three.js, Rapier (`rapier3d-compat`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-h6-armas-de-juguete-design.md`

## Global Constraints
- Nada de sangre, heridas ni armas con aspecto real: proyectiles, armas y efectos en colores pastel de `src/render/palette.ts`.
- Lógica en `src/systems/` y `src/data/` sin importar `three` ni Rapier.
- Valores en datos (`src/data/weapons.ts`), no en código: burbujas ~5 tiros/s, alcance ~7 m, ~9 m/s, cargador 12, recarga ~0,8 s;
  confeti ~1 tiro/s, alcance ~14 m, ~18 m/s, cargador 3, recarga ~1,5 s, radio de estallido ~1,8 m; cono asistido ~40°;
  memoria del mouse ~2 s; burbuja flota ~1,2 s a ~0,6 m; cajitas reaparecen a los ~30 s.
- Input solo como acciones (`shoot`, `reload`, `switchWeapon`), nunca teclas sueltas en el juego.
- Rendimiento móvil: proyectiles y cajitas con `InstancedMesh` y pools; sin crear objetos por disparo en el bucle.
- Español en comentarios de diseño, docs y commits; identificadores en inglés. Commits con
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. **Disparar pegado a una pared:** el proyectil nace dentro o detrás de la pared → debe estallar en el acto, nunca aparecer del otro lado (test en Task 2).
2. **Cambiar de arma durante la recarga:** la recarga se cancela y no se pierde ni se duplica munición (test en Task 1).
3. **Peatón en burbuja que recibe otra burbuja o confeti, o sale del radio del spawner:** no queda flotando para siempre; aterriza a su altura de suelo (tests en Task 3).
4. **Sin munición total y tocar disparar repetido:** solo "clic", sin proyectiles ni recarga infinita (test en Task 1).
5. **Mouse quieto pero en pantalla en PC con teclado:** pasados ~2 s vuelve el apuntado asistido; en táctil nunca se usa el puntero (test en Task 5).

---

### Task 1: Datos de armas y estado del arsenal

**Files:**
- Create: `src/data/weapons.ts`, `src/systems/weapons.ts`
- Test: `tests/unit/weapons.test.ts`

**Interfaces:**
- Produces:
  - `type WeaponId = 'bubble' | 'confetti'`
  - `interface WeaponDef { id; name: string; fireInterval: number; range: number; speed: number; magazine: number; startReserve: number; maxReserve: number; reloadTime: number; burstRadius: number; projectileRadius: number; color: string }` (`burstRadius` 0 = impacto individual)
  - `WEAPONS: Record<WeaponId, WeaponDef>`, `AIM = { coneDeg: 40, mouseMemory: 2 }`, `PICKUP = { respawn: 30, radius: 0.8 }`
  - `PICKUP_SPOTS: readonly { col: number; row: number; kind: 'weapon' | 'ammo'; weapon: WeaponId; amount: number }[]` — en celdas de lote de `BARRIO_1`: cañón en la plaza (3, 2); munición de burbujas en (4, 3) y (0, 5); munición de confeti en (4, 6).
  - `interface Arsenal { owned: WeaponId[]; current: WeaponId; ammo: Record<WeaponId, { mag: number; reserve: number }>; cooldown: number; reloading: number }`
  - `createArsenal(): Arsenal` (solo `bubble`, cargador lleno y reserva inicial)
  - `stepArsenal(a, input: { shoot: boolean; reload: boolean; switchWeapon: boolean }, dt): 'fired' | 'click' | null`
  - `giveWeapon(a, id): void`, `giveAmmo(a, id, amount): void` (tope `maxReserve`)
  - `pickAimTarget(o: { x; z; facing }, targets: readonly { id; x; z }[], range: number, coneDeg: number): string | null`

- [ ] **Step 1: Write the failing tests** en `tests/unit/weapons.test.ts`:
  - `dispara a la cadencia del arma`: con `shoot` mantenido 1 s, burbujas devuelve `'fired'` 5 veces (±1) y descuenta del cargador.
  - `recarga sola al vaciar el cargador`: tras 12 disparos, `reloading > 0`; pasado `reloadTime`, `mag === 12` y `reserve` bajó 12.
  - `R recarga a mano solo si falta y hay reserva`: con cargador lleno `reload` no hace nada.
  - `cambiar de arma cancela la recarga sin perder munición`: con cañón en `owned`, cambiar durante la recarga → `reloading === 0`, suma `mag + reserve` de burbujas igual que antes.
  - `sin munición hace clic`: `mag = 0, reserve = 0` → `'click'` en cada toque y `reloading` sigue en 0.
  - `switchWeapon con una sola arma no cambia`; `giveWeapon` agrega sin duplicar; `giveAmmo` respeta `maxReserve`.
  - `pickAimTarget`: elige el más cercano dentro del cono y alcance; ignora uno a 30° fuera de un cono de 40° y uno más lejos que `range`; `null` sin candidatos.
- [ ] **Step 2: Run** `pnpm test tests/unit/weapons.test.ts` — Expected: FAIL (módulo no existe).
- [ ] **Step 3: Implement** los datos y las funciones. `pickAimTarget` sigue la misma forma que `pickTarget` de `src/systems/combat.ts` (ángulo con `wrapAngle`), sin la excepción de "pegado".
- [ ] **Step 4: Run** `pnpm test tests/unit/weapons.test.ts` — Expected: PASS. `pnpm run typecheck` sin errores.
- [ ] **Step 5: Commit** `H6: datos de armas y arsenal (lógica pura)`.

### Task 2: Proyectiles

**Files:**
- Create: `src/systems/projectiles.ts`
- Test: `tests/unit/projectiles.test.ts`

**Interfaces:**
- Consumes: `WeaponDef`, `WeaponId` (Task 1).
- Produces:
  - `interface Projectile { active: boolean; weapon: WeaponId; x; y; z; dx; dz; traveled: number }`
  - `interface ProjectileHit { weapon: WeaponId; x: number; z: number; dirX: number; dirZ: number; targets: string[]; vehicles: string[] }` (`targets` = peatones afectados; `vehicles` = ids de autos)
  - `interface ProjectileWorld { peds: readonly { id; x; z }[]; vehicles: readonly { id; x; z; halfLength: number; halfWidth: number; yaw: number }[]; blocked(ax, az, bx, bz, y): number | null }` (`blocked` devuelve la fracción 0..1 del tramo donde choca, o `null`)
  - `class ProjectilePool { constructor(capacity = 32); readonly items: readonly Projectile[]; fire(weapon: WeaponDef, x, y, z, dirX, dirZ): void; step(dt, world: ProjectileWorld): ProjectileHit[]; activeCount(): number }`

- [ ] **Step 1: Write the failing tests:**
  - `avanza en línea recta y se apaga al llegar al alcance`: burbuja sin obstáculos; tras `range / speed + 0.1` s, `activeCount() === 0`, y un `ProjectileHit` con `targets = []` al final del alcance solo para confeti (la burbuja que no toca nada se apaga sin estallido).
  - `burbuja toca al primer peatón en su camino`: peatones a 3 m y 5 m en línea → `targets = ['a']`, una sola vez.
  - `confeti estalla en área`: impacta al peatón a 6 m; `targets` incluye a todos los que estén a ≤ `burstRadius` del punto, y excluye a uno a 2,5 m.
  - `choca con un auto (rectángulo rotado)` → `vehicles = [id]`.
  - `pared pegada`: `blocked` devuelve 0 en el primer paso → estalla en el origen, no avanza (Review Focus 1).
  - `el pool reutiliza`: disparar 40 con capacidad 32 no supera 32 activos (el más viejo se recicla).
- [ ] **Step 2: Run** `pnpm test tests/unit/projectiles.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `ProjectilePool`. Cada paso: tramo `a→b`; recorta por `blocked`; busca el peatón (radio `0.35 + projectileRadius`) o auto más cercano a lo largo del tramo recortado; el confeti, al estallar, junta todos los peatones y autos dentro de `burstRadius`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `H6: proyectiles con pool y estallido de área`.

### Task 3: Peatones reciben disparos (burbuja y confeti)

**Files:**
- Modify: `src/systems/pedestrians.ts`, `src/systems/incidents.ts`, `src/data/combat.ts`
- Test: `tests/unit/pedestrians.test.ts` (nuevo `describe('Armas (H6)')`)

**Interfaces:**
- Consumes: `WeaponId` (Task 1).
- Produces:
  - `IncidentType` suma `'shot_fired' | 'npc_shot' | 'vehicle_shot' | 'pickup_taken'`.
  - `BUBBLE = { floatTime: 1.2, floatHeight: 0.6, riseSpeed: 2 }` en `src/data/combat.ts`; push del confeti `CONFETTI_PUSH = 4`.
  - `Reaction` y `PedAnim` suman `'bubbled'` (en `DOWN`, no en `GROUNDED_KO`).
  - `PedestrianSystem.shoot(id, fromX, fromZ, weapon: WeaponId, ctx): 'bubbled' | 'dizzy' | 'knocked' | 'poof' | null`
  - `onIncident` trata `npc_shot` como travesura (igual que `npc_hit`).

- [ ] **Step 1: Write the failing tests:**
  - `burbuja envuelve, flota y queda mareado`: `shoot(..., 'bubble')` → `'bubbled'`, emite `npc_shot` con `detail: 'bubble'`; a mitad de `floatTime` `y > ground + 0.3`; tras `floatTime + 0.3` s, `reaction === 'dizzy'` y `y ≈ ground` (`toBeCloseTo(GROUND, 5)`).
  - `segunda burbuja mientras está mareado o en burbuja deja K.O.` → `'knocked'` y emite `npc_knocked`; `y ≈ ground` al terminar (Review Focus 3).
  - `confeti deja K.O. de un tiro` y a uno ya K.O. lo hace `'poof'`.
  - `los testigos reaccionan a npc_shot`: un chismoso a 5 m emite `police_called`.
  - `no se dispara a quien vuela o hace puff` → `null`.
- [ ] **Step 2: Run** `pnpm test tests/unit/pedestrians.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `shoot`, reutilizando la ruta de `hit` (levantar de la banca, `lastHit`, `knockOut`, *puff*, `retaliate`), y el caso `'bubbled'` en `actDown`: sube hasta `groundY + floatHeight`, al acabar `floatTime` vuelve a `groundY` y pasa a `dizzy`. Extraer lo compartido con `hit` a un helper privado en lugar de duplicarlo.
- [ ] **Step 4: Run** `pnpm test` (todo) — Expected: PASS, sin romper los tests del H5.
- [ ] **Step 5: Commit** `H6: burbuja y confeti en los peatones`.

### Task 4: Cajitas y autos del tráfico asustados

**Files:**
- Create: `src/systems/pickups.ts`
- Modify: `src/systems/traffic.ts`
- Test: `tests/unit/pickups.test.ts`, `tests/unit/traffic.test.ts`

**Interfaces:**
- Consumes: `PICKUP_SPOTS`, `PICKUP`, `Arsenal`, `giveWeapon`, `giveAmmo` (Task 1).
- Produces:
  - `interface Pickup { id: string; x: number; z: number; kind: 'weapon' | 'ammo'; weapon: WeaponId; amount: number; respawnIn: number }` (`respawnIn > 0` = no está)
  - `createPickups(spots, toWorld: (col, row) => { x; z }): Pickup[]`
  - `stepPickups(pickups, player: { x; z } | null, arsenal: Arsenal, dt): Pickup[]` (devuelve las tomadas en este paso; `player` `null` al conducir)
  - `TrafficSystem.startle(id: string, seconds: number): void` — el auto frena hasta 0 y sigue después.

- [ ] **Step 1: Write the failing tests:**
  - `tomar munición suma reserva y la cajita reaparece a los 30 s`.
  - `tomar el cañón lo agrega; si ya se tiene, da munición`.
  - `conduciendo no se toma nada` (`player = null`).
  - En `traffic.test.ts`: `startle frena el auto y luego retoma la marcha` (speed ≈ 0 durante `seconds`, > 0 después).
- [ ] **Step 2: Run** `pnpm test tests/unit/pickups.test.ts tests/unit/traffic.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** `startle` guarda un temporizador en `TrafficCar` (campo nuevo `startled: number`) que fuerza velocidad objetivo 0 con la misma deceleración que el seguimiento.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `H6: cajitas de armas y munición, autos asustados`.

### Task 5: Input de disparo y apuntado

**Files:**
- Modify: `src/core/input.ts`
- Test: `tests/unit/input.test.ts`

**Interfaces:**
- Produces:
  - `ButtonAction` suma `'shoot' | 'reload' | 'switchWeapon'`. Teclas: `shoot: ['KeyK']`, `reload: ['KeyR']`, `switchWeapon: ['KeyQ']`. Gamepad: `shoot: [7]` y `run: [5]` (sale el 7), `switchWeapon: [14, 15]`, `reload: [13]`.
  - Clic izquierdo sobre el canvas = `shoot` (latch + held).
  - `Input.pointer(now: number): { x: number; y: number } | null` — posición en píxeles del canvas si el mouse (no táctil: `pointerType === 'mouse'`) se movió hace ≤ `AIM.mouseMemory` s; si no, `null`.
  - Constructor opcional `pointerTarget?: HTMLElement` para escuchar `pointermove`/`pointerdown`.

- [ ] **Step 1: Write the failing tests:** `K latchea shoot`; `pointer() es null pasados 2 s sin moverse`; `pointerType 'touch' nunca da pointer` (Review Focus 5); `RT ya no es correr`.
- [ ] **Step 2: Run** `pnpm test tests/unit/input.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `H6: acciones de disparo, recarga, cambio de arma y puntero`.

### Task 6: Conectar armas al juego

**Files:**
- Modify: `src/world/city-life.ts`, `src/main.ts`, `src/entities/vehicle.ts`
- Test: `tests/e2e/armas.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
  - `CityLife.shoot(o: { x; z; facing }, weapon: WeaponDef, aim: { x; z } | null): { dirX; dirZ }` — si `aim` es `null` usa `pickAimTarget` (o el frente); dispara en el pool y emite `shot_fired`.
  - `CityLife.projectiles: ProjectilePool`; en `step` avanza el pool con `blocked` = rayo de Rapier (`world.castRay` contra colisionadores estáticos, excluyendo al gatito) y reparte `ProjectileHit`: peatones → `peds.shoot`; autos → `vehicle_shot` + `Vehicle.nudge(dirX, dirZ, strength)` si tiene física, o `traffic.startle(id, 1.2)` si es del tráfico (con nubecitas de enojo en el conductor).
  - `Vehicle.nudge(dirX: number, dirZ: number, strength: number): void` — `applyImpulse` horizontal solo si el cuerpo es dinámico.
  - Puntero → suelo: rayo de la cámara (`THREE.Raycaster`) al plano `y = player.y`.
  - El gatito gira hacia la dirección del disparo (`player.face(angle)` existente en `__ccc.face`).
  - No se dispara conduciendo ni mareado (el toque se consume igual).
  - Ganchos `window.__ccc`: `weapons()` → `{ current, owned, ammo, reloading }`; `projectiles()` → activos `{ weapon, x, z }`; `pickups()`; `aimAt(x, z)` fuerza el punto de mira hasta `aimAt(null)`; `giveWeapon(id)`.

- [ ] **Step 1: Write the failing e2e** en `tests/e2e/armas.spec.ts` (mismo `ready()` que `travesuras.spec.ts`):
  - `disparar burbujas a un peatón lo envuelve`: teletransportar a 4 m de un peatón tranquilo, `aimAt` a él, `K` → `npc_shot` con su id y `reaction` en `bubbled|dizzy|knocked`.
  - `cambiar al cañón y estallar confeti`: `giveWeapon('confetti')`, `Q`, `K` → `weapons().current === 'confetti'` y aparece un `npc_shot` con `detail: 'confetti'` o un `shot_fired` con `detail: 'confetti'`.
  - `la munición baja y recarga`: 12 disparos → `reloading > 0`.
  - `pisar una cajita de munición la toma`: teletransportar sobre la de (4, 3) → `pickup_taken`.
  - `disparar a un auto estacionado lo empuja`: confeti a un auto de `vehicles()` → su posición cambia > 0,1 m.
- [ ] **Step 2: Run** `pnpm run test:e2e -- armas` — Expected: FAIL.
- [ ] **Step 3: Implement** la conexión. Las cajitas usan `cellCenter` de `src/world/city/map.ts`.
- [ ] **Step 4: Run** `pnpm run test:e2e -- armas` y `pnpm test` — Expected: PASS (escritorio y móvil).
- [ ] **Step 5: Commit** `H6: disparos, cajitas y autos en el juego`.

### Task 7: Render, efectos, HUD y botones táctiles

**Files:**
- Create: `src/render/projectile-renderer.ts`, `src/ui/weapon-hud.ts`
- Modify: `src/render/effects.ts`, `src/render/pedestrian-renderer.ts`, `src/render/cat-model.ts`, `src/ui/touch-controls.ts`, `src/ui/style.css`, `src/main.ts`
- Test: `tests/e2e/armas.spec.ts`, `tests/e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: `ProjectilePool.items`, `Pickup[]`, `Arsenal`, incidentes de Task 3/6.
- Produces:
  - `ProjectileRenderer` con un `InstancedMesh` por arma (burbuja translúcida celeste; bola de confeti rosada) y uno para cajitas (cubito con ícono por color); `update(pool, pickups)`.
  - `CozyEffects` suma palabras `plop: '¡plop!'`, `paf: '¡paf!'`, `click: '¡clic!'` y `bubblePop(x, y, z)`, `confetti(x, y, z, n)`, ambos con el pool existente.
  - Pose `bubbled` en `pedestrian-renderer.ts`: el peatón dentro de una esfera translúcida instanciada, girando lento.
  - Arma greybox en la mano derecha del gato (hueso de la mano si existe, si no frente al pecho); cambia con el arma actual.
  - `WeaponHud`: pegatina redondeada abajo a la izquierda con nombre/ícono del arma, `mag / reserve` y barrita de recarga. Expone `data-weapon` y `data-ammo` para Playwright.
  - Táctil: botones "¡Fiu!" (`shoot`) y "Cambiar" (`switchWeapon`) junto a "¡Poc!"; se ocultan al conducir. El texto de ayuda de PC suma `K / clic: disparar · R: recargar · Q: cambiar arma`.

- [ ] **Step 1: Write the failing e2e:** `el HUD muestra el arma y baja la munición al disparar` (`data-ammo` cambia de `12 / …` a `11 / …`); en el proyecto móvil, `los botones ¡Fiu! y Cambiar existen y disparan` (tocar "¡Fiu!" → `shot_fired`). Ajustar `smoke.spec.ts` si cuenta botones o draw calls (los nuevos `InstancedMesh` no deben sumar más de ~6 draw calls).
- [ ] **Step 2: Run** `pnpm run test:e2e` — Expected: FAIL en los tests nuevos.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm run test:e2e`, `pnpm test`, `pnpm run build` — Expected: todo PASS. Revisar a ojo en el navegador (escritorio y viewport móvil) que se vea cozy y sin parpadeos.
- [ ] **Step 5: Commit** `H6: proyectiles, efectos, HUD y controles táctiles`.

### Task 8: Documentación del hito

**Files:**
- Modify: `CLAUDE.md`, `ROADMAP.md`

- [ ] **Step 1:** En `CLAUDE.md`: marcar la decisión de armas (lanzaburbujas y cañón de confeti) en §2 y §6, y agregar a las convenciones técnicas el párrafo "Armas (H6)" (archivos, controles, incidentes nuevos y ganchos `window.__ccc` de H6), con el mismo estilo que H5.
- [ ] **Step 2:** En `ROADMAP.md`: marcar las casillas del H6 (la de disparar desde el vehículo queda sin marcar, con la nota "pospuesto") y escribir el **Resultado** como en el H5.
- [ ] **Step 3: Run** `pnpm run build` — Expected: PASS.
- [ ] **Step 4: Commit** `H6: documentación`.

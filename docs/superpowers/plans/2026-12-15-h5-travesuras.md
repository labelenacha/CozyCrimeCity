# H5 — Travesuras de contacto: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** golpear y atropellar peatones con K.O. caricaturesco, reacciones de los testigos y empujón al gato.

**Architecture:** reglas puras en `src/systems/combat.ts` (combo, objetivo, aturdimiento del gato) y en
`src/systems/pedestrians.ts` (estados de K.O., vuelo parabólico, devolución del golpe). `CityLife` y `main.ts` las unen al
input y al bus de incidentes; los efectos (`src/render/effects.ts`) escuchan el bus.

**Tech Stack:** TypeScript strict, Three.js 0.187, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-h5-travesuras-design.md`

## Global Constraints
- Nada de sangre, gore ni cuerpos que quedan tirados para siempre: K.O. → se levanta, o *puff*.
- Lógica en `src/systems/` sin `three` ni Rapier; datos ajustables en `src/data/combat.ts`.
- Identificadores en inglés, comentarios y commits en español.
- Input por acciones (`attack`), nunca teclas sueltas en la lógica.
- Peatones ≤ ~12 draw calls (instancing); efectos con pools, sin crear objetos por golpe.

## Review Focus
1. Peatón golpeado sentado en una banca → se levanta y libera la banca (test en Task 2).
2. Peatón en K.O. o volando que vuelve a ser tocado por otro auto → no se relanza ni duplica incidentes (Task 2).
3. Peatón lanzado contra el borde del mapa → aterriza dentro de los límites y retoma los senderos (Task 2).
4. Peatón en K.O. que queda lejos y el spawner lo devuelve al pool → no deja la banca tomada (Task 2).
5. Golpear mientras se maneja o mientras el gato está aturdido → no pasa nada (Task 3).

---

### Task 1: Combate del gato (lógica pura)

**Files:**
- Create: `src/data/combat.ts`, `src/systems/combat.ts`
- Test: `tests/unit/combat.test.ts`

**Interfaces:**
- Produces (`src/data/combat.ts`):
  `PLAYER_ATTACK = { cooldown: 0.25, comboWindow: 0.4, swingTime: 0.22, reach: 1.15, arcDeg: 110, push: [2.5, 4.5] }`,
  `KO = { dizzyTime: 2, knockedTime: 3, getupTime: 0.6, hitMemory: 1.5, poofTime: 0.35 }`,
  `RUN_OVER = { minSpeed: 3, margin: 0.3, launchUp: [3, 7], carry: 0.55, maxCarry: 6, gravity: -18, bounce: 0.35 }`,
  `RETALIATE = { chance: 0.6, reach: 1.6, windup: 0.35, push: 4, stunTime: 1 }`,
  `WITNESS = { radius: 9, policeCooldown: 8 }`.
- Produces (`src/systems/combat.ts`):
  - `interface AttackState { cooldown: number; sinceSwing: number; lastCombo: 0 | 1 | 2; swing: number }`
  - `createAttackState(): AttackState`
  - `stepAttack(s: AttackState, pressed: boolean, dt: number): 1 | 2 | null` — devuelve el número de golpe cuando
    pega en este paso. El 2 solo sale si el anterior fue 1 y `sinceSwing ≤ comboWindow`; tras un 2 vuelve a 1.
  - `pickTarget(o: { x: number; z: number; facing: number }, targets: readonly { id: string; x: number; z: number }[], reach: number, arcDeg: number): string | null` — el más cercano dentro de alcance y arco (`facing` como `atan2(dx, dz)`).
  - `interface StunState { timer: number; vx: number; vz: number }`, `createStunState()`,
    `stunPlayer(s, dirX, dirZ, push, time)`, `stepStun(s, dt): { x: number; z: number }` (desplazamiento del empujón, que se frena linealmente hasta 0 al terminar `timer`).

- [ ] **Step 1: Write the failing tests** — `tests/unit/combat.test.ts`:
  - `primer golpe es 1 y el segundo dentro de 0,4 s es 2`: `stepAttack(s,true,DT)===1`; avanzar 0,3 s sin pulsar; `stepAttack(s,true,DT)===2`.
  - `pasada la ventana el combo vuelve a 1`: golpe 1, avanzar 0,6 s, pulsar → `1`.
  - `el cooldown evita el machaque`: dos pulsaciones en pasos seguidos → la segunda devuelve `null`.
  - `pickTarget elige al más cercano delante y no al de atrás`: origen (0,0) mirando +Z (`facing 0`), objetivos a (0,1), (0,0.6) y (0,-0.5) → id del de (0,0.6); con alcance 0.5 → `null`.
  - `el aturdimiento empuja y se agota`: `stunPlayer(s,1,0,4,1)`; la suma de `stepStun` en 1 s tiene x > 0,5; después `s.timer === 0` y el desplazamiento es 0.
- [ ] **Step 2:** `pnpm test tests/unit/combat.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3:** implementar ambos archivos según Interfaces.
- [ ] **Step 4:** `pnpm test tests/unit/combat.test.ts` → PASS.
- [ ] **Step 5:** commit `H5: combo y aturdimiento del gato (lógica pura)`.

### Task 2: Estados de K.O., atropello y reacciones de los peatones

**Files:**
- Modify: `src/systems/pedestrians.ts`, `src/systems/incidents.ts`
- Test: `tests/unit/pedestrians.test.ts`

**Interfaces:**
- Consumes: `KO`, `RUN_OVER`, `RETALIATE`, `WITNESS` de Task 1.
- Produces:
  - `IncidentType` suma `'npc_hit' | 'npc_knocked' | 'npc_run_over' | 'npc_poofed' | 'police_called' | 'player_hit'`;
    `Incident` suma `detail?: string` (p. ej. `'poc'`, `'bonk'`) y `dirX?, dirZ?: number` (empujón de `player_hit`).
  - `Reaction` suma `'dizzy' | 'knocked' | 'airborne' | 'getup' | 'shove' | 'poof'`; `PedAnim` suma `'dizzy' | 'knocked' | 'airborne' | 'getup'`.
  - `Pedestrian` suma `vy: number`, `bounced: boolean`, `hits: number`, `lastHit: number`, `retaliate: boolean`.
  - `PedVehicle` suma `halfLength: number; halfWidth: number; yaw: number`.
  - `PedestrianSystem.hit(id: string, fromX: number, fromZ: number, combo: 1 | 2, ctx: Pick<PedContext, 'time' | 'emit'>): 'dizzy' | 'knocked' | 'poof' | null`
    (`null` si no existe, vuela o ya hace *puff*). Reglas: emite `npc_hit` con `detail` `poc`/`bonk`; empuja a `PLAYER_ATTACK.push[combo-1]`;
    `combo 2` o un segundo golpe dentro de `hitMemory` → `knocked` (+ `npc_knocked`); golpe en `knocked`/`getup` → `poof` (+ `npc_poofed`);
    si estaba sentado se levanta y libera la banca. Al entrar en `dizzy` un valiente decide con `RETALIATE.chance` si `retaliate`.
  - Atropello dentro de `react()`: vehículo con `speed > minSpeed` cuyo rectángulo (`halfLength/halfWidth + margin`, orientado por `yaw`) contiene al peatón,
    y peatón no en `airborne`/`knocked`/`getup`/`poof` → `airborne` con velocidad horizontal `carry·v` (tope `maxCarry`) y `vy` interpolado en `launchUp`
    según `speed/12`; emite `npc_run_over` (`actor` = id del vehículo). Debajo del umbral se mantiene la reacción actual (salta a un lado).
  - `airborne`: balística con `gravity`; al tocar el suelo rebota una vez (`vy = -vy·bounce`) y luego `knocked`. Posición clampeada a ±24 m.
  - Ciclo: `dizzy` (`dizzyTime`; al terminar, si `retaliate` y el gato está a pie a ≤ `reach` → `shove`) → normal;
    `knocked` (`knockedTime`) → `getup` (`getupTime`) → tímidos `planFlee`, resto `resumePath`.
    `shove`: gira hacia el gato `windup` s y emite `player_hit` con `dirX/dirZ` normalizados hacia el gato. `poof` (`poofTime`) → se quita de `peds` liberando banca.
  - `onIncident(inc, emit)`: además de `vehicle_stolen`, reacciona a `npc_hit` y `npc_run_over` (testigos ≤ `WITNESS.radius`, excluido el `target`):
    `flee` huye; `look` mira y, si pasó `policeCooldown` desde su último aviso, emite `police_called` (`actor` = id del chismoso).
  - `anim()`: `dizzy`/`shove` → `'dizzy'` (shove usa `'wave'`), `knocked` → `'knocked'`, `airborne` → `'airborne'`, `getup` → `'getup'`.

- [ ] **Step 1: Write the failing tests** (en `describe('Travesuras (H5)')` de `tests/unit/pedestrians.test.ts`):
  - `un golpe marea, emite npc_hit poc y luego retoma su camino`: `hit` → `'dizzy'`; evento `npc_hit` con `detail 'poc'`; tras 2,5 s `reaction === 'none'`.
  - `el bonk o dos golpes seguidos dejan K.O. y se levanta`: `hit(...,2)` → `'knocked'`; tras `knockedTime + getupTime + 0.1` s `reaction` no es `knocked`/`getup` y `y` es la altura de vereda.
  - `golpe estando K.O. hace puff y desaparece`: `knocked`, `hit` → `'poof'`, tras 0,5 s el id ya no está en `sys.peds`.
  - `golpe en la banca libera el asiento`: forzar `activity 'sit'` con `bench` tomado; `hit`; un segundo peatón puede tomar esa banca (`benchTaken` libre — verificar vía `despawnFar` + nuevo `spawnAround` o exponiendo `isBenchFree(i)`).
  - `atropello a 8 m/s: vuela, rebota y queda K.O.`: vehículo no-IA en (ped.x, ped.z−1) con `vz 8`, `yaw 0`, `halfLength 1.1`, `halfWidth 0.6`; un paso → `airborne` y evento `npc_run_over`; registrar `y` máximo > 0,5 y que hubo un rebote; luego `knocked`.
  - `a 2 m/s no hay atropello`: mismo vehículo a 2 m/s → ningún `npc_run_over`.
  - `volando no se relanza`: estando `airborne`, otro vehículo encima → un solo `npc_run_over`.
  - `lanzado hacia el borde aterriza dentro del mapa`: ped en x=23, vehículo empujando +X a 12 m/s → `|x| ≤ 24` todo el tiempo y luego vuelve a un nodo del grafo.
  - `el valiente devuelve el golpe`: personalidad `brave`, rng que siempre devuelve 0 para la decisión (forzar `retaliate = true` tras el `hit`); gato a 1 m; tras `dizzyTime + windup` hay `player_hit` con `dirX/dirZ` hacia el gato.
  - `el chismoso testigo llama a la policía una sola vez`: chismoso a 4 m; `onIncident(npc_hit)` dos veces seguidas → un solo `police_called`.
- [ ] **Step 2:** `pnpm test tests/unit/pedestrians.test.ts` → FAIL.
- [ ] **Step 3:** implementar según Interfaces (el resto de las pruebas de H4 deben seguir verdes).
- [ ] **Step 4:** `pnpm test` → PASS completo.
- [ ] **Step 5:** commit `H5: K.O., atropello y reacciones de los peatones`.

### Task 3: Integración en el juego (input, ciudad viva, gato)

**Files:**
- Modify: `src/world/city-life.ts`, `src/entities/player.ts`, `src/main.ts`, `src/ui/touch-controls.ts`, `src/ui/style.css`
- Test: `tests/e2e/travesuras.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `CityLife.punch(o: { x; z; facing }, combo: 1 | 2): string | null` (usa `pickTarget` sobre `peds` que no estén en `airborne`/`poof`, luego `peds.hit`).
  - `CityLife` pasa `halfLength/halfWidth/yaw` en `PedVehicle` y conecta `onIncident` a `npc_hit`/`npc_run_over` con `emit` del bus.
  - `Player.attack: AttackState`, `Player.stun: StunState`; en `update` con `stun.timer > 0` el input se ignora (sin moverse ni saltar) y se suma `stepStun`.
  - `main.ts`: a pie y sin aturdir, `stepAttack(player.attack, input.consumePressed('attack'), dt)`; al golpear llama `life.punch`. Manejando, se consume y descarta.
    Suscribe `player_hit` → `stunPlayer(player.stun, dirX, dirZ, RETALIATE.push, RETALIATE.stunTime)` si va a pie.
    Botón táctil `{ action: 'attack', label: '¡Poc!', className: 'btn-attack' }` en el grupo a pie. Pista de teclado suma `J: ¡poc!`.
  - `window.__ccc` suma `face(angle: number)`, `playerStunned(): boolean`, `punches(): number`, y `pedestrians()` incluye `reaction`.

- [ ] **Step 1: Write the failing e2e** — `tests/e2e/travesuras.spec.ts`:
  - `golpear a un peatón lo marea y queda registrado`: esperar peatones; tomar uno a pie, `teleport` el gato a 0,7 m de él y `face` hacia él; `keyboard.press('KeyJ')`;
    `expect.poll` de que algún incidente sea `npc_hit` y que ese peatón tenga `reaction` `dizzy` o `knocked`.
  - `golpear manejando no pega`: subir a un auto con `E`, pulsar `J` → ningún `npc_hit` nuevo.
- [ ] **Step 2:** `pnpm run test:e2e -- travesuras` → FAIL.
- [ ] **Step 3:** implementar la integración.
- [ ] **Step 4:** `pnpm run typecheck && pnpm test && pnpm run test:e2e` → PASS.
- [ ] **Step 5:** commit `H5: golpe del gato, atropellos y empujón en el juego`.

### Task 4: Efectos cozy y poses

**Files:**
- Create: `src/render/effects.ts`
- Modify: `src/render/pedestrian-renderer.ts`, `src/render/cat-model.ts` (o `main.ts`), `src/main.ts`

**Interfaces:**
- `class CozyEffects { root: THREE.Group; constructor(capacity = 48); word(text: 'poc' | 'bonk' | 'bump' | 'puff' | 'ay', x, y, z); stars(x, y, z, n?); dust(x, y, z); puff(x, y, z); update(dt: number); get active(): number }`
  — pools fijos; palabras como `Sprite` con `CanvasTexture` cacheada por palabra (tipografía redondeada, relleno crema y borde marrón de la paleta), suben y se desvanecen en ~0,8 s.
- `main.ts` conecta el bus: `npc_hit` → palabra (`detail`) + estrellitas; `npc_run_over` → `bump` + polvo; `npc_knocked` → polvo; `npc_poofed` → `puff`; `player_hit` → `ay` + estrellitas sobre el gato.
- Poses en `PedestrianRenderer`: `dizzy` balanceo + 3 pajaritos (nueva parte instanciada `birds`) girando sobre la cabeza; `knocked` acostado boca arriba (también pajaritos);
  `airborne` girando en el aire; `getup` transición de acostado a parado. Gato: durante `attack.swing` adelanta la raíz hasta 0,18 m y se aplasta un poco; aturdido, se tambalea.

- [ ] **Step 1:** implementar `CozyEffects` y las poses.
- [ ] **Step 2:** `pnpm run typecheck && pnpm test`.
- [ ] **Step 3:** verificar en el navegador (dev server): golpe, combo, atropello, *puff* y empujón; capturas; draw calls de peatones ≤ 12.
- [ ] **Step 4:** commit `H5: efectos cozy y poses de K.O.`.

### Task 5: Documentación y cierre

- [ ] Marcar las casillas de H5 en `ROADMAP.md` con un párrafo de **Resultado**; en `CLAUDE.md` §4 agregar la línea de H5 (archivos, controles `J`/¡Poc!, incidentes nuevos, ganchos `__ccc`).
- [ ] `pnpm run build` y `pnpm run test:e2e` en verde.
- [ ] Commit `H5: documentación`.

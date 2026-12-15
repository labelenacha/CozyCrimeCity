# H5 — Travesuras de contacto: diseño

Aprobado por el equipo el 15 dic 2026.

## Intención
Golpear y atropellar peatones tiene que verse gracioso y nunca violento: "caos adorable". El H5 además deja
preparados los eventos que usarán la búsqueda (H7) y la vida (H8).

## Objetivos
- Golpe del gato con combo de 2: "¡poc!" y luego "¡bonk!" (encadenado en ≤ 0,4 s), que empuja más fuerte.
  Arco corto al frente y solo afecta al peatón más cercano.
- Estados del peatón: `dizzy` (≈ 2 s, pajaritos) → `knocked` (≈ 3 s tirado) → `getup` → huye.
  Dos golpes seguidos o un atropello lo dejan K.O. Si le pegan estando K.O., desaparece en un *puff* y el spawner lo repone.
- Atropello: un vehículo a más de unos 3 m/s que toca a un peatón lo lanza en arco parabólico según la velocidad,
  con un rebote, polvo y K.O. A menor velocidad, empujón y mareo.
- Reacciones: los tímidos huyen; los chismosos emiten `police_called`; los valientes pueden devolver el golpe con un
  empujón al gato.
- Gato golpeado (todavía sin vida): empujón y ≈ 1 s mareado con estrellitas, sin control. El daño llega en H8.
- Efectos con pools: onomatopeyas (sprites de texto que suben y se desvanecen), estrellitas, polvo, pajaritos y *puff*.
- Incidentes nuevos en el bus: `npc_hit`, `npc_knocked`, `npc_run_over`, `police_called`, `player_hit`.

## Fuera del alcance
Vida y corazones (H8), la policía (H7), el clip `punch` de Blender (H9; ahora el golpe es procedural sobre el gato)
y la física de Rapier para los peatones.

## Lo que no puede pasar
Sangre, gore, cuerpos inmóviles para siempre, peatones trabados fuera de los senderos tras un K.O.

## Enfoques considerados
1. **Lógica pura en `src/systems/` con detección por distancia y arco parabólico calculado** (elegido): se testea con
   Vitest, encaja con los peatones actuales (ya cinemáticos y sin cuerpos de Rapier) y es barato en móvil.
2. Cuerpos dinámicos de Rapier para los peatones (ragdoll real): más "físico", pero caro con 30+ peatones,
   difícil de testear y fácil que queden en poses raras o atravesados.
3. Solo efectos visuales sin estado: rápido, pero no da la base de estados que necesitan H7 y H8.

## Decisiones de construcción
- `src/systems/combat.ts`: combo del jugador, consulta del objetivo en el arco y reglas de golpe (puro).
- `src/systems/pedestrians.ts`: estados nuevos de reacción (`dizzy`, `knocked`, `airborne`, `getup`, `poof`),
  atropello y devolución del golpe.
- Datos ajustables en `src/data/combat.ts` (tiempos, radios, fuerzas, umbral del atropello).
- Render: efectos en `src/render/effects.ts`; pose de K.O./vuelo/mareo en `pedestrian-renderer.ts`.
- Input: acción `attack` (`J`, botón de mando y botón táctil "¡Poc!").
- Ganchos de depuración en `window.__ccc` para Playwright.

## Queda a criterio del implementador
Valores finos de tiempos y fuerzas, la forma exacta de los efectos y el detalle de la pose procedural del golpe.

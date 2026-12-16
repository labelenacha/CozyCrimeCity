# H7 — ¡Te buscan!: diseño

Aprobado por el equipo el 15 dic 2026 (policía de perritos, castigo "comisaría y multa suave").

## Intención
Las travesuras del H5 y el H6 tienen que tener **una consecuencia que dé ganas de escapar, no miedo**. Hacer lío
delante de testigos sube un nivel de búsqueda de 1 a 5 (donitas); llegan perritos policía a pie y, desde el nivel 3,
en patrulla; si te atrapan te llevan a la comisaría con una multa suave. Escapar tiene que ser posible y divertido:
correr más que ellos, perderlos de vista o esconderse en un parque.

## Objetivos

### Nivel de búsqueda (lógica pura, `src/systems/wanted.ts`; datos en `src/data/wanted.ts`)
- **Puntos por delito**, en una tabla de datos: golpe (`npc_hit`) 1, disparo a un peatón (`npc_shot`) 1, robar un auto
  con conductor (`vehicle_stolen`) 2, atropello (`npc_run_over`) 3, *puff* (`npc_poofed`) 3. Si la víctima es un
  policía (peatón o patrulla), **+3** extra.
- **Umbrales** de nivel: 1, 4, 8, 14 y 22 puntos → niveles 1 a 5. Tope de puntos: 30.
- **Solo cuenta si alguien lo ve:** un civil que no sea la víctima, que no esté K.O./mareado, a ≤ 9 m del delito
  (`WITNESS.radius`), **o** un policía/patrulla a ≤ 10 m con línea de vista (rayo contra el mundo estático).
  Un delito sin testigos no suma nada.
- **`police_called`** (el chismoso que ya existe del H5) sube el nivel a 1 como mínimo.
- **Bajada:** si ningún policía ve al gatito durante **6 s**, las donitas parpadean ("te están buscando") y el nivel
  baja de a **uno cada 4 s** mientras siga sin ser visto; los puntos quedan en el umbral del nuevo nivel. Si un policía
  lo vuelve a ver, el contador se reinicia.
- **Esconderse:** a pie, quieto (< 0,3 m/s) dentro de una celda de **parque** (`T`): los relojes de bajada corren al
  **doble** y los policías solo lo ven a ≤ 3 m (está entre los arbustos).
- **Incidentes nuevos:** `wanted_changed` (`detail`: nivel nuevo) y `player_caught`.

### Policía (`src/systems/police.ts`, más cambios chicos en peatones y tráfico)
- **Perritos policía:** peatones con `role: 'police'` (especie perrito, pelaje azul marino, gorrita). No saludan, no
  conversan ni hacen de testigos civiles. Se les puede pegar, disparar y atropellar igual que a cualquiera (mareo,
  K.O., *puff*), pero eso suma puntos extra.
- **Dotación por nivel** (datos): nivel 1 → 1 a pie; 2 → 2; 3 → 2 a pie + 1 patrulla; 4 → 3 + 2; 5 → 4 + 3.
  Velocidad a pie 3,0 / 3,4 / 3,8 / 4,2 / 4,6 m/s (el gatito camina a 3,5 y corre a 7: **corriendo siempre se escapa**);
  patrulla con crucero 7 / 8 / 9 m/s desde el nivel 3.
- **Llegada:** aparecen en el anillo fuera de cámara (14–34 m, como el spawner del H4) y se reponen de a uno cada 0,5 s;
  un policía que hizo *puff* se repone recién a los 4 s.
- **Persecución a pie:** si ve al gatito, va hacia él; si lo perdió, va a la **última posición vista** y al llegar
  pasea por ahí. Camina por el grafo de senderos hasta el nodo más cercano al objetivo y los últimos 3 m en línea recta.
- **Atrapar a pie:** un policía en pie (no mareado ni K.O.) a ≤ 0,9 m del gatito a pie, sostenido **0,5 s** acumulados,
  lo atrapa.
- **Patrullas:** autos compactos con colores de policía y una barrita de luces rosa/celeste que titila, conducidos por
  un perrito. Usan el sistema de tráfico (carriles, cruces, adelantamientos) con un **objetivo de persecución**: en
  cada cruce eligen la salida que más los acerca al gatito (o a la última posición vista).
  - Si el gatito **maneja**, lo atrapan cuando una patrulla está a ≤ 5 m (centro a centro; detenida detrás de él queda a ~4,2 m) y el auto del gatito va a < 1,5 m/s
    durante 1,5 s (lo encerraron).
  - Si el gatito está **a pie** a ≤ 8 m de una patrulla, esta frena 3 s y **baja un perrito policía** a su lado
    (como mucho uno cada 8 s por patrulla; cuenta aparte de la dotación a pie).
  - Una patrulla se puede robar (sale el perrito enojado, como cualquier conductor) y eso suma los puntos extra.
- **Nivel 0:** los policías dejan de perseguir, pasean y se van del todo cuando quedan lejos (> 14 m) o fuera del
  anillo; las patrullas vuelven a ser tráfico normal hasta reciclarse.

### Atrapado (castigo "comisaría y multa suave")
- El gatito se queda quieto 1,2 s con un "¡alto!" y una nubecita; luego un *puff* y aparece frente a la **comisaría**.
  Si manejaba, se baja y el auto queda donde estaba.
- Nivel de búsqueda a 0; se van todos los policías y patrullas al instante.
- **Multa:** pierde el cañón de confeti (si lo tenía) y la reserva de munición vuelve a la inicial; el cargador del
  lanzaburbujas queda lleno.
- Cartel tipo pegatina 2,5 s: "¡Atrapado! Multa: …".
- **Comisaría:** una casa del mapa marcada en los datos (`station`, columna 5, fila 0, puerta hacia la calle de la
  fila 1), con paredes celestes y un letrero greybox con estrellita. La reaparición es en la vereda frente a la puerta.

### HUD y controles
- Cinco **donitas-pegatina** arriba al centro: llenas hasta el nivel, aparecen con un "pop" al subir y parpadean
  mientras te buscan sin verte. Ocultas en nivel 0.
- No hay controles nuevos.
- Ganchos `window.__ccc`: `wanted()` (nivel, puntos, visto, escondido, segundos sin ser visto), `police()` (policías
  a pie y patrullas con posición y estado), `setWanted(level)` y `caught()` (cuántas veces).

## Fuera del alcance
Bloqueos de calle y helicóptero-globo (el barrio de 48 m es muy chico; la escalada es más policías y más rápidos),
sirenas y sonido (H9), vida y daño de la policía al gatito (H8), modelos finales de policía y patrulla (H9),
minimapa con la policía (H8), garajes y callejones como escondites (no existen en el mapa).

## Lo que no puede pasar
Policías violentos (atrapan con un toque, nunca golpean ni disparan), quedar atrapado sin haber podido escapar
(corriendo siempre se les gana), policías trabados en paredes o persiguiendo para siempre a nivel 0, subir de nivel
sin que nadie haya visto nada, bajar del 60 FPS en móvil.

## Enfoques considerados
1. **Policías como peatones con un rol + patrullas como tráfico con objetivo** (elegido): heredan gratis el K.O.,
   las burbujas, los atropellos, el render con *instancing* y los carriles. `PoliceSystem` solo decide la dotación,
   los objetivos y quién atrapa. Todo sigue siendo lógica pura testeable con Vitest.
2. **Entidades de policía aparte:** más limpio en teoría, pero habría que duplicar todo el ciclo de K.O. del H5/H6,
   los blancos del golpe y los proyectiles, y otro renderer.
3. **Patrullas con física y dirección propia hacia el gatito:** persecuciones más "de película", pero chocan con los
   edificios, se trancan y son caras de afinar; los carriles ya resuelven navegar el barrio.

## Decidido por Claude (corregible)
Los números de la tabla de delitos, umbrales, tiempos y velocidades (todos en `src/data/wanted.ts`), la comisaría en
(5, 0), que los parques sean el escondite, y que la patrulla baje un perrito al gatito a pie.

## Para quien lo implemente
La forma exacta del camino del policía (nodos del grafo vs. recta), cómo se dibuja la gorrita (una malla más en
`PedestrianRenderer`) y la barrita de luces de la patrulla, siempre dentro del presupuesto de draw calls (~+4).

# Multijugador, hito 1 — diseño

**Objetivo.** Dos modalidades: «Un jugador» (sin cambios) y «Multijugador», contra un único servidor en Rust.
Se entra con un nombre y un personaje (por ahora solo el gato), se toman armas, se pelea y se comparten los autos.

**Fuera de este hito:** peatones, tráfico, policía y ganado en línea; máscaras, modo letal, ejecuciones y lanzar
armas (salvo la molotov) en línea; cuentas, chat, salas y alojamiento.

## Enfoques considerados
| Enfoque | A favor | En contra |
|---|---|---|
| **Servidor con reglas, cliente con movimiento (elegido)** | Responde al instante; reutiliza la física del juego | El servidor confía en parte de la posición |
| Toda la física en el servidor | Más difícil hacer trampa | Reescribir gato y autos en Rust, con predicción y corrección |
| Solo reenviar mensajes entre navegadores | Muy poco servidor | Cada uno ve un resultado distinto; trampa trivial |

## Reglas
- **El servidor decide:** cajitas, munición total, cadencia, balas, golpes, fuego, vida, muertes, reapariciones,
  quién maneja, vida de los autos y explosiones.
- **El cliente mueve** a su gato y el servidor rechaza saltos imposibles (`fix`, con época para ignorar lo atrasado).
- **Autos:** cada auto lo simula un solo cliente (`sim`): su conductor, el último que lo manejó o quien se acerca
  a chocarlo. Para los demás es un cuerpo cinemático que sigue al servidor. Sin `sim`, está quieto.
- A un conductor se lo puede bajar si el auto va a menos de 4 m/s.
- 100 de vida; al caer se reaparece a los 4 s con la pistola. Un auto que explota vuelve a su lugar a los 20 s.
- Mapa, armas y autos salen de `src/data`: un test exporta `server/world.json` y falla si quedó viejo.

## Protocolo
WebSocket con JSON, un mensaje por evento (`t` = tipo) y una foto (`snap`) 20 veces por segundo. El cliente dibuja
a los demás ~120 ms atrás, interpolando. Tipos: `server/src/game.rs` y `src/net/protocol.ts`.

## Orden de trabajo
1. Exportar datos → 2. reglas en Rust con tests → 3. red en Rust → 4. cliente y menú → 5. prueba con dos navegadores
→ 6. carga simulada → 7. documentación y CI.

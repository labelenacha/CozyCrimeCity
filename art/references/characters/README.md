# Referencias de personajes

Hojas de referencia 2D (generadas con Gemini) para modelar los animalitos en Blender.
Son **guía de estilo y proporciones**; el modelo 3D final es low-poly estilizado (ver CLAUDE.md §2).

| Archivo | Especie |
|---|---|
| `giraffe_sheet.webp` | Jirafa |
| `cat_sheet.webp` | Gato atigrado naranja |
| `capybara_sheet.webp` | Capibara |
| `duck_sheet.webp` | Patito |
| `pig_sheet.webp` | Cerdito |

## Disposición de cada hoja (1024×1024, fondo transparente)

| Fila | Contenido | Uso en el juego |
|---|---|---|
| 1 | Vista frontal, poses de reposo | `idle` |
| 2 | Vista frontal / 3/4 caminando | `walk` (frente) |
| 3 | Vista lateral caminando | `walk` / `run` (perfil) |
| 4 | Vista trasera | espalda para modelado |
| 5 | Poses especiales: sentado, durmiendo, comiendo, feliz/saltando | `idle` variantes, `knocked` (dormido con "zZ"), `jump` |

## Rasgos comunes a respetar
- Contorno marrón oscuro, colores cálidos y planos, mejillas rosadas.
- Cabeza grande y cuerpo pequeño (chibi), ojos negros brillantes.
- Expresiones suaves: ojos cerrados en arco cuando están felices.

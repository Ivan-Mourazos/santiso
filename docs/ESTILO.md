# Guía de estilo — app del club

Es la *forma* de un estilo, no una pantalla que copiar: la app del club tiene
sus propias pantallas, su color y su contenido.

## La idea en una frase
Limpio y tranquilo: fondos lisos, paneles blancos (o carbón en oscuro) sin
borde y muy redondeados, botones en píldora, un solo color de marca para lo
importante y el resto en grises. Nada brilla, nada se mueve sin motivo.

## Colores (solo con variables, nunca colores sueltos)
| Token | Claro | Oscuro |
|---|---|---|
| --bg fondo | #f4f4f5 liso | #000 liso |
| --surface paneles y filas | #ffffff | #18181b |
| --relleno botones secundarios, chips | #e9e9ec | #2a2a2e |
| --relleno-encima hover | #dedee3 | #34343a |
| --text / --text-muted | #18181b / #52525b | #fafafa / #a1a1aa |

- Color de marca: el del club (escala 50–950). El 400 para el botón principal
  y el foco; el 800 (claro) y el 300 (oscuro) para texto de marca.
- Otros colores solo si significan algo: estado (verde ok, ámbar pendiente,
  rojo problema), equipo, categoría... Nunca de adorno.
- Tema claro y oscuro desde el principio. Contraste AA en los dos.

## Superficies
- Paneles y tarjetas: radio 24 px, sin borde, sombra muy suave.
  Claro: 0 1px 2px rgba(0,0,0,.04), 0 10px 30px -14px rgba(0,0,0,.12).
  Oscuro: sin sombra, contorno 0 0 0 1px rgba(255,255,255,.06).
- Nada de cajas dentro de cajas: dentro de un panel, líneas finas o espacio.
- Sin degradados, texturas, brillos ni sombras interiores.

## Botones, campos y pestañas
- Botones en píldora (radio 999 px), sin borde. Principal macizo en color de
  marca con texto oscuro; secundarios grises. Al pulsar, scale(.97).
- Campos: fondo --surface, radio 14 px, sombra mínima; foco con anillo de
  2 px del color de marca, siempre visible con teclado.
- Pestañas/filtros: carril gris ajustado al contenido y la opción elegida como
  píldora blanca (más clara que el carril en oscuro) que se desliza.

## Letra y datos
- Fuente Geist (sans) y Geist Mono para cifras y códigos.
- Escala pequeña y densa: 11–13 px en listas, 14 px para el nombre principal.
- Números con tabular-nums, alineados a la derecha.
- Jerarquía por peso y tamaño, no por colores: lo principal en semibold, lo
  secundario más pequeño y en --text-muted.

## Listas y filas
- Cada elemento es una fila-tarjeta que se despliega en el sitio; una abierta
  a la vez.
- Lo que se lee junto va junto; el hueco sobrante, al final, antes de la cifra.
- Dato vacío = «—», no «0». Botones con «0» sobran.
- Si una tabla se lee mejor que tarjetas repetidas, tabla.

## Móvil y PC
- Primero móvil, luego ampliar. Mismo estilo; cambia la disposición.
- Móvil: una columna, toques de 44 px mínimo, navegación inferior simple,
  pestañas con scroll horizontal.
- PC: contenido centrado con ancho máximo (~1400–1800 px), container queries.

## Movimiento
- Solo el que explica un cambio (píldora, abrir/cerrar), 150–250 ms.
- Siempre respetar prefers-reduced-motion.

## Cómo trabajar
- Antes de cada pantalla, plan corto: quién la usa, acción principal, qué dato
  ve primero.
- Bordes, chips, iconos solo si distinguen algo. Nada de adornos ni
  animaciones gratuitas.
- Textos largos a menos de ~80 caracteres por línea.
- Errores que dicen qué pasó y qué hacer, en lenguaje normal.
- Comprobar con capturas en claro y oscuro, en móvil (390 px) y PC (1280 y
  1600 px).

# Guía de estilo — app del club

Es la *forma* de un estilo, no una pantalla que copiar: la app del club tiene
sus propias pantallas, su color y su contenido. Estilo «F · C media» (aprobado
por Iván el 03/12/2026): las piezas de Radix Themes con densidad media.

## La idea en una frase
Ordenado y tranquilo, con bastante información en poco espacio: fondos lisos,
paneles blancos (o carbón en oscuro) con una línea fina, esquinas pequeñas,
un solo color de marca para lo importante y el resto en grises. Nada brilla,
nada se mueve sin motivo.

## Colores (solo con variables, nunca colores sueltos)
| Token | Claro | Oscuro |
|---|---|---|
| --bg fondo | #f4f4f5 liso | #000 liso |
| --surface paneles y filas | #ffffff | #18181b |
| --relleno botones secundarios, chips | #e9e9ec | #2a2a2e |
| --relleno-encima hover | #dedee3 | #34343a |
| --linea líneas y contornos | #e1e1e5 | #2c2c31 |
| --text / --text-muted | #18181b / #52525b | #fafafa / #a1a1aa |
| --aviso-fondo / --aviso-texto | #fff8d6 / #7a4f00 | #2b2205 / #f5d24b |

- Color de marca (decisión de Iván, 30/11/2026): verde en el tema claro y
  amarillo en el oscuro. El 400 para el botón principal y el foco; el 800
  (claro) y el 300 (oscuro) para texto de marca; `--marca-suave` para fondos.
- Otros colores solo si significan algo: estado (verde ok, ámbar pendiente,
  rojo problema), línea del jugador (POR, DEF, MED, DEL), G/E/P. Nunca de adorno.
- El aviso de tarea pendiente va en ámbar suave en los dos temas.
- Tema claro y oscuro desde el principio. Contraste AA en los dos.

## Superficies
- Paneles y tarjetas: radio 10 px, sin sombra; contorno de 1 px
  (`--sombra-panel`, que es una línea, no un difuminado).
- Cabecera de panel de 44–48 px con su línea debajo; dentro, relleno de 12–16 px.
- Nada de cajas dentro de cajas: dentro de un panel, líneas finas o espacio.
- Sin degradados, texturas, brillos, cristal ni sombras interiores.

## Botones, campos y pestañas
- Botones de 44 px de alto (los pequeños, 40 px), radio 8 px, sin borde. Es
  la medida real: lo que se toca es lo que se ve. Principal macizo en color de
  marca; secundarios grises. Al pulsar, scale(.97).
- Campos: fondo --surface, radio 8 px; foco con anillo de 2 px del color de
  marca, siempre visible con teclado.
- Pestañas y filtros: carril gris con radio 10 px y la opción elegida en un
  rectángulo blanco (más claro que el carril en oscuro) de radio 8 px.
- Menú inferior del móvil: fondo de panel con su línea arriba; la pestaña
  encendida lleva el icono en una pastilla de marca suave y el texto en color
  normal; las demás, en gris.

## Letra y datos
- Fuente Geist (sans) y Geist Mono para cifras, dorsales, horas y códigos.
- Letra base de 14 px; 12–13 px para lo secundario; títulos de pantalla de 20–24 px.
- Números con tabular-nums, alineados a la derecha.
- Jerarquía por peso y tamaño, no por colores: lo principal en semibold, lo
  secundario más pequeño y en --text-muted.

## Listas y tablas
- Si se lee mejor como tabla, tabla de verdad (Plantilla, clasificación):
  filas de 44–48 px, cabecera de 36 px en gris pequeño, línea fina entre filas.
- En 360 px ninguna tabla se desplaza de lado: las columnas que no caben se
  quitan en móvil (clase `amplia`) y el detalle va debajo del nombre.
- Toda la fila (o la ficha) se puede tocar y lleva a su detalle.
- Dato vacío = «—», no «0». Botones con «0» sobran.

## Móvil y PC
- Primero móvil, luego ampliar. Mismo estilo; cambia la disposición.
- Móvil: una columna, toques de 44 px mínimo, navegación inferior simple,
  pestañas con scroll horizontal.
- PC: contenido centrado con ancho máximo (~1400–1800 px), container queries.

## Movimiento
- Solo el que explica un cambio (pestaña, abrir/cerrar, cambio de pantalla),
  150–250 ms. Ninguna animación decorativa.
- Siempre respetar prefers-reduced-motion.

## Cómo trabajar
- Antes de cada pantalla, plan corto: quién la usa, acción principal, qué dato
  ve primero. Si sobra un dato, fuera (Inicio solo lleva aviso, ficha del
  próximo partido y último resultado).
- Bordes, chips, iconos solo si distinguen algo. Nada de adornos.
- Textos largos a menos de ~80 caracteres por línea.
- Errores que dicen qué pasó y qué hacer, en lenguaje normal.
- Comprobar con capturas en claro y oscuro, en móvil (360 y 390 px) y PC (1280
  y 1600 px).

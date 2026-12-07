# Guía de estilo — app del club

Es la *forma* de un estilo, no una pantalla que copiar: la app del club tiene
sus propias pantallas, su color y su contenido. Estilo «G con las animaciones
de I» (aprobado por Iván el 04/12/2026): la F (piezas de Radix Themes con
densidad media) con el acabado de G (inspirado en Linear) y cuatro
microanimaciones con CSS. Revisión «Compacta» del 07/12/2026 (aprobada por
Iván tras ver todas las pantallas): campos visibles, jerarquía por contraste
y no por tamaño, y un único selector en cápsula como los de iOS.

## La idea en una frase
Ordenado y tranquilo, con bastante información en poco espacio: fondo casi
negro (o gris muy claro) con un degradado muy leve arriba, paneles un punto
por encima con una línea fina semitransparente, esquinas pequeñas (botones y
selectores en cápsula), un solo
color de marca para lo importante y el resto en grises. Solo brilla el borde
de lo que se toca, y solo se mueven las cuatro cosas de «Movimiento».

## Colores (solo con variables, nunca colores sueltos)
| Token | Claro | Oscuro |
|---|---|---|
| --bg fondo | #f2f2f4 | #08090a |
| --halo-fondo degradado de arriba | verde al 7 % | amarillo al 7 % |
| --surface paneles y filas (opacos) | #ffffff | #131417 |
| --relleno chips y rellenos | #e9e9ed | #1f2024 |
| --relleno-encima hover | #dedee3 | #2a2b30 |
| --linea líneas y contornos | negro al 10 % | blanco al 9 % |
| --linea-fuerte contorno de botones secundarios | negro al 16 % | blanco al 16 % |
| --campo-fondo / --campo-contorno campos | #fbfbfc / negro al 16 % | #0b0c0e / blanco al 13 % |
| --seg-carril carril de los selectores | gris 118 al 12 % | gris 118 al 24 % |
| --pildora / --pildora-sombra opción elegida | #ffffff | #636366 |
| --text / --text-muted | #0f1011 / #5c6067 | #f7f8f8 / #959ba5 |
| --fondo-translucido cabecera y barra | #f2f2f4 al 92 % | #08090a al 92 % |
| --aviso-fondo / --aviso-texto | #fff8d6 / #7a4f00 | #2b2205 / #f5d24b |

- Color de marca (decisión de Iván, 30/11/2026): verde en el tema claro y
  amarillo en el oscuro. El 400 para el botón principal y el foco; el 800
  (claro) y el 300 (oscuro) para texto de marca; `--marca-suave` para fondos.
- Otros colores solo si significan algo: estado (verde ok, ámbar pendiente,
  rojo problema), línea del jugador (POR, DEF, MED, DEL), G/E/P. Nunca de adorno.
- Los avisos de algo pendiente van en ámbar suave en los dos temas. En
  Inicio no hay franja de aviso (decisión de Iván, 05/12/2026): el botón de
  la ficha ya dice qué falta («Hacer la convocatoria», «Hacer el once inicial»).
- Tema claro y oscuro desde el principio. Contraste AA en los dos: texto a
  4,5:1 como mínimo (3:1 el grande). Lo translúcido se mide en el peor caso,
  con blanco y con negro debajo.

## Superficies
- Paneles y tarjetas: radio 10 px, opacos; contorno de 1 px semitransparente
  y un reflejo de 1 px en el borde de arriba (`--sombra-panel`).
- Brillo: al pasar el ratón o tocar, el borde de arriba del panel (o del botón
  secundario) se ilumina un poco con el color de marca. Lo hace solo quien use
  `--sombra-panel` / `--ui-panel-shadow`: no hay que añadir nada por pantalla.
- Cabecera y menú inferior del móvil translúcidos, con lo de debajo
  desenfocado (`--fondo-translucido` y `backdrop-filter`).
- Cabecera de panel de 44–48 px con su línea debajo; dentro, relleno de 12–16 px.
- Nada de cajas dentro de cajas: dentro de un panel, líneas finas o espacio.
- En el móvil, las listas y tablas largas (Plantilla, Clasificación,
  Convocatoria) van sin caja: directas sobre el fondo, con sus líneas finas.
  Así empieza antes el contenido.
- Ningún degradado ni brillo más que el del fondo y el del borde de arriba.
  Sin texturas ni sombras difuminadas.

## Botones, campos y pestañas
- Botones de 44 px de alto (los pequeños, 40 px), en cápsula, sin borde. Es
  la medida real: lo que se toca es lo que se ve. Principal macizo en color de
  marca; secundarios sin relleno, solo con su contorno de 1 px
  (`--linea-fuerte`), para no competir con el principal. Al pulsar, se hunden
  (ver «Movimiento»).
- Campos: fondo `--campo-fondo` (un punto más hundido que el panel) con
  contorno de 1 px visible (`--campo-contorno`), radio 8 px; foco con anillo de
  2 px del color de marca, siempre visible con teclado. Las pantallas no
  cambian el aspecto de sus campos: todos son iguales.
- Desplegables (`Select`): se eligen, no se escriben, así que van como botón en
  cápsula con relleno `--relleno`, texto en 600 y flecha dibujada (nunca un
  carácter como «⌄» o «›», que se descuadran). Con el dedo no llevan anillo de
  foco al tocarlos. La lista que se abre es la del sistema.
- Competición por defecto: estrella junto al selector de Competición (solo el
  administrador). Es la primera por orden; la que abre Partidos,
  Clasificación, Goleadores, Calendario y Carteles.
- Etiquetas de campo en gris (`--text-muted`) y peso 500: lo importante es el
  valor, no la etiqueta.
- Selectores (decisión de Iván, 07/12/2026): **uno solo para todo** —
  pestañas de sección, Senior/Veteranos, Multas/Bote/Normas, filtros y orden—,
  en cápsula como los de iOS: carril `--seg-carril` de 48 px y la opción
  elegida en una pastilla `--pildora` de 44 px (lo que se toca) con `--pildora-sombra`. Todas
  las opciones en color de texto normal (peso 500); la elegida, en 600 (con su
  ancho reservado, `data-texto`, para que nada se mueva). Si no caben, se
  desplazan de lado; la elegida queda entera a la vista.
- Al cambiar, la píldora se desliza por debajo del texto en 340 ms con frenada
  suave (`usePildora`), y sale al tocar, sin esperar a la pantalla nueva.
- Avisos de una línea: la marca con mayúscula («⚑ Apercibido 4/5»); la
  explicación larga, como texto de ayuda. Nada de frases que partan en dos.
- Acciones de cabecera de tarjeta (Editar, Poner baja): secundarias y
  pequeñas; Editar, como lápiz redondo en la esquina.
- Nada de buscadores de personas en las listas (Plantilla, Veteranos, Multas,
  Técnicos, Directiva): son cortas y se ven enteras. Sí en «Nueva multa» para
  elegir a quién.
- Menú inferior del móvil: translúcido con su línea arriba; la pestaña
  encendida lleva el icono en una pastilla de marca suave (que se desliza al
  cambiar) y el texto en color normal; las demás, en gris.

## Letra y datos
- Fuente Geist (sans) y Geist Mono para cifras, dorsales, horas y códigos.
- Letra base de 14 px; 12–13 px para lo secundario; títulos de pantalla de 20–24 px.
- Jerarquía por contraste, no por tamaño (decisión de Iván, 06/12/2026): nada
  de títulos ni cifras grandes que obliguen a bajar para ver el contenido.
- Rótulos pequeños de sección («NO DISPONIBLES», «CARTEL», los días en
  Partidos): 11 px, mayúsculas espaciadas y en gris; así no se confunden con
  las etiquetas de los campos.
- Números con tabular-nums, alineados a la derecha.
- Jerarquía por peso y gris, no por colores: títulos y lo principal en
  semibold (600, nunca 700–800), el texto normal en 400–500, lo secundario más
  pequeño y en --text-muted.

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
Solo con CSS (sin librerías) y todo dentro de
`@media (prefers-reduced-motion: no-preference)`: con «reducir movimiento»
la app queda quieta y en su estado final. Los cambios de color sí se quedan.
Además del paso entre pantallas, hay **cuatro animaciones permitidas**; no se
añaden otras sin hablarlo:

1. **Indicador que se desliza**: la pastilla de la pestaña o del filtro
   elegido va de la opción vieja a la nueva. Pestañas y filtros, con las
   transiciones de vista (`indicador-subnav`, ~180 ms); menú inferior, con
   anclaje CSS (`position-anchor`) y un rebote suave (~420 ms). Sin soporte,
   salta.
2. **Marcador que cuenta**: en la ficha de partido, cada cifra sube desde 0
   (0,9–1,1 s, `@property` y un contador). La cifra real sigue en el texto.
3. **Paneles que entran**: al aparecer una pantalla o un panel, fundido y
   8 px de desplazamiento, uno tras otro (40 ms entre ellos, como mucho 5).
   Con `@starting-style`.
4. **Respuesta al tocar**: botones al 97 %, filas al 98,5 %, mientras se
   pulsan. Sin rebote.

## Cómo trabajar
- Antes de cada pantalla, plan corto: quién la usa, acción principal, qué dato
  ve primero. Si sobra un dato, fuera (Inicio solo lleva la ficha del próximo
  partido con su botón y el último resultado).
- Bordes, chips, iconos solo si distinguen algo. Nada de adornos.
- Textos largos a menos de ~80 caracteres por línea.
- Errores que dicen qué pasó y qué hacer, en lenguaje normal.
- Comprobar con capturas en claro y oscuro, en móvil (360 y 390 px) y PC (1280
  y 1600 px).

# Mapa de la app (Studio)

Inventario de todas las pantallas, agrupadas como la barra de abajo del móvil (Inicio · Liga ·
Equipo · Carteles · Más). Cada pantalla tiene un código (`L2`, `E3.1`…) para referirse a ella en
otras conversaciones. Columna **Decisión**: mantener / compactar / fusionar con… / eliminar /
pendiente. Se rellena al repasar cada parte.

Hecho el 15/11/2026 a partir del código (`lib/navigation/contexto.ts`, `menu.ts`,
`components/admin/**`). Rutas: `/admin/<sección>`.

## I · Inicio

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| I1 | Inicio | `inicio` | Solo el partido de cada equipo (cruce, puesto en la tabla); tocarlo abre su detalle en L1 | **hecho 15/11**: tarjeta compacta (idea C), sin pasos ni tareas |

## L · Liga

Subnavegación arriba: Partidos · Clasificación · Goleadores · Estadísticas · Archivo.

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| L1 | Partidos | `partidos` | Competición, jornada ‹ ›, lista de la jornada con el nuestro el primero | **hecho 15/11**: sin mesa ni pasos |
| L1.1 | Mesa del partido | — | (Siguiente tarea, sanciones, «Más tareas», Directo) | **eliminada de L1 15/11**; solo queda en O4 |
| L1.2 | Fotos del partido | — | (Galería del partido) | **eliminada 16/11**: fuera de L1.3 y de los carteles; en los carteles quedaba «Subir foto de fondo», **retirada 02/12** |
| L1.3 | Detalle de partido | diálogo | Equipos (a su ficha), día·hora·campo, árbitro, Directo, Traer acta (si falta), carteles en una línea, goles y tarjetas por separado | **hecho 15/11**: sin corregir/meter acta a mano (manda la federación) |
| L2 | Clasificación | `clasificacion` | Tabla de la competición | **hecho 18/11**: aviso de la federación solo si no cuadra; botón «Zonas» directo |
| L2.1 | Ficha rápida de equipo | diálogo | Resumen del equipo, enlace a O2 | **se queda 18/11** (con los 5 goleadores del rival) |
| L2.2 | Opciones / Zonas | diálogos | Zonas de ascenso/descenso; actualizar con la federación (admin) | **18/11**: fuera la hoja de opciones; «Actualizar» solo en Federación |
| L3 | Goleadores | `liga` | Pestañas Avisos · Goleadores · Tarjetas; traer jornadas que faltan | **hecho 18/11**: fuera «Traer ahora» y problemas (en Federación); abre en Goleadores; ciclo de amarillas solo admin |
| L4 | Estadísticas | `estadisticas` | Tabla de jugadores con buscador, filtros y orden | **se queda 18/11**: ya compacta; «Ordenar por» sigue porque en móvil hay columnas ocultas |
| L4.1 | Ficha rápida de jugador | diálogo | Resumen del jugador, enlace a O1 | |
| L5 | Archivo | `archivo` | Temporadas pasadas: clasificaciones finales y partidos | **hecho 18/11**: fuera «Traer los partidos» (se piden en Federación); la tabla ya cabía a 360 px |

## E · Equipo

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| E1 | Convocatoria | `convocatoria` | Marcar quién va, avisos de sanción, cartel de convocatoria | **hecho 16/11**: un solo botón «Guardar y pasar al once», no convocados apagados, sin casilla de logos. **03/12**: cartel en vivo sin guardado propio, Vestuario (WhatsApp) / Pública (Instagram, sin quedada ni nota), 4:5 y 9:16 |
| E2 | Once inicial | `alineacion` | Campo con huecos, banquillo, cartel del once | **hecho 16/11**: el campo es la pantalla (sin lista ni sanciones repetidas); capitán desde el hueco. **03/12**: cartel en vivo sin guardado propio, 9:16 y 4:5, «Faltan N titulares» sin bloquear |
| E2.1 | Elegir jugador del hueco | hoja | Entra / cambiar de sitio / quitar del campo / hacer capitán | **hecho 16/11** |
| E3 | Jugadores | `jugadores` | Plantilla de la temporada, buscador, plantilla frente a actas | **hecho 17/11**: «+ Jugador» compacto, flecha en el aviso de actas, números en letra gruesa |
| E3.1 | Editor de jugador | diálogo | Nombre, apodo, dorsal, posición, foto, historial | |
| E3.2 | Añadir de temporada anterior | diálogo | Traer jugadores del año pasado | |
| E3.3 | Ficha rápida de jugador | diálogo | La misma que L4.1 | **hecho 17/11**: sin recuadro de federación repetido, plurales, iniciales sin foto |
| E4 | Cuerpo técnico | `tecnicos` | Lista, editor, añadir de temporada | |

## C · Carteles (solo admin)

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| C0 | Catálogo | `carteles` | Lista de carteles por grupos || **se queda 18/11**: la Lotaría ya va la última de su grupo. **02/12**: «Convocatoria · Senior» y «Once · Senior»; desde Veteranos no salen |
| C1 | Resultado e O Noso 11 | `carteles?plantilla=despues` | Resultado arriba (equipos → su ficha, ✎ cambiar partido) y dos desplegables: Carteles (vistas, descargar uno o los 2, once, texto) y Eventos | **hecho 15/11**: eventos en una línea con hoja para editar; fuera «Logos y patrocinadores» en todos los carteles. **03/12**: carrusel en vivo, sin guardado por partido («Preparar carrusel»); `carteles_partido` queda inactiva |
| C2 | Cartel de partido | `?plantilla=partido` | Día, hora y campo || **retirado 02/12**: lo cubre el carrusel de C3 (una lámina por partido); el enlace abre Próximos |
| C3 | Próximos partidos | `?plantilla=proximos` | Agenda del finde || **hecho 18/11**: se rellena solo al abrir si está vacío; fuera «Rellenar…» y «Ayuda para rellenar». **02/12**: formato 4:5 · 9:16 arriba; vista previa deslizable de portada y láminas; compartir el carrusel o una imagen suelta; subir, bajar y quitar partidos; «por confirmar» sin hora o campo |
| C4 | Clasificación | `?plantilla=clasificacion` | Cartel de la tabla || **hecho 18/11**: Senior/Veteranos en dos botones; fuera «Modo de datos» y «Previsualización de datos»; «Hacerla a mano» al pie; ya no sale el «non cabe» falso en el móvil. **03/12**: también 9:16; la leyenda de zonas ya no toca a los patrocinadores |
| C5 | Fichaje | `?plantilla=fichaxe` | Altas y renovaciones || **hecho 18/11**: «Escudo pequeño arriba» a Más opciones; rótulo «En grande». **03/12**: también 9:16; sin foto, fondo del club con el eco del escudo en gris (sin teñir) |
| C6 | Comunicado | `?plantilla=comunicado` | Aviso del club || **hecho 18/11**: fecha de hoy por defecto. **03/12**: también 9:16, con la cabecera común |
| C7 | Celebración | `?plantilla=multiusos&tema=celebracion` | Títulos y fiestas || **hecho 18/11**: Senior/Veteranos en dos botones. **03/12**: solo celebraciones; los temas parte médico, fichaje y comunicado se retiraron y sus enlaces abren C6 (con su tipo) o C5; también 9:16 |
| C8 | Lotaría | `?plantilla=loteria` | Nadal e Neno || **se queda 18/11**: solo los nombres de botón comunes. **03/12**: también 9:16, con la cabecera común |
| C9 | Restos sin menú | `?plantilla=resumo` / `cronoloxia` / `noso11` | Plantillas viejas, solo por dirección | **retirado 03/12**: sus enlaces abren C1; fuera las plantillas «resultado», «once» y «alineación» del motor |

Todas comparten: formulario + vista previa + formato (4:5 / 9:16) + texto para Instagram. Desde el 03/12 todos los carteles llevan la misma cabecera (título grande en amarillo, subtítulo con categoría, xornada y competición, y logos institucionales o el escudo arriba a la derecha) y el mismo fondo de luces redondas fundidas, sin franjas ni diagonales.

## M · Más

### Federación

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| M1 | Importar | — | (Subir capturas: acta o jornada) | **eliminada 15/11** (redirige a M2) |
| M1.1 | Acta individual | — | (Revisar datos, titulares, suplentes, eventos) | **eliminada 15/11**: manda la federación |
| M1.2 | Actas en lote | — | (Varias actas de una vez) | **eliminada 15/11** |
| M1.3 | Jornada desde foto | — | (Lectura con IA) | **eliminada 15/11** |
| M1.4 | Calendario completo (PDF) | — | (Subir PDF) | **eliminada 15/11**: el calendario se trae en M2 |
| M2 | Federación (admin) | `federacion` | «Escudos para revisar»; «Volver a traer» datos de competición; jornadas, temporadas pasadas y enlaces | **hecho 15/11** |
| M3 | Amistosos y torneos | `calendario` | Crear y editar partidos que no están en futgal.es (antes «Calendario»); sin traer horarios | **hecho 15/11**: renombrada |

### Vestuario

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| M4 | Adestramentos | `adestramentos` | Entrenos y cuadrante de asistencia (crea multas solas) || **hecho 18/11**: «7 van · 11 tarde · 8 faltan»; «Copiar» solo dentro del entreno; Senior/Veteranos en la cabecera |
| M5 | Multas | `multas` | Multas · Resumen · Normas; nueva multa || **hecho 18/11**: pendientes agrupadas por persona (21 filas, no 60) con «Cobrar todo»; fuera el filtro de persona |
| M6 | Directiva | `directiva` | Lista y editor (mismo componente que E4) || **hecho 18/11**: la fila abre el editor; «Quitar» dentro |

### Club y ajustes

| Código | Pantalla | Ruta | Qué se hace | Decisión |
|---|---|---|---|---|
| M7 | Equipos | `equipos` | Competiciones, equipos, enlazar con la federación, escudos || **hecho 18/11**: la fila abre el editor; «Quitar» y «Eliminar» dentro; en móvil añadir y crear equipo bajo «Más opciones» |
| M8 | Patrocinadores y logos | `patrocinadores` | Catálogo de logos y orden de la barra del cartel || **hecho 18/11**: el nombre abre el editor; «Eliminar» dentro |
| M9 | Temporadas (admin) | `temporadas` | Lista y nueva temporada || **se queda 18/11** |
| M10 | Ajustes gráficos (admin) | `ajustes-graficos` | Logos de Xunta y RFGF || **se queda 18/11** |
| M11 | Usuarios (admin) | `usuarios` | Altas, rol, cambiar contraseña || **hecho 18/11**: «Nuevo usuario» plegado tras «Añadir usuario» |
| M12 | Mi cuenta | `cuenta` | Mi contraseña, cerrar sesión || **se queda 18/11** |

## O · Pantallas sin entrada en el menú

| Código | Pantalla | Ruta | Desde dónde se llega | Decisión |
|---|---|---|---|---|
| O1 | Ficha de jugador | `jugador?id=` | Ficha rápida (L4.1 / E3.3); «Traer cifras de esta temporada» (admin) || **se queda 18/11** |
| O2 | Ficha de equipo | `equipo?id=` | L1.3, L2.1, «Otros equipos» de O1 || **hecho 18/11**: partidos contra el Santiso (3) y sus jugadores (5) recortados con «Ver todos» |
| O3 | Directo (libreta) | `directo?partido=` | L1.1, L1.3 || **se queda 18/11**; abajo se enciende «Liga», no «Más» |
| O4 | Jornada | — | (Mesa del partido con pasos) | **eliminada 15/11** (redirige a Inicio) |

Fuera del panel: `/entrar` (login) y `/render/cartel` (interna, para hacer los PNG).

## Solapes a decidir

1. **Traer de la federación**: todo en M2 «Volver a traer»; atajos en L1.3 (acta si falta),
   O1 (cifras del jugador) y L2.2 (clasificación).
2. **Temporadas pasadas**: L5 (ver) y M2 (traer).
3. **Fichas dobles**: jugador (L4.1/E3.3 diálogo + O1 pantalla) y equipo (L2.1 y L1.3
   diálogos + O2 pantalla).
4. **Mesa del partido**: eliminada el 15/11 (I1, L1 y O4).
5. **Carteles de resultado**: C1 (carrusel) y los viejos de C9.
6. **Importar** (M1–M1.4): eliminado el 15/11.
7. **Multas** las crea M4 y se gestionan en M5.
8. **Logos** repartidos: M8 (patrocinadores), M10 (institucionales), M7 (escudos).
9. **E4 y M6** son el mismo componente con otro filtro.

## Orden propuesto para repasar

1. I1 Inicio · 2. C1 Resultado · 3. L1 Partidos · 4. E1–E2 Convocatoria y Once ·
5. E3 Jugadores · 6. resto de Liga · 7. resto de Carteles · 8. Más (Federación, Vestuario,
Ajustes) · 9. ocultas y solapes.

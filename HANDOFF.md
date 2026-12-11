# HANDOFF — Ruleta CSD

**Estado (2026-12-11, día del evento): TODO DESPLEGADO en producción (rondas 3–5d; último commit en `main`). Lista REAL de 84 invitados cargada (categorías A–F). Faltan premios para E y F y el rebalanceo; ver «Ronda 5c–5d» al final.** (El texto de abajo es histórico de rondas anteriores.)
Producción se despliega a mano (`npx vercel@latest deploy --prod --yes`); el push a GitHub NO dispara deploy (`vercel git connect` lo activaría).

## Pendiente de Xaviel
1. (Hecho) `ANTHROPIC_API_KEY` ya está en los secretos de `csd-core` y es la misma clave que usa SGC (comprobado por huella); la lectura de fotos se probó (6/6 nombres).
2. Prueba a mano lo de "NO verificado". El sorteo activo ("Fiesta de Test X") quedó sin resultados vigentes y con la ruleta bloqueada.
3. Opcional: conectar git → Vercel para que cada push despliegue solo.

## Ronda 3
Motor por números (número → categoría → premio) · catálogo de artículos · tira de números · "No estaba presente" · rifa de respaldo ·
inventario con cobertura y exportaciones (Excel/PDF/Word) · pantalla **Números** con asignación por rangos. Diseño en
`docs/ARQUITECTURA.md` (sección "Ronda 3"), operación en `docs/OPERACION.md`, migraciones en `docs/SUPABASE.md` §8.

- SQL: `sql/20261209_08_numeros.sql` … `_13_stock.sql` (aditivas, repetibles; `npm run test:sql` las ejecuta dos veces en PGlite).
- Frontend nuevo: `shared/ui/tira-numeros` (+ `shared/utils/tira-math.ts`), `core/data/{numeros,stock,articulos}.service.ts`,
  `features/admin/{numeros,inventario,respaldo}`, `features/admin/inventario/exportar/*`, `shared/utils/{rangos,numeros,moneda}.ts`.
- `RuletaWheel` sigue en el repo, sin usar. La preselección (pantalla, servicio, tabla, `fijar_preseleccion`) sigue en el repo marcada
  DEPRECATED, sin ruta ni menú (`/admin/preseleccion` redirige a Números). El selector "R" de la presentación se eliminó.

## Verificado (ronda 3)
- `npm run build` (producción) OK. `npm test`: 118 pruebas unitarias + 14 de SQL, todas OK (tira, rangos, números, exportaciones,
  refresco, giro; SQL: idempotencia y backfill, pozo, `girar_numero`, `marcar_ausente`, respaldo, renumerar/mover/asignar, stock/cobertura,
  permisos de `anon`).
- Producción (comprobado desde fuera): sitio 200; `anon` NO lee `participantes`/`articulos`/stock; `numeros_en_juego` devuelve solo números;
  `resultados_publicos(sorteo, 100)` responde; los 24 participantes quedaron numerados 1–24 y los premios enlazados al catálogo (4 artículos).
- Bundle: `main` 572.4 → 573.7 kB; `vista-publica` 18.2 → 14.5 kB; `presentacion` 21.5 → 14.7 kB. exceljs/jspdf/docx solo en chunks lazy.

## Probado en producción (2026-12-09, con datos de prueba ya revertidos)
- BD real (transacción con rollback): 3 giros como `anon` (premio siempre de la categoría del ganador), `marcar_ausente` (unidad vuelve al stock),
  `girar_numero` se niega en modo respaldo, `rifa_respaldo` (`es_respaldo`), `reiniciar_sorteo` (motivos `ausente`/`reinicio`).
- Navegador real: pública (tira, "Quedan 24 de 24", giro real con tarjeta Nº·nombre·premio sin categoría y confeti, el número sale de la tira al cerrar,
  sin botón tras el giro), presentación, admin Números (contadores, estados, rango invertido), Inventario (cifras, cobertura, totales),
  Respaldo, Control en vivo ("No estaba presente" por la UI con su confirmación y toast), Resultados, y descargas **Excel / PDF / Word** reales.
- Bugs hallados y corregidos en producción: Números/Inventario marcaban todo como "Categoría sin premios" (carrera con la carga de categorías) y el
  Excel fallaba (`Workbook is not a constructor`: interop CommonJS de exceljs en el bundle; los tests unitarios no lo ven → mirar siempre `default ?? mod`).

## Pantalla de presentación (proyector / HDMI) — revisada y rehecha
- Bug: la columna del grid medía 3900 px (ancho del carril de la tira) y sacaba cabecera/tira/pie de la pantalla → `grid-template-columns: minmax(0, 1fr)`
  + `contain: inline-size` en `app-tira-numeros`. Otros: la tira no se recentraba al medirse (el marcador caía al borde de la ficha) y los carets
  del marcador se recortaban.
- Ahora: tamaños por `vh` (probado 1024×768 hasta 3840×2160 sin recortes ni scroll), botón **¡GIRAR!** grande siempre visible (antes iba en una
  barra diminuta que se ocultaba con el cursor), chip "Ruleta habilitada/bloqueada" (en la barra que se oculta), tarjeta de ganador 25 s (Espacio/Enter
  la cierran), pantalla "¡Sorteo completo!", wake lock (el portátil no apaga la pantalla), tira que crece hasta 440 px por ficha en 4K.
- Probado en producción con tu Chrome: giro real con Espacio (7.6 s, 0 fotogramas >33 ms) y un sorteo completo de 24 giros hasta el pozo vacío sin errores.
- Para el evento: conecta el HDMI, abre `/presentacion`, `F` = pantalla completa, `Espacio` = girar / cerrar tarjeta, `M` = sonido. Prueba el audio por HDMI
  antes (Chrome usa el dispositivo de salida predeterminado de Windows).

## Rifa de respaldo — probada de punta a punta por la UI (producción, datos revertidos)
Respaldo → *Rifar este premio* (confirmación) → banner morado en Control en vivo → presentación en modo respaldo (acento morado, "Se sortea: …",
"quedan N de M") → giros con Espacio → resultados `es_respaldo` con `ya_gano` intacto, ganadores de respaldo excluidos del pozo de respaldo
(24 → 23 → 21 presentes), el modo se desarma solo con la última unidad, y *Salir del modo respaldo* manual vuelve a la pantalla normal.

## Importar premios desde un documento — HECHO
*Categorías → Importar premios (documento)*: Excel/CSV con encabezados (incluido el Excel exportado del Inventario) se lee en el navegador sin IA; PDF, Word y fotos
pasan por la Edge Function `leer-premios` (Claude, misma clave; solo admins, 401 sin sesión) → revisión editable → crea categorías y premios (enlazados al catálogo).
Probado en producción con el PDF real `inventario-premios-…pdf` (17 premios / 75 unidades / RD$ 112,500, igual que el documento), con el mismo PDF otra vez
(los 17 salen "Ya existe" y se omiten), con un Excel sin categoría (obliga a escribirla) y con una tabla de Word. Datos de prueba borrados.

## Girar desde el móvil — HECHO (SQL 14–15)
Botón **GIRAR** en Control en vivo (app Android o web): un toque habilita y ordena el giro; la presentación lo ejecuta al instante (Broadcast directo +
`solicitar_giro` autenticado en paralelo + `girar_remoto` en un solo viaje; 0 filas si no hay petición de admin ⇒ un Broadcast falso no gira). Probado con toques
reales en el Xiaomi (app instalada) y la presentación en el portátil: ~0,1 s del toque a "girando", 3 giros seguidos con tarjeta abierta, modo respaldo incluido.
Dentro de la app Android el service worker está desactivado (servía una versión vieja de la web).
Pulidos después (todos probados en el Xiaomi/portátil): pantalla de arranque para activar el sonido; el giro termina aunque la ventana de la presentación esté
minimizada/tapada (temporizador de seguridad; tarjeta en 0,11 s al volver); interruptor opcional "mantener pulsado para girar"; la app Android (v1.1.0)
guarda Excel/PDF/Word en Descargas y los abre.

## Móvil, APK y iPhone (2026-12-09)
- **Probado con un Xiaomi real** (Brave + la app) y el portátil a la vez: habilitar/bloquear desde el móvil → la presentación reacciona en ~1 s; "No estaba presente"
  y marcar presentes/ausentes desde el móvil → la presentación actualiza "Quedan N" en ~1 s sin recargar. Control en vivo y Números (ahora con tarjetas
  por fila y formularios plegables en móvil) funcionan bien en 1080×2400.
- Bug hallado con eso: el canal Realtime del frontend incluía `participantes` (no publicada) y Supabase rechazaba el canal ENTERO → solo funcionaba el sondeo
  de 5 s. Corregido (ahora ~1 s). Y un ganador anulado desde el móvil se quedaba hasta 20 s en la franja de la presentación (ahora 12 s o al avisar el móvil).
- **APK**: `android/ruleta-csd.apk` (WebView a pantalla completa, firmada con `android/ruleta.keystore`, **guárdala**). Instalada en el Xiaomi. Ver `android/README.md`.
  Hay que iniciar sesión una vez dentro de la app. Las descargas Excel/PDF/Word no funcionan en la WebView (hazlas desde el portátil).
- **iPhone**: la PWA ya tiene las etiquetas iOS; instalar desde Safari (Compartir → Añadir a pantalla de inicio). No probado en un iPhone real.
- Montaje del evento (proyector + paneles a la vez): ver `docs/OPERACION.md`, sección "Montaje del evento".

## NO verificado (hacer en persona)
1. Animación de la tira en un proyector real, volumen/sonido de los tics, `prefers-reduced-motion`.
2. Números con 100+ filas y el móvil real (Control en vivo con datos móviles), importar archivos reales de la empresa, lectura de fotos
   (necesita `ANTHROPIC_API_KEY`).
4. Realtime/Broadcast con dos dispositivos a la vez (el sondeo de 5 s lo cubre).

## Faltaba (no estaba disponible)
`CONTEXTO-3-RULETA-CSD.md` y el `COBERTURA-NOTAS.md` de esta ronda no estaban en el repo ni en `X Dev` (los únicos `COBERTURA-NOTAS.md`
son del proyecto SGC). Se construyó contra el texto del prompt; el flujo de `docs/OPERACION.md` está redactado desde él.

## Notas técnicas
- Cliente Supabase con `db.schema = 'ruleta'`, y un `fetch` con límite de 60 s.
- `RuletaSesion` concentra el flujo del giro y el sondeo/Realtime. **Privacidad:** el ganador vive en una variable local hasta que termina
  la animación; las pantallas secundarias solo recargan el pozo cuando cambia `resultados_publicos()` (retrasado 8 s), llega un Broadcast o
  se cierra la tarjeta.
- `resultados_publicos(uuid, integer)` **sin `default`** en el límite: con `f(uuid)` ya existente un `default` hace la llamada ambigua.
- `resultados` nunca se borra: se anula (`anulado_motivo` = `reinicio` | `ausente`). Todo conteo filtra `not anulado`.
- `girar_premio(uuid)` y `girar(uuid)` siguen concedidos a `anon` (deprecadas). Recomendado: revocarlos cuando no queden clientes antiguos.
- `exceljs` arrastra un aviso `moderate` de `uuid` en `npm audit`; `jspdf` trae avisos de build por `html2canvas`/`canvg` (CommonJS, solo
  afectan al chunk lazy de exportación).
- `scripts/set-env.mjs` genera `src/environments/environment.generated.ts` desde `process.env`/`.env`.
- Para limpiar un sorteo de prueba: *Sorteos → Reiniciar resultados* (o pasarlo a `borrador` y borrarlo).

## Pendiente / ideas
- Prueba end-to-end contra la BD real (Playwright); prueba del parser de la Edge Function en Deno; soporte `.xls`.
- Combo del catálogo en el editor de premios: hoy es un `<datalist>` + casilla "Guardar este premio en el catálogo" (sin pantalla propia
  para editar el catálogo).
- Aviso de “nueva versión” solo se ve en producción (el service worker está desactivado en dev).

## Ronda 4 (2026-12-10) — DESPLEGADA
Qué entró: menú `···` en la presentación (RD-01..03), arranque público en un viaje con `estado_publico` + sondeo sin duplicar + reintento + chip "Sin conexión" (RD-04,05,07,08,09),
arranque del panel con menos viajes (RD-06), borrado masivo / marca de prueba / barra de acciones (RD-10..12), 20 íconos SVG + adivinador + íconos en pantallas (RD-13..15),
pantalla Premios con mover/borrar y catálogo (RD-16..19), imprimir números (RD-20). SQL `20261210_16`–`_19`. Detalle en `docs/ARQUITECTURA.md` ("Ronda 4"), `docs/SUPABASE.md` §9, `docs/OPERACION.md`.

Verificado: `npm test` = 155 unitarias + 21 SQL, verdes; `npm run build` OK. `main` 573.99 → 581.30 kB, `presentacion` 19.96 → 24.15 kB; `premios` (30.9 kB) y `numeros` son chunks lazy.
Capturas de `/presentacion` (1024×768 y 1920×1080, menú cerrado/abierto, nombre largo) sin solape con los controles cerrados.
NO verificado a mano: `estado_publico` ya está aplicada en producción y responde como `anon` (24 números, sin categorías), pero no se probó la pantalla con sesión, flujos de borrar/mover/marcar prueba/imprimir con datos reales,
vista de impresión en papel, ícono en la tarjeta con un ganador real, foco con teclado real.

Pasos manuales de Xaviel (SQL, commit, push y deploy ya hechos):
1. Abrir **Premios → Catálogo** y fijar el ícono de los artículos que el adivinador no acierte.
2. Probar a mano en producción: menú `···` en `/presentacion`, un giro real (tarjeta con ícono), marcar/borrar de prueba, mover un premio.
3. Imprimir una hoja de prueba de números; marcar/borrar los participantes de ensayo antes del día.

### Seguimiento 2026-12-10 (tarde)
- La vista pública y la presentación ya no muestran contadores (“1 de 5”, “quedan N”, “N entregados”): commits b62ebb9 y 4210e43. El admin sigue mostrándolos.
- “Bloqueada” tras girar es normal: `auto_bloquear_tras_giro` re-bloquea; el admin debe pedir otro giro.
- Un `girar_remoto` devolvió 500 una sola vez (15:26 UTC); el giro sí se guardó, sin error en Postgres. No se reprodujo: probado de nuevo (solicitar_giro por SQL → girar_remoto 200 en ~0.1 s, resultado guardado). Si reaparece: recuperar en la presentación leyendo el resultado tras el giro.
- Prueba desde el móvil real: NO hecha (falta pulsar GIRAR en /admin/control con la presentación abierta).
- Sorteo de pruebas reiniciado: 0 resultados vigentes, ruleta bloqueada.
- IMPORTANTE: el push a GitHub NO despliega. Tras cada cambio: `npx vercel@latest deploy --prod --yes`. (2026-12-10: se desplegó tarde y la pantalla seguía con la versión vieja: "quedan 5 de 5", "1 de 5".)
- Admin: GIRAR deshabilitado con la ruleta bloqueada (hay que habilitarla primero). Categorías: lista de participantes por categoría. Panel de íconos ya no se recorta en el modal.

### Cierre 2026-12-10 (noche) — listo para el evento
- Todo desplegado a mano en producción (último: filas móviles de Categorías/Sorteos). Commits: b62ebb9, 4210e43, 5423252, 1c8fc9c, 8fa2711 y siguientes.
- Probado desde el móvil real (Samsung, adb): GIRAR deshabilitado con ruleta bloqueada; habilitar + GIRAR → girar_remoto 200, resultado guardado, ruleta se re-bloquea; páginas de admin cargan sin errores.
- Sorteo "Fiesta de Test X" reiniciado: 0 resultados, nadie "ya ganó", ruleta bloqueada.
- Día del evento: abrir /presentacion en UNA sola pantalla (varias compiten por cada giro y la perdedora no anima); refrescar presentación y admin; en el móvil pulsar "Actualizar" si sale "Hay una nueva versión".
- Sin resolver: un 500 puntual en girar_remoto (15:26 UTC) que no se reprodujo en 4 pruebas. Si reaparece: la presentación debería leer el resultado tras el giro (resincronizar).
- Recordatorio: push a GitHub NO despliega → `npx vercel@latest deploy --prod --yes`.
- Importar lista desde Word: si el .docx tiene tablas se leen como una hoja (une todas, quita encabezados repetidos y el subtítulo Sí/No) y se elige la columna (preselecciona "Invitado"). Probado en prod con Checklist_Fiesta_Navidena_2026: 125 filas → 121 nombres tras colapsar 3 repetidos y marcar 1 sospechoso. Si el Word no tiene tablas, sigue leyendo líneas como antes.
- 2026-12-10: participantes REALES cargados en "Fiesta de Test X" (121, Nº 1–121, todos en Categoria A; los 24 de prueba se borraron). Pendiente de Xaviel: repartirlos por categoría (Participantes → mover) y revisar posibles personas repetidas con nombre distinto (p. ej. IVAN LAPAIX / IVAN LAPAIX FAMILIA, ENMANUEL PERALTA / EMMANUEL ENRIQUE PERALTA SANABRIA, ABRAHAM MERCEDES, WAGNER DE LOS SANTOS, BERNABEL ORTIZ, ROBERLY CAMACHO, EDUAR MOTA, JOHNEIS SEVERINO).

### IA y Revisión de datos (2026-12-10)
- Nueva sección admin **Revisión de datos** (/admin/revision): revisión automática instantánea (`shared/utils/calidad.ts`, con tests) de personas repetidas con nombre distinto, errores de escritura, acompañantes y nombres de una palabra; borrar con confirmación o "No es un problema" (se recuerda en el navegador).
- IA con la Edge Function `analizar-participantes` (modos revision / importacion / comparar; modelo `ANALISIS_MODEL`, por defecto claude-sonnet-5-5; usa el secreto ANTHROPIC_API_KEY ya existente en el proyecto; exige admin). La IA SOLO sugiere. Tres usos: "✨ Analizar con IA" (lista de la plataforma), "✨ Revisar con IA" en el importador (nuevos vs existentes) y "Verificar contra un documento" (documento original vs plataforma).
- Probado en prod con la lista real: 10 pares repetidos detectados (los 8 conocidos + JUAN RAMON y EL FLACO-ORANEL/ORINEL); verificación contra el .docx: 121/121 coinciden.

## Ronda 5 (2026-12-10, noche) — IMPLEMENTADA, SIN DESPLEGAR
**Motor invertido:** premio de la cola → su categoría → nombre al azar (`girar_premio_actual`). Los números desaparecen de la interfaz y el premio se anuncia ANTES del giro. Diseño en `docs/ARQUITECTURA.md` («Ronda 5»), SQL en `docs/SUPABASE.md` §10, operación en `docs/OPERACION.md`.

Qué entró (RE-01…RE-16): SQL `20261210_20`–`_23` (cola calculada, motor, `estado_publico` v2, deprecaciones); tira con nombres; presentación «Se sortea ahora»; `RuletaSesion` con el motor nuevo; Control en vivo
(premio actual + cola + «Sortear este ahora»); Premios (Orden del sorteo + «Elegibles»); Participantes («Mover a categoría», sin números, sin rangos ni renumerar); imprimir números jubilado.
Nada se borró de la base: `girar_numero`, `numeros_en_juego`, `renumerar_sorteo`, `mover_numeros`, `asignar_numero`, `conteos_publicos` y `participantes.numero` están DEPRECADOS pero vivos.

Verificado: `npm run build` OK (`main` 583.30 → 583.24 kB, `presentacion` 23.53 → 24.96 kB); `npm test` = 176 unitarias (+17; antes 159) + 32 SQL (+11; antes 21), todas en verde.
Capturas de `/presentacion` (1024×768 y 1920×1080, premio de nombre larguísimo, nombres reales largos) con Supabase **simulado** (Playwright): sin solape con el menú `···`, sin scroll; un giro completo: 6,4 s, 378 fotogramas, 0 > 33 ms.
NO verificado: Control en vivo, Premios, Participantes con sesión de admin y datos reales (solo compilan y hay pruebas de la lógica pura); el SQL contra la base real (solo PGlite); giro real con el móvil;
drag-and-drop en navegador; proyector real y sonido; dos presentaciones a la vez con el motor nuevo.

Pasos manuales de Xaviel (en este orden):
1. Correr `sql/20261210_20_cola_premios.sql`, `_21_giro_por_premio.sql`, `_22_estado_publico_v2.sql`, `_23_deprecar_numeros.sql` en el SQL editor de `csd-core` (DESPUÉS del SQL, no antes, el frontend).
2. Comprobar como `anon` (curl con la anon key) que `rpc/estado_publico` no trae categorías ni números (la prueba SQL ya lo cubre en PGlite).
3. `git commit` / `push` y `npx vercel@latest deploy --prod --yes` (no se hizo nada de eso).
4. Repartir los 121 por categoría (Participantes → Mover a categoría), fijar el orden de la cola (Premios → Orden del sorteo) y revisar la columna «Elegibles» (ningún `0`).
5. Probar un sorteo completo proyectado y reiniciar resultados.
Si algo sale mal: NO basta con redesplegar `53b9174`: `estado_publico` y `girar_remoto` cambiaron de forma. Re-ejecuta `20261210_19_estado_publico.sql` y el bloque `girar_remoto` de `20261210_17_iconos.sql`, y entonces despliega `53b9174` (el motor viejo sigue vivo).

### Ronda 5b (2026-12-10, noche) — DESPLEGADA
SQL `20261210_24_preferenciales.sql` aplicada a `csd-core`. Participantes preferenciales + premios premium (sorteo ponderado 5:1), presentación con nombres ocultos («?» hasta que empieza el giro), aviso de premios faltantes por categoría, participantes repartidos por «Grupo» del Word (A 33 · B 28 · C 11 · D 49) con el grupo guardado en `nota`. 180 unitarias + 33 SQL en verde.
Pendiente de Xaviel: marcar los preferenciales y los premios premium; agregar premios a la categoría D (49 personas / 10 premios).

### Ronda 5c–5d (2026-12-11, día del evento) — DESPLEGADA
- **Motor/robustez:** `girar_remoto` con `for update skip locked` (`20261210_25`), la presentación recarga el premio actual cuando el admin cambia la cola (Realtime de `premios` + canal de control), PWA con `navigationRequestStrategy: freshness`.
- **Tira nunca con una sola carta:** `20261210_26_relleno_tira.sql` — `estado_publico` devuelve `relleno` (hasta 24 NOMBRES de otras categorías) solo si hay < 10 elegibles; la tira los usa de adorno (`completarPozo`, mínimo 8 fichas). El ganador sale solo de los elegibles reales.
- **Identificador solo-admin:** el alias/acompañante va en `participantes.nota` (solo se ve en Admin; la presentación y la pantalla pública nunca lo reciben).
- **Premios:** el switch «Marcar como premium» ya no cambia de texto confusamente (apagado = normal). **Control:** la cola muestra el monto (RD$) de cada premio, buscador y filtro por categoría. **Participantes:** la categoría de cada fila es un selector para cambiarla al instante (usa `moverACategoria`).
- **Lista REAL cargada (2026-12-11)** desde `Listado Final Fiesta Navidena 2026 v2.pdf`: 84 invitados, Nº 1–84, categorías A 25 · B 16 · C 7 · D 8 · **E 17 · F 11** (E y F creadas hoy). Alias/proyecto en `nota`. La lista anterior (no real) quedó como `es_prueba=true`, `activo=false`, con sufijo « [lista anterior]» (se quita con «Borrar pruebas»); los 15 resultados de prueba quedaron ANULADOS (no borrados). Duplicados del transporte ya no existen.
- **Premios REALES cargados (2026-12-11)** desde `Resumen Rifa Navidena 2026.pdf` (RD$150,000; 87 premios; premios y lista anterior borrados): A 25 (2 airfryer, 1 micro, bonos 5000×2 4000×3 3000×7 2000×10) · B 15 (1+1, 2500×3, 2000×10) · C 7 (1+1, 3000×2, 2500×3) · D 8 (1+1, 2000×6) · E 18 (1 micro, 1500×6, 1000×11) · F 14 (1000×14). Hay 87 premios para 84 personas: B 15/16, E 18/17, F 14/11; las unidades sin ganador se saltan solas y las 3 de sobra (+ la persona de B sin premio) se rifan al final con la **rifa de respaldo**. Ruleta dejada BLOQUEADA; 0 resultados.
- **PENDIENTE de Xaviel (antes de sortear):** fijar el orden de la cola; preferenciales y premios premium; nombres reales de HERMANA/HERMANO/ACOMPAÑANTES; decidir `auto_bloquear_tras_giro` (hoy apagado); una sola presentación abierta + Ctrl+Shift+R; evitar girar en los minutos :00/:05 (la BD se comparte con SGC y sus crons la saturan unos segundos).
- Simulación completa en navegador visible con la lista anterior: 64 giros, 0 errores, cada ganador en la categoría de su premio (A26 B17 C11 D10). Con la lista nueva NO se ha vuelto a simular.
- **Ruleta bloqueada = premio oculto (2026-12-11, SQL `20261210_27`, aplicada a prod):** con `giro_habilitado=false`, `estado_publico` devuelve `premio_actual`, `premio_respaldo`, `elegibles` y `relleno` vacíos y `premio_oculto:true`; la presentación y la vista pública muestran «Ruleta en pausa». Al habilitar vuelve todo (la sesión recarga el pozo al cambiar `giro_habilitado`). Probado en PGlite (33 SQL); NO probado en pantalla real bloqueando/habilitando.
- Selector de categoría por fila en Participantes (móvil: ya no se corta), tostadora (icono), buscador/filtro/monto en la cola de Control.

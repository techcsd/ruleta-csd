# Arquitectura — Ruleta CSD

## Modelo de datos (schema `ruleta` en `csd-core`)

```
admins ──(user_id → auth.users)

sorteos ─┬─< categorias ─┬─< participantes
         │               ├─< premios ──< preseleccion (1 pendiente por premio, secreta)
         └─< resultados ──┘ (snapshots de nombre / categoría / premio; premio_id + unidad; `anulado`)
```

| Tabla | Para qué |
|-------|----------|
| `admins` | Único criterio de acceso de administrador. Un usuario del SGC no es admin de la Ruleta por serlo del SGC (ni al revés). |
| `sorteos` | Un evento. Estados `borrador → activo → finalizado`. Un único `activo` a la vez (índice único parcial). Flags: `permitir_repetidos`, **`giro_habilitado`**, **`auto_bloquear_tras_giro`** (`permitir_giro_publico` está *deprecada*). |
| `categorias` | Nombre y **color de acento** (puntero, aro y etiquetas; la rueda usa su propia paleta). `premio_descripcion`/`premio_valor` están *deprecadas*. |
| `premios` | **Varios por categoría**, cada uno con `cantidad` (≥ 1), `valor` opcional, `orden`, `activo`. |
| `participantes` | Nombres de la rueda. `activo` ("Participa"), `ya_gano`. Sin duplicados (case-insensitive) por categoría. |
| `preseleccion` | Quién gana el **próximo** giro de un **premio**. Índice único parcial: una pendiente por premio; las consumidas quedan de historial. |
| `resultados` | Bitácora de giros con snapshots, `premio_id`, `premio_cantidad_indice` (qué unidad: 1 de 2, 2 de 2) y `fue_preseleccionado` (solo admin). **Nunca se borran**: un reinicio los marca `anulado`. |

### Premios con cantidad

Girar entrega **un premio**, no "el premio de la categoría". Un premio con `cantidad = 2` se sortea dos veces y produce dos
ganadores que reciben **cada uno el premio completo** (no se reparte). `ruleta.premios_disponibles(categoria)` cuenta los
resultados **no anulados** de cada premio y devuelve `entregados` / `restantes`; la vista pública la usa para "quedan N de M"
y para saber qué premios se pueden sortear. Cuando todos están agotados la vista muestra el aviso en lugar del botón.

## Frontera de seguridad (RLS)

| Rol | Acceso |
|-----|--------|
| `anon` | `select` sobre sorteos/categorías/**premios**/participantes **del sorteo activo**; `resultados_publicos()`, `premios_disponibles()`; `girar_premio()` **solo si** el sorteo tiene `giro_habilitado`. **Nada** sobre `preseleccion`, `resultados` ni `admins`, y ningún `insert/update/delete`. |
| admin (`authenticated` + `es_admin()`) | Todo, vía políticas RLS; únicas funciones `fijar_preseleccion`, `activar/finalizar_sorteo`, `reiniciar_sorteo`. |
| `authenticated` no admin | Igual que `anon`. |

La anon key es pública por diseño: lo que protege los datos es RLS y los grants, no esconder la clave. Las funciones
`security definer` fijan `search_path` (con `pg_temp` al final). La **service role key no se usa**.

## El habilitador de giros

Sustituye al antiguo "cualquiera puede girar". **Girar no pide cuenta**: nadie fuera de la empresa tiene el enlace; la
barrera es un interruptor que solo un admin puede cambiar:

- `sorteos.giro_habilitado` (por defecto `false`). `girar_premio()` lanza `GIRO_BLOQUEADO` si está apagado.
- `auto_bloquear_tras_giro` (por defecto `true`): tras cada giro correcto la función vuelve a poner `giro_habilitado = false`.
  La ruleta se re-bloquea sola y hay que armarla otra vez.
- Solo un admin puede escribirlo: `anon` no tiene grants de escritura y `sorteos_admin_all` es `to authenticated` con `es_admin()`
  (comprobado en la suite de permisos; ver `docs/SUPABASE.md`).
- La vista pública **no pinta ningún botón** cuando está bloqueada: ni gris, ni error.

## ¿Por qué el ganador se decide en la base de datos?

No por secreto: es un evento interno, proyectado en vivo, y no se audita. Se decide en `ruleta.girar_premio()` porque
**ahí tienen que vivir de todos modos** tres cosas que no se pueden hacer bien en el navegador:

1. **Bloqueo contra giros dobles.** Toma `SELECT … FOR UPDATE` sobre el sorteo: dos pantallas pulsando a la vez se
   serializan y no pueden premiar dos veces a la misma persona ni entregar más unidades de las que tiene un premio.
2. **Contabilidad consistente.** En una sola transacción: elige ganador, consume la preselección, marca `ya_gano`,
   inserta el resultado (con premio y unidad) y, si toca, re-bloquea la ruleta. O pasa todo o no pasa nada.
3. **Un único lugar con la regla de elegibilidad** (`activo`, `ya_gano`, `permitir_repetidos`), de cantidades
   (`PREMIO_AGOTADO`) y de habilitación, igual para la vista pública, la presentación y cualquier cliente futuro.

El cliente solo recibe el resultado (**nunca** `fue_preseleccionado`) y lo anima. Nota: Postgres no admite dos funciones
`girar(uuid)`, por eso la nueva se llama `girar_premio(p_premio_id)`; `girar(p_categoria_id)` queda como envoltorio *deprecado*.

## Flujo de un giro

```
clic / Espacio ─► GiroService.girar(premio) ─► ruleta.girar_premio()  (decide en PostgreSQL)
                                                     │
        ganador (variable local, NO en DOM/signals)  ◄┘
                      │
   RuletaWheel.girarHasta(id): contra-rotación de ~8°, ángulo final con vueltas 5–8, desfase ±35 % del semi-ancho,
   duración 5,5–7,5 s y UNA sola curva de easing — idéntico para un giro aleatorio o decidido
                      │ (al terminar la animación)
   sesion.ganadorRevelado ─► tarjeta (entrada con resorte) ─► confeti + fanfarria al montarse la tarjeta
                      └─► contadores de premio y habilitador locales ─► aviso Broadcast a otras pantallas
```

**Regla de pantalla:** nada del giro (ganador, preselección, “rigged”) se pinta en el DOM de `/` ni `/presentacion`
antes de que termine la animación. Detalles que lo garantizan:

- El ganador vive en una variable local de `RuletaSesion.girar()` hasta que acaba la animación.
- La lista de la rueda se **congela** durante el giro y solo se refresca al cerrar la tarjeta.
- `resultados_publicos()` oculta giros de menos de 8 s. Las pantallas secundarias **solo recargan los participantes cuando
  cambia ese listado** (o llega el aviso Broadcast + 3 s), nunca con un sondeo ciego: un participante que desaparece de
  la rueda a mitad de la animación delataría al ganador.
- El selector rápido (`R`) y el control en vivo (`/admin/control`) solo existen cuando se invocan y requieren sesión.

## Tiempo real: sondeo + Realtime (dos mecanismos independientes)

Antes la vista pública se cargaba una vez y no se enteraba de nada (ver HANDOFF). Ahora `RuletaSesion` usa **ambos**:

1. **Sondeo cada 5 s** (`setInterval`, limpiado al destruir) que **corre aunque no haya sorteo activo**: consulta el sorteo
   activo y decide con `decidirRefresco()` (función pura probada): *recarga completa* si apareció/cambió/desapareció el sorteo
   o había un error de carga; *actualización ligera* (habilitador, categorías, premios, ganadores) si es el mismo. Se pausa
   durante un giro, con la tarjeta del ganador abierta, en un cambio de categoría y con la pestaña oculta
   (`visibilitychange` → refresco inmediato al volver; también en `online`). Cada ciclo tiene un límite de 12 s, así una
   consulta colgada con la red caída no frena la recuperación.
2. **`postgres_changes`** sobre `ruleta.sorteos` (INSERT/UPDATE), `categorias` y `premios` (migración `06`). Realtime aplica
   RLS: un sorteo en borrador se hace visible justo cuando pasa a `activo`. Los eventos se agrupan (400 ms) y disparan el
   mismo refresco.

El canal Broadcast `giro-terminado` se mantiene (avisa tras la animación).

## Reiniciar resultados

`reiniciar_sorteo(sorteo)` (solo admin, desde la tarjeta del sorteo) **anula** (no borra) los resultados vigentes, devuelve
`ya_gano = false`, deja pendientes las preselecciones y apaga `giro_habilitado`. No toca categorías, premios, participantes
(ni su `activo`) ni el estado del sorteo. Todo conteo (`premios_disponibles`, `resultados_publicos`, listados) filtra `not anulado`;
en *Resultados* se pueden consultar con "Mostrar anulados". Detalle: por premio solo vuelve a pendiente la preselección
consumida **más antigua** (el índice único parcial admite una pendiente por premio) y solo si no hay ya otra pendiente.

## Control del giro (preselección)

Orden: **categoría → premio → participante**.

- **Antes del evento:** `/admin/preseleccion`.
- **En vivo, desde el móvil:** `/admin/control` (interruptor del habilitador fijo arriba; dos toques, sin diálogo de
  confirmación; sondeo de 3 s + Realtime).
- **En la máquina de la TV:** tecla `R` en `/presentacion` (panel pequeño abajo a la izquierda; `1-9` elige, `0`/Esc
  vuelve a aleatorio, `R` cierra sin cambiar nada). Aplica al premio seleccionado en pantalla.

La preselección aplica al **siguiente** giro de ese premio y se consume con él. Si la persona ya no es elegible
(ya ganó / inactiva) el giro es aleatorio y la preselección igualmente se gasta.

## Importar participantes

Un solo punto de entrada ("Importar lista"): pegar texto, subir archivo o subir foto. **Nada se inserta directo**: todo
cae en una lista de revisión editable (duplicados contra los existentes excluidos por defecto, repetidos de la lista
colapsados, basura marcada pero visible) y solo el botón de confirmar escribe en la BD.

- `.xlsx` (exceljs) y `.csv` (lector propio): si hay varias columnas, selector con vista previa y detección de encabezado.
  `.xls` antiguo no se admite (ver decisiones en el reporte): se pide guardarlo como `.xlsx`.
- `.docx` (mammoth, texto crudo: párrafos, viñetas y celdas de tabla) y `.pdf` con texto (pdfjs-dist).
- Fotos y PDF escaneados → Edge Function `leer-listado` (modelo de visión; secreto de servidor; solo admins). Si no devuelve
  nada utilizable se dice y se ofrece pegar a mano: no se inventan nombres.
- Las librerías pesadas se cargan bajo demanda (chunks `exceljs`/`pdf`): no engordan la carga inicial.

## Rueda: colores y etiquetas

`paleta-segmentos.ts` genera una paleta multi-matiz (12 matices, vecinos a ≥ 50° de matiz y razón de contraste de
luminancia ≥ 1,25 también entre el último y el primero, sin rojo/naranja junto a verde, contraste ≥ 4,5:1 con el texto
blanco ajustando la luminosidad de cada color). El color de la categoría es un **acento**. En la mitad izquierda de la
rueda (ángulo medio entre 180° y 360°) la etiqueta se gira 180° y se invierte el ancla (`etiquetaGeometria`, probada).

## Movimiento y estados de carga

- Duraciones y curvas en `_tokens.scss` (`--dur-*`, `--ease*`); `prefers-reduced-motion` las neutraliza globalmente y la
  rueda usa su variante de fundido.
- Cambio de categoría: fundido de salida (≈250 ms) → cambio de contenido con todo oculto → entrada (≈300 ms, segmentos
  escalonados). Cambio de premio: entrada ligera (se recrea el nodo del premio en juego).
- Deriva de reposo (±2° máx., nunca más de ¼ del ancho de un segmento, 14 s, alterna), se detiene sin salto al empezar
  un giro. Contra-rotación de ~8° antes de lanzar.
- Esqueletos (`app-skeleton`) en listas y en la primera carga pública (rueda con pulso); "No hay un sorteo activo" solo
  aparece cuando el servidor ya respondió vacío.

## Frontend

Angular standalone + signals, sin NgModules. Capas: `core/` (cliente Supabase, auth, modelos, servicios de datos,
audio, PWA) · `features/` (vistas) · `shared/` (UI reutilizable y utilidades puras, probadas con Vitest).
`RuletaSesion` (provista por pantalla, no global) concentra el flujo común de la vista pública y la presentación.

---

# Ronda 3 — motor por números

> Esta sección **sustituye** el flujo "categoría → premio → participantes" descrito arriba. La ronda 2 sigue siendo válida para el
> habilitador, el tiempo real, el reinicio y los importadores.

## Número → categoría → premio

```
  pozo (numeros_en_juego)          hoja secreta                  premio
  ┌──────────────────────┐        ┌───────────────────┐        ┌──────────────────────────┐
  │ presentes (activo)   │  gana  │ Nº 96 → categoría │ sale de │ premios de ESA categoría │
  │ sin ganar (o repetir)│ ─────▶ │ "Plata"           │ ──────▶ │ con unidades restantes   │
  │ categoría con stock  │  azar  └───────────────────┘  azar   └──────────────────────────┘
  └──────────────────────┘
```

* Un participante **es un número** dentro de un sorteo (`participantes.numero`, único por sorteo; `participantes.sorteo_id` lo rellena un
  trigger desde la categoría). La categoría es la hoja de asignación secreta detrás del número.
* La pantalla pública solo dibuja **números** (`ruleta.numeros_en_juego`). Nombre y categoría solo existen dentro del resultado de un
  giro, y el nombre solo se publica al terminar la animación. `anon` ya no puede leer `participantes`.
* `ruleta.girar_numero(sorteo)`: bloquea el sorteo (`for update`), exige `giro_habilitado`, elige un número del pozo al azar, un premio al
  azar entre los de **su** categoría con unidades, escribe el resultado con todos los *snapshots* (`numero_participante`, nombre, categoría,
  premio, valor) y devuelve también `numeros_restantes` para el contador público. No lee `fue_preseleccionado` ni `ruleta.preseleccion`.
* **Condición 4 del pozo (RC13):** un número cuya categoría ya no tiene premios sale solo de la tira; nunca hay un ganador sin premio.
  `PREMIO_AGOTADO` queda como guarda de errores.
* **Presente** (`participantes.activo`) es el interruptor antiguo "participa": un ausente queda fuera del pozo.

## Rifa de respaldo (premio primero)

Al revés que el sorteo principal: el admin arma un premio sobrante (`sorteos.respaldo_premio_id`) y se sortea entre `numeros_respaldo`
(presentes, sin mirar categoría ni `ya_gano`; se excluye a quien ya ganó un premio de respaldo). `rifa_respaldo` no toca `ya_gano`,
marca `resultados.es_respaldo` y limpia el modo solo al entregarse la última unidad. Mientras el modo está activo `girar_numero` se
niega (`MODO_RESPALDO_ACTIVO`) y `rifa_respaldo` solo acepta el premio armado (`RESPALDO_NO_ARMADO`).

## No estaba presente

`marcar_ausente(resultado)`: anula el resultado (`anulado_motivo = 'ausente'`), pone al participante `activo = false`, recalcula `ya_gano`
y el premio vuelve al stock solo (todo conteo filtra `not anulado`). `reiniciar_sorteo` sella `anulado_motivo = 'reinicio'` y desarma el
modo respaldo.

## Inventario y cobertura

`stock_premios` / `resumen_stock` (solo admin). `cobertura = unidades restantes − presentes sin premio`: negativo = gente que se quedaría
sin nada. Catálogo de artículos (`ruleta.articulos`, solo admin): elegir uno **copia** nombre y valor al premio; el catálogo nunca
reescribe premios ni resultados pasados.

## Privacidad pública: qué ve `anon`

| Objeto | anon |
|---|---|
| `numeros_en_juego`, `numeros_respaldo` | números + id opaco (nada de nombres/categorías) |
| `conteos_publicos` | dos totales agregados |
| `resultados_publicos(sorteo, límite)` | número, nombre, premio, valor, hora, unidad, `es_respaldo`; **sin categoría**; con 8 s de retraso |
| `participantes`, `articulos`, `resultados`, `preseleccion`, `stock_premios`, `resumen_stock`, `premios_sobrantes` | **sin acceso** |

Nota Realtime: Realtime aplica RLS, así que `postgres_changes` sobre `participantes` solo llega a sesiones de admin. Para que la pantalla
pública se entere de cambios de presentes/números, el panel envía un Broadcast `numeros-cambiaron`
(`RealtimeService.anunciarCambioNumeros`). El sondeo de 5 s sigue siendo el respaldo.

## Frontend de la ronda 3

* `shared/ui/tira-numeros`: la tira (mismo contrato que `RuletaWheel`, que sigue en el repo sin usarse). Matemática pura en
  `shared/utils/tira-math.ts` (carrete con el ganador exactamente una vez en el índice 38, desfase final ±35 % de la ficha).
* `RuletaSesion`: sorteo → números → giro. Conserva intactos el sondeo + Realtime, `decidirRefresco`, el límite de 12 s, los listeners de
  visibilidad/red y la regla "nada se refresca durante un giro ni con la tarjeta abierta".
* Admin: **Números** (`/admin/numeros`, antes Participantes), **Inventario**, **Respaldo**, Control en vivo y Resultados actualizados.

---

## Ronda 4

**Íconos de premio.** Set propio de 20 SVG de trazo (`shared/ui/icono-premio/iconos.ts`, solo el contenido interno del `<svg>`; heredan `currentColor`). `<app-icono-premio [clave] [nombre]>`
los dibuja inline y decorativos (`aria-hidden`). La clave vive en `articulos.icono` (catálogo) **y** en `premios.icono` (copia al enlazar, igual que `descripcion`/`valor`: editar el catálogo
no reescribe un sorteo pasado). `null` o una clave que ya no exista → `adivinarIcono(nombre)` (`shared/utils/iconos.ts`, español dominicano, frases largas antes que cortas) → genérico `regalo`.
El ícono viaja **dentro** de la respuesta del giro (`girar_numero`, `rifa_respaldo`, `girar_remoto`) y de `resultados_publicos`; nunca en una consulta aparte (su momento delataría el giro).

**Números de prueba.** `participantes.es_prueba`: sale del pozo, del respaldo, de `conteos_publicos` y de la cobertura de `resumen_stock`, pero sigue en la hoja (gris, badge "De prueba").
No es `activo` (presente/ausente). `marcar_prueba` no anula nada; `borrar_participantes` se niega con quien tiene un resultado vigente y devuelve sus números.

**Arranque público en un viaje.** `estado_publico()` (anon) devuelve sorteo + pozo + conteos + ganadores + premio de respaldo reutilizando las funciones existentes. `RuletaSesion.cargarTodo`
la usa (`EstadoPublicoService`) y, si falla por lo que sea, cae en silencio al camino antiguo. `auth.inicializar()` ya no bloquea el arranque. El sondeo pide el sorteo **una vez** por ciclo y lo
comparte con `refrescar` y `revisarSolicitud` (guardas distintas a propósito: la solicitud remota llega con la tarjeta abierta). Un refresco fallido reintenta a 800 ms y 2 s; tres fallos →
chip discreto "Sin conexión" en la presentación.

**Panel.** Arranque con menos viajes en serie (`Promise.all` en `admin-contexto` y `numeros`; `categoriasConPremiosYVigentes` evita una consulta duplicada a `resultados`).
Pantalla **Premios** (`features/admin/premios`, lazy; ruta junto a Categorías): todos los premios del sorteo agrupados por categoría, editar, mover (`mover_premio`), borrar (`borrar_premio(s)`),
y pestaña **Catálogo** (editar/desactivar artículos, fijar íconos). Un premio con unidades entregadas no se mueve ni se borra (lo impone la base). El modal de categoría sigue igual salvo el selector de ícono.
**Imprimir números** (`/admin/numeros/imprimir`, fuera del shell): 2×5 por hoja A4, blanco y negro, **sin categoría**; el armado es una función pura (`shared/utils/imprimir-numeros.ts`).

**Presentación.** La barra son dos elementos (chip Habilitada/Bloqueada + `···`); el menú de 208 px agrupa Sonido, Pantalla completa, Atajos y "Entrar como admin"/"Ir al panel" (tenue).
Con el menú abierto `Espacio` lo cierra y no gira.

## Ronda 5 — el motor se INVIERTE (premio primero)

> **Cambio de sentido — léelo antes de tocar el giro.** Las rondas 3 y 4 sorteaban un **número** al azar, miraban su categoría y sacaban un **premio** al azar de esa categoría
> (`girar_numero`). La ronda 5 lo hace **al revés**: el sorteo tiene una **cola de premios** ordenada; el que va a la cabeza se **anuncia antes del giro**, y el giro elige un
> **nombre** al azar de la **categoría de ese premio** (`girar_premio_actual`). Es la misma relación leída al revés, pero solo esta permite anunciar el premio antes.
> Quien lea esto en marzo y vea `girar_numero`, `numeros_en_juego`, `renumerar_sorteo`… en la base: siguen ahí, **deprecadas**, para poder revertir el frontend. No se usan.

```
ANTES (ronda 3-4):  número al azar   → su categoría → premio al azar de esa categoría   girar_numero(sorteo)
AHORA (ronda 5):    premio de la cola → su categoría → nombre al azar de esa categoría   girar_premio_actual(sorteo)
```

### La cola se CALCULA, no se almacena
- `premios.orden_cola` (entero, orden **global**; `null` = al final por `(categoria.orden, premio.orden)`). `premios.orden` es por categoría y no sirve para una cola global.
- `ruleta._cola(sorteo)` (interna) devuelve **una fila por UNIDAD**: un premio con `cantidad = 4` ocupa 4 filas seguidas (`unidad_indice` 1..4). `entregado` = la unidad ya cuenta entre
  los resultados vigentes (las unidades 1..n son las entregadas); `elegibles` = presentes, no de prueba, de su categoría (activa) y sin premio ya (salvo `permitir_repetidos`).
- `cola_premios(sorteo)` = `_cola` para el **admin** (lleva `categoria_id`). `premio_actual(sorteo)` = primera unidad pendiente **con elegibles** (interna). `fijar_orden_cola(ids[])`
  escribe `orden_cola = 0,1,2…`; los premios del sorteo que no vengan en la lista van detrás.
- Como la cola solo **deriva** de `orden_cola` y de los resultados vigentes, **no puede desincronizarse**: `marcar_ausente()` anula el resultado y la unidad vuelve **sola a la cabeza**
  (su `orden_cola` no cambió y deja de estar entregada). No se tocó `marcar_ausente`; hay una prueba que lo demuestra.

### Salto automático (RE-10)
Un premio cuya categoría no tiene elegibles **nunca es el actual**: se salta en silencio y el proyector anuncia el siguiente. Si quedan unidades pero ninguna tiene elegibles, el giro
falla con `SIN_PARTICIPANTES_ELEGIBLES`; si no queda nada, `SIN_PREMIOS_EN_COLA`. El aviso temprano está en **Premios** (columna «Elegibles» y banner) y en **Control en vivo** («se saltará»).

### `girar_premio_actual(sorteo)`
Pasos: sorteo activo `for update` (serializa dos presentaciones) → no modo respaldo → ruleta habilitada → cabeza de la cola → participante al azar de su categoría → `resultados`
(mismos campos y snapshots; `numero_participante` = lo que haya) → `ya_gano` → re-bloqueo automático → devuelve ganador **y el próximo premio** (`proximo_descripcion`, `proximo_icono`).
`girar_remoto` conserva su contrato (reclama la petición del admin y gira en un viaje; 0 filas sin petición) y solo cambia a quién llama. `rifa_respaldo` no cambió: el premio lo elige
el admin y se sortea entre **todos** los presentes.

### Qué ve `anon` ahora (RE-09 / RE-16)
`estado_publico` v2 **rompe a propósito** la promesa de la ronda 4 («no devuelve nombres de quien sigue en juego») **en la mitad**:
- **Sí** devuelve: `premio_actual` (descripción, valor, ícono, unidad X de N), `elegibles` (**solo nombres** y `participante_id`, de la categoría de ese premio, **barajados**), `ganadores`
  (8 s por detrás, **sin número**), `premio_respaldo`. En modo respaldo `premio_actual` es `null` y `elegibles` son todos los presentes.
- **Nunca** devuelve: `categoria_id`/`categoria_nombre` (ni del premio, ni del participante, ni en `ganadores`), `nota`, `ya_gano`, `activo`, `es_prueba`, `numero`, la lista completa, ni
  los contadores (`conteos`, `numeros` desaparecen). `anon` sigue sin `select` sobre `participantes`.
- **Límite técnico que no se puede cerrar:** si el proyector anuncia el premio y la tira gira entre los nombres de su categoría, la sala **ve qué grupo puede ganar cada premio**. Cuantas
  menos categorías, menos se nota. La prueba SQL `RE-09/RE-16` (como `anon`, recorre todo el JSON) es la que decide si se despliega.
- `resultados_publicos(uuid, integer)` sigue devolviendo `numero_participante` (no se cambió su firma); la interfaz no lo usa y `estado_publico` lo recorta.

### Frontend de la ronda 5
- `RuletaSesion` lee `estado_publico` v2 (`premioActual`, `numeros` = elegibles con `etiqueta` = nombre). Se **quitó** el camino de respaldo al estilo viejo (`numeros_en_juego` + conteos):
  ya no puede funcionar. **Regla de privacidad intacta:** el ganador vive en una variable local hasta que termina la animación; la cabecera cambia de premio **al cerrar la tarjeta**, no antes
  (si cambiara durante la revelación delataría que el giro terminó). Las pantallas secundarias solo recargan cuando cambia el listado público (8 s) o llega un Broadcast.
- La tira (`app-tira-numeros`, **no se renombró**: E15) pinta `etiqueta` en dos líneas con recorte `…`, ficha mínima 160 px. `SegmentoNumero.numero` quedó deprecado.
- Presentación: cabecera «Se sortea ahora» + ícono + premio + valor; la categoría no aparece. Control en vivo: tarjeta del premio actual, cola (12 + «ver todos»), «se saltará» y **«Sortear este ahora»**
  (mueve ese premio a la cabeza con `fijar_orden_cola`; solo con elegibles). Premios: pestaña **Orden del sorteo** (flechas, arrastrar, «Mezclar al azar», Guardar) y columna **Elegibles**.
- Participantes: **«Mover a categoría»** en la barra de la selección (una sola consulta `.in('id', ids)` con rollback optimista); desaparecen la columna Nº, los rangos y «Renumerar».
  `/admin/numeros/imprimir` redirige a Participantes; `numeros-imprimir` queda marcado DEPRECATED.

# Supabase — Ruleta CSD

Proyecto: **`csd-core`** · Schema: **`ruleta`** (nuevo, aislado del resto).

## 1. Orden de las migraciones

Ejecútalas **una vez y en este orden** en el SQL editor de Supabase:

| # | Archivo | Qué hace |
|---|---------|----------|
| 1 | `sql/20261203_01_ruleta_schema.sql` | Schema, tablas, RLS, grants, `resultados_publicos()` y `girar()` |
| 2 | `sql/20261203_02_ruleta_seed_admin.sql` | Alta del único admin (`tecnologia@constructorasd.com`) |
| 3 | `sql/20261203_03_ruleta_activar_sorteo.sql` | `activar_sorteo()` y `finalizar_sorteo()` (atómicas) |
| 4 | `sql/20261203_04_premios.sql` | **Ronda 2.** Tabla `premios` (+ backfill desde las columnas antiguas), `resultados.premio_id/premio_cantidad_indice/anulado*`, `preseleccion.premio_id` (índice único parcial), `premios_disponibles()`, `fijar_preseleccion()`, `resultados_publicos()` con premio y sin anulados |
| 5 | `sql/20261203_05_habilitador.sql` | **Ronda 2.** `sorteos.giro_habilitado` / `auto_bloquear_tras_giro`, `girar_premio(p_premio_id)` y `girar(p_categoria_id)` como envoltorio deprecado |
| 6 | `sql/20261203_06_realtime_publicacion.sql` | **Ronda 2.** Añade `ruleta.sorteos`, `categorias` y `premios` a `supabase_realtime` (idempotente) |
| 7 | `sql/20261203_07_reiniciar_sorteo.sql` | **Ronda 2.** `reiniciar_sorteo()` (anula, no borra; solo admin) |

Todas son **aditivas y repetibles** (`if not exists`, `create or replace`, backfill protegido): ninguna borra columnas ni datos.
Las columnas antiguas (`categorias.premio_*`, `sorteos.permitir_giro_publico`) quedan *deprecadas* con `comment on column`;
`premio_descripcion` pasa a admitir `null` (relajar una restricción es compatible hacia atrás).

> **Orden de despliegue de la ronda 2:** ejecuta 04 → 07 en el SQL editor **y después** despliega el frontend. Entre la 04 y el
> despliegue la preselección del frontend antiguo no funciona (la restricción `unique(categoria_id)` se sustituye por el índice
> por premio). Por qué `girar_premio` y no `girar(p_premio_id)`: Postgres no admite dos funciones `girar(uuid)`.

> Antes del paso 2: si el correo no existe en **Authentication → Users**, créalo ahí (Add user, con contraseña). El seed
> falla con un mensaje claro si no lo encuentra. La pertenencia a `ruleta.admins` es lo **único** que da acceso de
> administrador en esta app; ser usuario del SGC no da nada aquí y viceversa.

## 2. Exponer el schema `ruleta`

**Supabase → Settings → API → Exposed schemas** → añade `ruleta` y guarda.

Sin esto PostgREST no sirve el schema y todas las consultas devuelven `404 / PGRST106`.

Ten en cuenta que esto expone el schema **a todo el proyecto**: lo que protege los datos es **RLS** (y los grants),
no el hecho de que el schema esté “escondido”. Por eso todas las tablas tienen RLS activada y `preseleccion`,
`resultados` y `admins` no tienen ningún privilegio para `anon`.

## 3. Cliente Angular

El cliente se crea con `db: { schema: 'ruleta' }` (`src/app/core/supabase/supabase.client.ts`), de modo que
**todas** las llamadas `from()` y `rpc()` van a `ruleta` sin repetir `.schema('ruleta')`. Si en algún sitio usas
otro schema, indícalo explícitamente.

Variables de build: `SUPABASE_URL` y `SUPABASE_ANON_KEY` (ver `.env.example`). La **service role key no se usa y
no debe aparecer en este repo**.

## 4. Modelo de seguridad en una línea

| Quién | Qué puede |
|-------|-----------|
| `anon` | Leer sorteos / categorías / **premios** / participantes **del sorteo activo**; llamar `resultados_publicos()` y `premios_disponibles()`; llamar `girar_premio()` (solo pasa si el sorteo tiene `giro_habilitado = true`; **no exige cuenta**) |
| `authenticated` + admin | Todo, vía RLS (`ruleta.es_admin()`) |
| `authenticated` sin ser admin | Igual que anon (no está en `ruleta.admins`) |

`girar_premio()` es `security definer`: valida premio activo, categoría y sorteo activos, **habilitador**, unidades restantes, decide el
ganador, bloquea el sorteo (`FOR UPDATE`) contra giros dobles, marca `ya_gano`, consume la preselección del premio, guarda el
resultado (con premio y unidad) y, si `auto_bloquear_tras_giro`, vuelve a bloquear la ruleta. Nunca devuelve `fue_preseleccionado`.

### Verificación: solo un admin puede cambiar el habilitador

`giro_habilitado` es una columna de `ruleta.sorteos`. Para escribirla hace falta `update` sobre la tabla: `anon` solo tiene `select`,
y para `authenticated` la única política de escritura es `sorteos_admin_all` (`es_admin()`). Comprobado en una base de datos de
prueba (PGlite con los scripts 01–07 y roles `anon`/`authenticated`): `anon` recibe *permission denied* al hacer `update`/`insert` en
`sorteos` y `premios`, y *permission denied* al ejecutar `reiniciar_sorteo` y `fijar_preseleccion`; un `authenticated` no admin
actualiza 0 filas. Compruébalo también en el proyecto real:

```sql
select grantee, privilege_type from information_schema.role_table_grants
where table_schema = 'ruleta' and table_name in ('sorteos','premios') and grantee = 'anon';   -- solo SELECT
select policyname, roles, cmd from pg_policies where schemaname = 'ruleta' and tablename = 'sorteos';
```

## 5. Cómo verificar RLS (checklist)

Con la sesión **cerrada** (o con la anon key desde `curl`/Postman):

- [ ] `select * from ruleta.preseleccion` → **error de permisos o 0 filas**.
- [ ] `select * from ruleta.resultados` → **error de permisos o 0 filas**.
- [ ] `select * from ruleta.admins` → **error de permisos o 0 filas**.
- [ ] `select * from ruleta.sorteos` → solo el sorteo `activo` (o 0 filas si no hay ninguno).
- [ ] `select ruleta.activar_sorteo('<id>')` → `permission denied`.
- [ ] `select * from ruleta.girar_premio('<premio>')` con `giro_habilitado = false` → `GIRO_BLOQUEADO`.
- [ ] `update ruleta.sorteos set giro_habilitado = true` → `permission denied`.
- [ ] `select ruleta.reiniciar_sorteo('<id>')` y `select ruleta.fijar_preseleccion('<premio>','<persona>')` → `permission denied`.
- [ ] `select * from ruleta.premios_disponibles('<categoria>')` → premios con `restantes` (sin necesidad de sesión).
- [ ] `select * from ruleta.resultados_publicos('<sorteo>')` → devuelve filas **sin** columna `fue_preseleccionado`.

Con la sesión del admin: todo lo anterior debe funcionar y `resultados` debe mostrar `fue_preseleccionado`.

Con HTTP (anon key): `GET {SUPABASE_URL}/rest/v1/preseleccion` con cabecera `Accept-Profile: ruleta` debe fallar.

## 6. Notas de comportamiento

- `resultados_publicos()` solo devuelve giros con más de **8 s** de antigüedad: una pantalla secundaria que consulte
  justo tras un giro no adelanta el ganador antes de que termine la animación (máx. 7,5 s) de la pantalla principal.
- La preselección se **consume** con el siguiente giro de esa categoría (si la persona ya no es elegible, el giro es
  aleatorio y la preselección igualmente se gasta).
- Hay un único sorteo `activo` a la vez (índice único parcial). `activar_sorteo()` finaliza el anterior en la misma
  transacción.

- **Premios y reinicio:** `premios_disponibles()` y `resultados_publicos()` ignoran los resultados `anulado`. `reiniciar_sorteo()` no
  borra nada. Por premio solo se restaura la preselección consumida **más antigua** (una pendiente por premio) y solo si no hay otra
  pendiente.
- **Realtime:** el cliente usa `postgres_changes` sobre `sorteos`/`categorias`/`premios` (migración 06) **y** un sondeo de 5 s; si
  Realtime no está disponible la app sigue funcionando con el sondeo.

## 7. Edge Function `leer-listado` (leer fotos de listados)

Archivo: `supabase/functions/leer-listado/index.ts`. Recibe `{ imagen: <base64>, mime }`, la envía a un modelo de visión y devuelve
**solo un arreglo JSON de nombres**. Cada llamada cuesta dinero, por eso:

- exige un JWT válido **y** que el usuario esté en `ruleta.admins` (si no: 401/403);
- rechaza imágenes de más de ~8 MB (el frontend ya reduce a 2000 px de lado mayor y rechaza archivos > 8 MB);
- no registra ni guarda la imagen ni los nombres.

### Configurar el secreto (la clave NUNCA va en el repo, en Vercel ni en el frontend)

```bash
supabase secrets set ANTHROPIC_API_KEY=<tu-clave> --project-ref jeeqhgccqefbqilntcpu
# opcional: otro modelo de visión (por defecto claude-haiku-5-5)
supabase secrets set VISION_MODEL=claude-haiku-5-5 --project-ref jeeqhgccqefbqilntcpu
```

(También en el panel: **Edge Functions → Secrets**.) `SUPABASE_URL` y `SUPABASE_ANON_KEY` ya los inyecta Supabase en las funciones.

### Desplegar

```bash
supabase functions deploy leer-listado --project-ref jeeqhgccqefbqilntcpu
```

Deja activada la verificación de JWT (por defecto). Para probar: inicia sesión en el panel y usa *Participantes → Importar lista → Subir foto*.

### Coste aproximado

Una foto reducida a 2000 px son del orden de 2–3 mil tokens de entrada más unos cientos de salida (una lista de ~50 nombres): con un
modelo pequeño de visión es del orden de **céntimos de dólar o menos por foto**. Un PDF escaneado envía una imagen por página (máx. 5).
Consulta el precio vigente del modelo configurado antes del evento; el coste está acotado por el límite de tamaño y por exigir admin.

---

## 8. Migraciones de la ronda 3 (08–15)

Se ejecutan **en este orden**, después de `01`–`07`. Todas son aditivas y repetibles (no se borra ninguna columna ni función).

| # | Archivo | Qué hace |
|---|---|---|
| 08 | `20261209_08_numeros.sql` | `participantes.numero` + `sorteo_id` (trigger), backfill, índice único por sorteo, quita el acceso público a `participantes`, `renumerar_sorteo`, `mover_numeros`, `asignar_numero`, `resultados.numero_participante` |
| 09 | `20261209_09_articulos.sql` | Catálogo `articulos` (solo admin) + `premios.articulo_id` + backfill |
| 10 | `20261209_10_giro_por_numero.sql` | `numeros_en_juego`, `girar_numero`, `conteos_publicos`, `resultados_publicos(sorteo, límite)` sin categoría (la de 1 argumento queda como envoltorio deprecado con `categoria_nombre` = null); añade `resultados.es_respaldo` y `sorteos.respaldo_premio_id` |
| 11 | `20261209_11_ausente.sql` | `anulado_motivo`, `marcar_ausente`, `reiniciar_sorteo` actualizado, default `auto_bloquear_tras_giro = false` (solo sorteos nuevos), comentarios DEPRECATED de la preselección |
| 12 | `20261209_12_respaldo.sql` | `premios_sobrantes`, `numeros_respaldo`, `rifa_respaldo` |
| 13 | `20261209_13_stock.sql` | `stock_premios`, `resumen_stock` (solo admin) |
| 14 | `20261209_14_giro_remoto.sql` | `sorteos.giro_solicitud/giro_atendido/giro_solicitado_en`, `solicitar_giro` (admin; también habilita la ruleta), `reclamar_giro` (deprecada) |
| 15 | `20261209_15_girar_remoto.sql` | `girar_remoto`: la presentación reclama la petición del admin y gira en la misma transacción (0 filas si nadie lo pidió) |

**Despliegue:** primero el SQL (08→13), después el frontend. El frontend nuevo no funciona sin 08–13, y el antiguo (ronda 2) deja de ver
`participantes` en la pantalla pública en cuanto se ejecuta la 08.

**Pruebas:** `npm run test:sql` ejecuta todas las migraciones dos veces en PGlite (Postgres en memoria con roles `anon`/`authenticated`) y
comprueba backfills, permisos de `anon`, el pozo, el giro, la ausencia, el respaldo, la numeración y el inventario.
(La migración `01` no se repite en la segunda pasada: su `create or replace` de `resultados_publicos` ya no cabe tras la `04`.)

**Deprecado, no borrado:** `girar_premio(uuid)`, `girar(uuid)`, `resultados_publicos(uuid)`, la tabla `preseleccion` y `fijar_preseleccion`.
Recomendación futura: `revoke execute … from anon` sobre `girar_premio`/`girar` cuando ya no queden clientes antiguos.

---

## 9. Migraciones de la ronda 4 (16–19)

Se ejecutan **en este orden**, después de `08`–`15`, en el SQL editor de `csd-core`. Aditivas y repetibles. **Despliega primero el SQL y después el frontend**
(el frontend nuevo lee `estado_publico` y los campos `icono`; si la RPC `estado_publico` aún no existe cae solo al camino antiguo, pero el resto de pantallas nuevas
necesita 16–19).

| # | Archivo | Qué hace |
|---|---|---|
| 16 | `20261210_16_es_prueba.sql` | `participantes.es_prueba` (+ índice parcial). `numeros_en_juego`, `numeros_respaldo`, `conteos_publicos` y `resumen_stock` filtran `not es_prueba`. `marcar_prueba(uuid[], boolean)` y `borrar_participantes(uuid[])` (se niegan los que tienen un resultado vigente y devuelven sus números) |
| 17 | `20261210_17_iconos.sql` | `articulos.icono` y `premios.icono` (texto libre, sin `check`: una clave desconocida cae al genérico en el frontend). `girar_numero`, `rifa_respaldo`, `girar_remoto`, `resultados_publicos(uuid, integer)`, `stock_premios` y `premios_sobrantes` devuelven `icono` **al final** de su `returns table`. El valor es el del **premio** (copia), no el del catálogo |
| 18 | `20261210_18_premios_admin.sql` | `mover_premio`, `borrar_premio`, `borrar_premios` (se niegan con `PREMIO_CON_RESULTADOS` si hay resultados vigentes), `borrar_articulo` (desactiva si algún premio lo usa). `articulos` ya tenía RLS de admin para todo (migración 09): no hace falta ninguna policy nueva |
| 19 | `20261210_19_estado_publico.sql` | `estado_publico(uuid default null) returns jsonb`: sorteo + `numeros` + `conteos` + `ganadores` + `premio_respaldo` + `servidor_en` en **un solo viaje**. Reutiliza las funciones públicas (hereda `es_prueba` y el retraso de 8 s); concedida a `anon` |

**Códigos de error nuevos** (traducidos en `giro.service.ts`): `PREMIO_CON_RESULTADOS`, `CATEGORIA_OTRO_SORTEO`, `CATEGORIA_IGUAL`.

**Funciones con la firma de retorno ampliada (17).** Postgres no permite cambiar el tipo de retorno con `create or replace`, así que la 17 hace `drop function if exists`
+ `create function` (misma firma de argumentos, mismos permisos) para `girar_numero`, `rifa_respaldo`, `girar_remoto`, `resultados_publicos(uuid, integer)`,
`stock_premios` y `premios_sobrantes`. No es un borrado: la función sigue existiendo con una columna más. Consecuencia práctica: **las migraciones 04, 10, 12, 13 y 15
no se pueden volver a ejecutar después de la 17** (recrearían las firmas antiguas). En producción nadie las vuelve a ejecutar; en `npm run test:sql` la segunda pasada
las salta (junto con la 01). Las nuevas (16–19) sí se repiten siempre.

**Privacidad de `estado_publico`.** La llama `anon`. `numeros` lleva solo `participante_id` y `numero`; `ganadores` lleva lo mismo que `resultados_publicos` (nombre sí,
categoría no, 8 s por detrás). El sorteo viaja con los mismos campos que el `select *` de hoy. Hay una prueba que compara campo por campo contra las llamadas separadas.

**Pruebas.** `npm run test:sql` (21 pruebas): `es_prueba` en las cuatro funciones por separado, `marcar_prueba`, `borrar_participantes` con un ganador dentro, el `icono` en
el giro/respaldo/remoto/público (y que la de 1 argumento sigue igual), `mover_premio`/`borrar_premio(s)`/`borrar_articulo` con y sin entregados, y `estado_publico`
(identidad con las llamadas separadas, modo respaldo, sin sorteo activo, retraso de 8 s y que no contiene nombres ni categorías).

**Deprecado, no borrado:** nada nuevo. Las funciones y columnas de rondas anteriores siguen en su sitio.

## 10. Migraciones de la ronda 5 (20–23)

Se ejecutan **en este orden**, después de `08`–`19`, en el SQL editor de `csd-core`. Aditivas y repetibles. **Despliega primero el SQL y después el frontend**: el frontend nuevo
necesita `estado_publico` v2 y `girar_premio_actual` (no hay camino de respaldo al estilo viejo). **Revertir:** el frontend de la ronda 4 NO funciona con la 21/22 aplicadas (`estado_publico` y `girar_remoto` cambiaron de forma). Para volver atrás hay que re-ejecutar `20261210_19_estado_publico.sql` (recrea la v1) y la sección `girar_remoto` de `20261210_17_iconos.sql`, y desplegar el frontend de `53b9174`; `girar_numero` y compañía siguen vivas, así que ese frontend vuelve a girar.

| # | Archivo | Qué hace |
|---|---|---|
| 20 | `20261210_20_cola_premios.sql` | `premios.orden_cola` (+ backfill idempotente `categoria.orden × 1000 + premio.orden` + índice). `_cola` (interna), `cola_premios(sorteo)` (**solo admin**), `premio_actual(sorteo)` (interna: primera unidad pendiente con elegibles), `fijar_orden_cola(uuid[])` (solo admin) |
| 21 | `20261210_21_giro_por_premio.sql` | **El motor:** `girar_premio_actual(sorteo)` (concedida a `anon`, como `girar_numero`). `girar_remoto` se recrea con `drop + create` (nuevo tipo de retorno: `premio_icono`, `proximo_*`; mismo contrato). `comment on function … DEPRECATED` en `girar_numero`, `numeros_en_juego`, `renumerar_sorteo`, `mover_numeros`, `asignar_numero` |
| 22 | `20261210_22_estado_publico_v2.sql` | `estado_publico` v2 (misma firma): `premio_actual`, `elegibles` (nombres, barajados), `ganadores` (sin número), `premio_respaldo`. **Sin** `conteos`/`numeros`, **sin** categorías. Ver «Qué ve `anon`» en `ARQUITECTURA.md` |
| 23 | `20261210_23_deprecar_numeros.sql` | `comment on column participantes.numero` (DEPRECADO) y `comment on function` en `conteos_publicos`, `girar_numero`… **No borra nada** |

**Códigos de error nuevos** (traducidos en `giro.service.ts`): `SIN_PREMIOS_EN_COLA` («No quedan premios por sortear.»), `SIN_PARTICIPANTES_ELEGIBLES` («No queda nadie que pueda ganar este premio…»).
`mapearErrorGiro` prueba primero el código más largo (`SIN_PARTICIPANTES_ELEGIBLES` contiene a `SIN_PARTICIPANTES`).

**Permisos.** `cola_premios` y `fijar_orden_cola`: solo `authenticated` + `es_admin()` (llevan `categoria_id`). `_cola` y `premio_actual` no tienen `grant` (las llaman otras funciones
`security definer`). `girar_premio_actual`, `girar_remoto` y `estado_publico`: `anon` + `authenticated`.

**`resumen_stock` y compañía** no cambian. **Re-ejecución:** 21 y 22 son repetibles (`create or replace` / `drop + create`). Las migraciones 15 y 17 recrean `girar_remoto` con la firma antigua: **no las vuelvas a ejecutar después de la 21** (en `npm run test:sql` la segunda pasada deja la 21 al final, así que el resultado es correcto).

**Pruebas.** `npm run test:sql` (32): cola por unidades, `elegibles` (prueba/ausente/ya ganó/`permitir_repetidos`), salto, `fijar_orden_cola`, el motor (cabeza de la cola, ganador siempre de su
categoría ×20, sin repetir, sin prueba/ausente, bloqueada/respaldo/no activo, `proximo_*`), `marcar_ausente` → cabeza, `girar_remoto`, y **`estado_publico` como `anon` sin categorías, números, notas ni flags**.

### 24 · Preferenciales y premios premium (`20261210_24_preferenciales.sql`)
`participantes.preferencial` y `premios.premium` (booleanos, por defecto `false`). `girar_premio_actual` (mismo cuerpo que la 21) elige al ganador **ponderado** cuando el premio es premium: cada elegible recibe la clave `-ln(1-random())/peso`
y gana la menor; peso **5** para un preferencial y **1** para el resto (≈ 71 % para un preferencial entre 3 elegibles con 1 preferencial). Un premio normal se sortea exactamente igual que antes. **No es exclusivo**: los demás siguen pudiendo ganar.
Los flags no salen por `estado_publico` ni por ninguna función pública, y `anon` no lee `participantes`. Aviso: `premios.premium` sí es legible por `anon` vía REST directa (los premios son legibles); no revela a quién favorece. El peso 5 es una constante en la función (`c_peso_preferencial`).

### 25 · `girar_remoto` sin esperas (`20261210_25_girar_remoto_sin_espera.sql`)
Con varias presentaciones abiertas, todas intentan reclamar la misma orden de giro. Las que perdían la carrera esperaban el bloqueo de la fila del sorteo y el servidor las cortaba con un **500** (era el «500 puntual» anotado en el HANDOFF). Ahora la reclamación usa `for update skip locked`: la que llega tarde sale al instante con 0 filas. Misma firma y mismo contrato. Probado en producción con 8 llamadas simultáneas: 1 gira, 7 devuelven `[]` en <1 s, todas con 200.


# Supabase — Ruleta CSD

Proyecto: **`csd-core`** · Schema: **`ruleta`** (nuevo, aislado del resto).

## 1. Orden de las migraciones

Ejecútalas **una vez y en este orden** en el SQL editor de Supabase:

| # | Archivo | Qué hace |
|---|---------|----------|
| 1 | `sql/20261203_01_ruleta_schema.sql` | Schema, tablas, RLS, grants, `resultados_publicos()` y `girar()` |
| 2 | `sql/20261203_02_ruleta_seed_admin.sql` | Alta del único admin (`tecnologia@constructorasd.com`) |
| 3 | `sql/20261203_03_ruleta_activar_sorteo.sql` | `activar_sorteo()` y `finalizar_sorteo()` (atómicas) |

Todas son **aditivas**: solo crean objetos nuevos dentro de `ruleta`. Ninguna borra ni altera nada existente.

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
| `anon` | Leer sorteos / categorías / participantes **del sorteo activo**; llamar `resultados_publicos()`; llamar `girar()` (solo pasa si el sorteo tiene `permitir_giro_publico = true`) |
| `authenticated` + admin | Todo, vía RLS (`ruleta.es_admin()`) |
| `authenticated` sin ser admin | Igual que anon (no está en `ruleta.admins`) |

`girar()` es `security definer`: decide el ganador, bloquea el sorteo (`FOR UPDATE`) contra giros dobles, marca
`ya_gano`, consume la preselección y guarda el resultado. Nunca devuelve `fue_preseleccionado`.

## 5. Cómo verificar RLS (checklist)

Con la sesión **cerrada** (o con la anon key desde `curl`/Postman):

- [ ] `select * from ruleta.preseleccion` → **error de permisos o 0 filas**.
- [ ] `select * from ruleta.resultados` → **error de permisos o 0 filas**.
- [ ] `select * from ruleta.admins` → **error de permisos o 0 filas**.
- [ ] `select * from ruleta.sorteos` → solo el sorteo `activo` (o 0 filas si no hay ninguno).
- [ ] `select ruleta.activar_sorteo('<id>')` → `permission denied`.
- [ ] `select * from ruleta.girar('<categoria>')` con `permitir_giro_publico = false` → `NO_AUTORIZADO`.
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

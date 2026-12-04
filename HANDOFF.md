# HANDOFF — Ruleta CSD

**Estado (2026-12-04): ronda 2 DESPLEGADA en producción** (commit `3d4bc68`; SQL 04–07 aplicadas a `csd-core`; Edge Function `leer-listado` desplegada).
https://ruleta.constructorasd.com
**Pendiente de Xaviel:** `supabase secrets set ANTHROPIC_API_KEY=…` (sin él la lectura de fotos devuelve SERVICIO_NO_CONFIGURADO).

## Base (ronda 1)
- App Angular 22 (standalone, signals, PWA): vista pública `/`, presentación `/presentacion`, panel `/admin/*`.
- Supabase `csd-core` (ref `jeeqhgccqefbqilntcpu`): migraciones `sql/…_01`, `…_02`, `…_03` aplicadas; admin
  `tecnologia@constructorasd.com` en `ruleta.admins`; schema `ruleta` expuesto (PostgREST: `public, graphql_public, sgc, web, ruleta`).
- GitHub: `techcsd/ruleta-csd` (rama `main`). Vercel (team CSD, proyecto `ruleta-csd`): `SUPABASE_URL` y `SUPABASE_ANON_KEY`,
  dominio `ruleta.constructorasd.com`. `.env` local (gitignored). La service role key no se usa ni está en el repo.

## Ronda 2 (en el árbol de trabajo, sin commit)
Premios múltiples con cantidad · habilitador de giros · corrección del tiempo real (sondeo + Realtime) · importación
(Excel/CSV/Word/PDF/foto) con revisión · reinicio de resultados (anula, no borra) · paleta multi-matiz y etiquetas legibles ·
esqueletos y movimiento · claridad de "participa" + acción masiva. Detalle en `docs/ARQUITECTURA.md` y `docs/OPERACION.md`.

### Pasos de despliegue (YA HECHOS salvo el secreto)
1. **SQL** (SQL editor de Supabase, uno por uno): `sql/20261203_04_premios.sql`, `_05_habilitador.sql`,
   `_06_realtime_publicacion.sql`, `_07_reiniciar_sorteo.sql`. Son repetibles. Comprobado en un Postgres de prueba (PGlite) con los
   scripts 01–07, incluyendo permisos de `anon`.
2. Confirmar que `ruleta.sorteos`, `categorias` y `premios` están en la publicación Realtime (la 06 lo hace; verifica en
   *Database → Replication*).
3. **Edge Function** (solo para leer fotos): `supabase secrets set ANTHROPIC_API_KEY=…` y
   `supabase functions deploy leer-listado --project-ref jeeqhgccqefbqilntcpu` (ver `docs/SUPABASE.md` §7).
4. Desplegar el frontend (commit + push a `main` → Vercel). Hacerlo **después** del SQL.
5. Probar a mano con el checklist de abajo.

## Verificado en local (ronda 2)
- `npm run build` (producción) OK; `npm test`: 71 pruebas OK (parsers xlsx/docx/pdf, revisión/dedup, cantidades restantes,
  decisión del sondeo, paleta, geometría de etiquetas, giro).
- SQL 04–07 ejecutadas dos veces en PGlite (idempotencia), giro con preselección, auto-bloqueo, agotado, wrapper deprecado,
  reinicio (anula, ya_gano, preselección, habilitador), permisos de `anon`.
- Navegador real (Edge headless) contra un mock de PostgREST: activar sorteo → rueda en ~5 s; habilitar → botón en ~5 s;
  bloquear → desaparece; red cortada 30 s → se recupera sola; giro con "(1 de 2)", chips, cambio de categoría con transición,
  presentación, Control en vivo (móvil), Sorteos → Reiniciar, Resultados (anulados), Participantes (masivo/filtros) e Importar
  (xlsx → columna → revisión → confirmar).

## NO verificado (hacer en persona)
1. Las pruebas de tiempo real contra **Supabase real** (Realtime `postgres_changes`, publicación, RLS en vivo): en local solo se
   probó el sondeo (el mock no tiene WebSocket).
2. Lectura de **fotos / PDF escaneados** (necesita la clave y la función desplegada; el parser de la respuesta no tiene prueba).
3. Login real en `/admin/login`, Control en vivo desde el móvil con datos móviles, proyector real (sonido, `F`, `R`, `L`).
4. Importar un `.docx`/`.pdf` reales de la empresa (probado con archivos mínimos generados en memoria).

## Notas técnicas
- Cliente Supabase con `db.schema = 'ruleta'`, y un `fetch` con límite de 60 s (nada se queda colgado con la red caída).
- `RuletaSesion` (provista por pantalla) concentra el flujo del giro y el sondeo/Realtime. **Privacidad:** las pantallas secundarias solo
  recargan participantes cuando cambia `resultados_publicos()` (retrasado 8 s) o llega el aviso Broadcast: un sondeo ciego delataría
  al ganador (desaparece de la rueda a mitad de la animación).
- `girar_premio(premio)` (no `girar(premio)`: Postgres no admite dos `girar(uuid)`); `girar(categoria)` queda deprecado como envoltorio.
- `resultados` nunca se borra: se anula. Todo conteo filtra `not anulado`.
- `.xls` antiguo no se importa (ver decisiones); `exceljs` arrastra un aviso `moderate` de `uuid` en `npm audit` (no explotable aquí: no se
  llama a uuid con buffer).
- `scripts/set-env.mjs` genera `src/environments/environment.generated.ts` desde `process.env`/`.env` antes de start/build/test.
- Para limpiar un sorteo de prueba: *Sorteos → Reiniciar resultados* (o pasarlo a `borrador` y borrarlo).

## Pendiente / ideas
- Prueba end-to-end contra la BD real con Playwright (hoy: unitarias + el arnés local de esta ronda, que no está en el repo).
- Prueba unitaria del parser de la Edge Function (`extraerNombres`) en un runner de Deno.
- Soporte `.xls` si hiciera falta (SheetJS desde su CDN oficial; el paquete de npm está desactualizado).
- Aviso de “nueva versión” solo se ve en producción (el service worker está desactivado en dev).

# HANDOFF — Ruleta CSD

**Estado (2026-12-03): desplegado en producción.** https://ruleta.constructorasd.com

## Qué está hecho
- App Angular 22 (standalone, signals, PWA): vista pública `/`, presentación `/presentacion`, panel `/admin/*`
  (control en vivo, sorteos, categorías, participantes, preselección, resultados).
- Supabase `csd-core` (ref `jeeqhgccqefbqilntcpu`): migraciones `sql/…_01`, `…_02`, `…_03` aplicadas; admin
  `tecnologia@constructorasd.com` en `ruleta.admins`; schema `ruleta` expuesto (PostgREST: `public, graphql_public, sgc, web, ruleta`).
- GitHub: `techcsd/ruleta-csd` (rama `main`). Acceso de escritura de `XavielT` vía invitación de colaborador (aceptada).
- Vercel (team CSD, proyecto `ruleta-csd`): variables `SUPABASE_URL` y `SUPABASE_ANON_KEY` (Production/Preview),
  dominio `ruleta.constructorasd.com` (CNAME `ruleta` → `a39467c5e45a9298.vercel-dns-017.com` en Squarespace DNS).
  La URL `*.vercel.app` está tras SSO de Vercel (la del dominio propio no).
- `.env` local (gitignored) con URL + anon key de `csd-core`. La service role key no se usa ni está en el repo.

## Verificado
- Build de producción OK, 18 pruebas unitarias OK (`npm test`).
- Producción real: giro público con el flag activado (el puntero cae en el ganador devuelto por la BD, sin filtrar el
  resultado durante la animación); giro forzado con preselección (admin simulado por SQL) → gana la persona elegida,
  preselección consumida, `fue_preseleccionado = true`; layout móvil OK. Datos de prueba borrados (BD limpia salvo `admins`).

## NO verificado (hacer en persona)
1. Login real en `/admin/login` y **Control en vivo desde el móvil con datos móviles** (no tuve acceso al teléfono ni la contraseña).
2. Giro completo en la TV/proyector: sonido, `F`, `R`, `L`, pantalla completa, ocultar cursor.
3. Realtime/Broadcast entre pantallas con dos dispositivos reales; el service worker / aviso de nueva versión.
4. Para el evento: crear el sorteo real, categorías, premios y participantes (ver `docs/OPERACION.md`).

## Notas técnicas
- Cliente Supabase con `db.schema = 'ruleta'`. `RuletaSesion` (provista por pantalla) concentra el flujo del giro; el
  ganador solo vive en una variable local hasta el fin de la animación.
- `resultados_publicos()` oculta giros de <8 s a propósito (ver `docs/ARQUITECTURA.md`).
- `girar()` consume la preselección pendiente aunque la persona ya no sea elegible (el giro entonces es aleatorio).
- Los resultados no se pueden borrar desde la UI (solo reiniciar `ya_gano`). El borrado de un sorteo solo se permite en `borrador` (trigger).
- `scripts/set-env.mjs` genera `src/environments/environment.generated.ts` desde `process.env`/`.env` antes de start/build/test.
- Para limpiar un sorteo de prueba en BD: pasarlo a `borrador` y borrarlo (cascada a categorías, participantes, resultados).

## Pendiente / ideas
- UI para borrar o anular resultados individuales.
- Prueba end-to-end contra la BD real con Playwright (hoy solo hay pruebas unitarias + smoke manual).
- Aviso de “nueva versión” solo se ve en producción (el service worker está desactivado en dev).

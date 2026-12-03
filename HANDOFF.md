# HANDOFF — Ruleta CSD

**Estado (2026-12-03):** Fases 0–6 del prompt implementadas. Build de producción OK, 18 pruebas unitarias OK, flujo
completo verificado en navegador contra un backend simulado (público, presentación, login, admin, control en vivo, `R`).
Los SQL se ejecutaron en un Postgres local (PGlite) con roles/RLS simulados. **Nada se ha probado contra `csd-core` real.**

**Staged, NO commiteado** (esperando visto bueno).

## Pendiente (solo Xavier)
1. Supabase `csd-core`: correr `sql/…_01`, crear usuario `tecnologia@constructorasd.com` (Auth → Users), correr `…_02` y `…_03`.
2. Supabase → Settings → API → Exposed schemas → añadir `ruleta`.
3. `.env` local (`SUPABASE_URL`, `SUPABASE_ANON_KEY`) y las mismas variables en Vercel.
4. Vercel: crear proyecto, dominio `ruleta.constructorasd.com`, CNAME en el DNS de constructorasd.com.
5. Prueba real con la TV: giro, sonido, `R`, `/admin/control` desde el móvil con datos móviles.

## Notas técnicas
- Cliente Supabase con `db.schema = 'ruleta'` (no hace falta `.schema()` en cada llamada).
- `RuletaSesion` (provista por pantalla) concentra el flujo del giro; el ganador solo vive en una variable local hasta el fin de la animación.
- `resultados_publicos()` oculta giros de <8 s a propósito (ver docs/ARQUITECTURA.md).
- Los resultados no se pueden borrar desde la UI (solo reiniciar `ya_gano`).

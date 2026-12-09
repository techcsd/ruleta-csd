# HANDOFF — Ruleta CSD

**Estado (2026-12-09): ronda 3 DESPLEGADA en producción** (commit `dfd805b`; SQL 08–13 aplicadas a `csd-core`; deploy Vercel
`dpl_FoPPZY7AkeDe77vPCRhsvjfumVhy`). https://ruleta.constructorasd.com — nadie la usa aún: sigue en desarrollo, se puede probar y reiniciar sin riesgo.
Producción se despliega a mano (`npx vercel@latest deploy --prod --yes`); el push a GitHub NO dispara deploy (`vercel git connect` lo activaría).

## Pendiente de Xaviel
1. `supabase secrets set ANTHROPIC_API_KEY=…` (RC21: sin él la lectura de fotos devuelve `SERVICIO_NO_CONFIGURADO`).
2. Prueba a mano en producción (ver "NO verificado"). Los 4 resultados de prueba siguen en el sorteo activo: *Sorteos → Reiniciar resultados*.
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

## NO verificado (hacer en persona)
1. Todo contra **Supabase real**: aplicar 08–13, Realtime (Broadcast `numeros-cambiaron`, `postgres_changes` de `participantes` solo para
   admin), RLS en vivo, `anon` sin acceso a `participantes`.
2. La **animación de la tira** en un navegador real y proyector (solo hay pruebas de la matemática y del contrato; la animación completa
   no se ejecutó en un navegador en esta ronda), sonido de tics, modo `prefers-reduced-motion`.
3. Las pantallas admin nuevas (Números con 100+ filas, Inventario, Respaldo, Control en vivo en el móvil) no se han recorrido en navegador.
4. Descargas reales de Excel/PDF/Word (solo se prueban los blobs) y apertura en Office/Adobe.
5. Lectura de fotos / PDF escaneados (necesita la clave y la función desplegada), login real, importar `.docx`/`.pdf` reales.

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

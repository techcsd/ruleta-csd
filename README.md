# Ruleta CSD

PWA interna de **Constructora SD**: una ruleta de premios para eventos de la empresa.

- Una sola ruleta con **selector de categoría**; cada categoría tiene una **lista de premios** y cada premio una **cantidad**
  (un giro entrega un premio; con cantidad 2 hay dos ganadores y cada uno recibe el premio completo).
- Los nombres se cargan escritos, pegados o **importados** (Excel, CSV, Word, PDF o foto), siempre con una pantalla de revisión.
- Los giros se agrupan en **sorteos** (eventos) con historial de ganadores (reiniciable: se anulan, no se borran).
- **Cualquiera con el enlace puede ver.** Girar **no pide cuenta**: lo controla un interruptor (“Ruleta habilitada para girar”)
  que solo un admin puede cambiar; la pantalla no muestra botón mientras está bloqueada.
- El ganador se decide en **PostgreSQL** (`ruleta.girar_premio()`), que también lleva el registro, `ya_gano` y el bloqueo
  contra giros dobles. Ver [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Stack

Angular (standalone, signals, control flow nuevo, `inject()`) · SCSS (sin Tailwind) · Supabase (`csd-core`, schema
`ruleta`) · PWA (`@angular/service-worker`) · Vercel.

## Rutas

| Ruta | Qué es |
|------|--------|
| `/` | Vista pública: ruleta, selector de categoría, premio y ganadores |
| `/presentacion` | Modo proyector (oscuro, pantalla completa, teclado) |
| `/admin/login` | Acceso del administrador |
| `/admin/*` | Panel: control en vivo, sorteos, categorías, participantes, preselección, resultados |

## Cómo correrlo

```bash
npm install
cp .env.example .env        # y completa SUPABASE_URL y SUPABASE_ANON_KEY
npm start                   # http://localhost:4200
npm test                    # pruebas unitarias (Vitest)
npm run build               # build de producción en dist/ruleta-csd/browser
```

### Variables de entorno

| Variable | Qué es |
|----------|--------|
| `SUPABASE_URL` | URL del proyecto `csd-core` (Settings → API) |
| `SUPABASE_ANON_KEY` | Clave **anon** pública (Settings → API) |

`scripts/set-env.mjs` (corre solo antes de `start`, `build` y `test`) lee estas variables de `process.env` o de `.env` y
genera `src/environments/environment.generated.ts` (ignorado por git). `environment.ts` y `environment.prod.ts` lo
importan. Sin variables, usa placeholders y avisa.

> **La service role key no se usa y no debe aparecer en este repo.**

## Migraciones SQL

Detalle completo en [`docs/SUPABASE.md`](docs/SUPABASE.md). Resumen — en el SQL editor de Supabase, en orden:

1. `sql/20261203_01_ruleta_schema.sql`
2. `sql/20261203_02_ruleta_seed_admin.sql` (antes, crea el usuario `tecnologia@constructorasd.com` en Authentication → Users si no existe)
3. `sql/20261203_03_ruleta_activar_sorteo.sql`

Después: **Settings → API → Exposed schemas → añade `ruleta`**.

## Despliegue (Vercel)

1. Importa el repo en Vercel. `vercel.json` ya define build (`npm run build`), carpeta de salida
   (`dist/ruleta-csd/browser`), el rewrite SPA y las cabeceras de caché.
2. En **Settings → Environment Variables** añade `SUPABASE_URL` y `SUPABASE_ANON_KEY` (Production y Preview).
3. Despliega. Cada push a la rama de producción redespliega; los usuarios reciben un aviso “Hay una nueva versión” con
   botón **Actualizar**.

### Dominio `ruleta.constructorasd.com`

1. En Vercel: proyecto → **Settings → Domains → Add** → `ruleta.constructorasd.com`.
2. En el DNS de `constructorasd.com` añade el registro que Vercel indica (normalmente):
   `CNAME  ruleta  →  cname.vercel-dns.com`
3. Espera a que Vercel marque el dominio como válido (emite el certificado solo).

## PWA y offline

El shell se cachea para abrir sin conexión, pero la app **no finge funcionar offline**: muestra un aviso claro en
español, y cargar datos o girar siempre requiere internet. Las respuestas de Supabase **nunca** se cachean (no hay
`dataGroups` en `ngsw-config.json`; el service worker las deja pasar a la red). Los iconos son un set generado
(`npm run gen-icons`) con un glifo de ruleta.

## Estructura

```
src/app/
  core/       supabase, auth, models, data (servicios), audio, pwa
  features/   publico, presentacion, admin/*
  shared/     ui (ruleta-wheel, tarjeta-ganador, confeti, boton, modal, toast, login-modal...), utils
src/styles/   _tokens.scss _mixins.scss _reset.scss _admin.scss styles.scss
sql/          migraciones aditivas YYYYMMDD_NN_descripcion.sql
docs/         SUPABASE.md · ARQUITECTURA.md · OPERACION.md
```

Operación el día del evento: [`docs/OPERACION.md`](docs/OPERACION.md).

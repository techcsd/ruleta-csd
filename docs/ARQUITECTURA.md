# Arquitectura — Ruleta CSD

## Modelo de datos (schema `ruleta` en `csd-core`)

```
admins ──(user_id → auth.users)

sorteos ─┬─< categorias ─┬─< participantes
         │               ├── preseleccion (1 por categoría, secreta)
         └─< resultados ──┘ (snapshots de nombre / categoría / premio)
```

| Tabla | Para qué |
|-------|----------|
| `admins` | Único criterio de acceso de administrador. Un usuario del SGC no es admin de la Ruleta por serlo del SGC (ni al revés). |
| `sorteos` | Un evento. Estados `borrador → activo → finalizado`. Un único `activo` a la vez (índice único parcial). Flags: `permitir_repetidos`, `permitir_giro_publico`. |
| `categorias` | Lleva el **premio** (descripción + monto) y el color de la rueda. |
| `participantes` | Nombres de la rueda. `activo`, `ya_gano`. Sin duplicados (case-insensitive) por categoría. |
| `preseleccion` | Quién gana el **próximo** giro de la categoría. Una fila por categoría; se **consume** con ese giro. |
| `resultados` | Bitácora de giros con snapshots; guarda `fue_preseleccionado` (solo visible para el admin). |

## Frontera de seguridad (RLS)

| Rol | Acceso |
|-----|--------|
| `anon` | `select` sobre sorteos/categorías/participantes **del sorteo activo**; `resultados_publicos()`; `girar()` solo si el sorteo tiene `permitir_giro_publico`. **Nada** sobre `preseleccion`, `resultados` ni `admins`. |
| admin (`authenticated` + `es_admin()`) | Todo, vía políticas RLS. |
| `authenticated` no admin | Igual que `anon`. |

La anon key es pública por diseño: lo que protege los datos es RLS y los grants, no esconder la clave. Las funciones
`security definer` fijan `search_path` (con `pg_temp` al final). La **service role key no se usa**.

## ¿Por qué el ganador se decide en la base de datos?

No por secreto: es un evento interno, proyectado en vivo, y no se audita. Se decide en `ruleta.girar()` porque **ahí
tienen que vivir de todos modos** tres cosas que no se pueden hacer bien en el navegador:

1. **Bloqueo contra giros dobles.** `girar()` toma `SELECT … FOR UPDATE` sobre el sorteo: dos pantallas pulsando a la vez
   se serializan y no pueden premiar dos veces a la misma persona ni agotar la lista dos veces.
2. **Contabilidad consistente.** En una sola transacción: elige ganador, consume la preselección, marca `ya_gano` e
   inserta el resultado con sus snapshots. O pasa todo o no pasa nada.
3. **Un único lugar con la regla de elegibilidad** (`activo`, `ya_gano`, `permitir_repetidos`) y de autorización
   (`es_admin()` o `permitir_giro_publico`), igual para la vista pública, la presentación y cualquier cliente futuro.

El cliente solo recibe el resultado (cinco columnas; **nunca** `fue_preseleccionado`) y lo anima.

## Flujo de un giro

```
clic / Espacio ─► GiroService.girar(categoria) ─► ruleta.girar()  (decide en PostgreSQL)
                                                     │
        ganador (variable local, NO en DOM/signals)  ◄┘
                      │
   RuletaWheel.girarHasta(id): ángulo final con vueltas 5–8, desfase ±35 % del semi-ancho,
   duración 5,5–7,5 s y UNA sola curva de easing — idéntico para un giro aleatorio o decidido
                      │ (al terminar la animación)
        sesion.ganadorRevelado ─► tarjeta + confeti + fanfarria ─► aviso Broadcast a otras pantallas
```

**Regla de pantalla:** nada del giro (ganador, preselección, “rigged”) se pinta en el DOM de `/` ni `/presentacion`
antes de que termine la animación. Detalles que lo garantizan:

- El ganador vive en una variable local de `RuletaSesion.girar()` hasta que acaba la animación.
- La lista de la rueda se **congela** durante el giro y solo se refresca al cerrar la tarjeta.
- `resultados_publicos()` oculta giros de menos de 8 s, así una segunda pantalla que sondee no adelanta el resultado.
- El aviso Broadcast a otras pantallas se envía **después** de la animación (anon no puede leer `resultados`, así que no se
  usa `postgres_changes`).
- El selector rápido (`R`) y el control en vivo (`/admin/control`) solo existen cuando se invocan y requieren sesión.

## Control del giro (preselección)

- **Antes del evento:** `/admin/preseleccion`.
- **En vivo, desde el móvil:** `/admin/control` (dos toques, sin diálogo de confirmación; sondeo de 3 s + Realtime).
- **En la máquina de la TV:** tecla `R` en `/presentacion` (panel pequeño abajo a la izquierda; `1-9` elige, `0`/Esc
  vuelve a aleatorio, `R` cierra sin cambiar nada).

La preselección aplica al **siguiente** giro de esa categoría y se consume con él. Si la persona ya no es elegible
(ya ganó / inactiva) el giro es aleatorio y la preselección igualmente se gasta.

## Frontend

Angular standalone + signals, sin NgModules. Capas: `core/` (cliente Supabase, auth, modelos, servicios de datos,
audio, PWA) · `features/` (vistas) · `shared/` (UI reutilizable y matemática pura de la rueda, probada con Vitest).
`RuletaSesion` (provista por pantalla, no global) concentra el flujo común de la vista pública y la presentación.

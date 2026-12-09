-- =====================================================================
-- Ruleta CSD - ronda 3, fase 2: catálogo global de artículos.
-- Para no reescribir "Televisor 43" Samsung — RD$18,000" en cada categoría de cada evento.
-- Aditiva y repetible. Requiere 04 (premios).
-- =====================================================================

create table if not exists ruleta.articulos (
  id             uuid primary key default gen_random_uuid(),
  nombre         text not null,
  valor_sugerido numeric(12,2),
  nota           text,
  activo         boolean not null default true,
  creado_por     uuid references auth.users(id),
  creado_en      timestamptz not null default now()
);
create unique index if not exists ux_articulos_nombre on ruleta.articulos (lower(nombre)) where activo;

alter table ruleta.premios
  add column if not exists articulo_id uuid references ruleta.articulos(id) on delete set null;

comment on column ruleta.premios.articulo_id is
  'Enlace de conveniencia al catálogo, NO fuente de verdad. Elegir un artículo COPIA nombre → premios.descripcion y valor_sugerido → premios.valor; editar el catálogo después nunca reescribe un premio existente ni el resultado de un sorteo pasado.';

-- ---------------------------------------------------------------------
-- Backfill: un artículo por cada lower(descripcion) distinto de premios, con el valor más común
-- como valor_sugerido; luego se enlaza premios.articulo_id. Protegido contra repetición.
-- ---------------------------------------------------------------------
with frec as (
  select lower(p.descripcion) as k, p.valor, count(*) as n, min(p.creado_en) as primero
  from ruleta.premios p
  group by lower(p.descripcion), p.valor
),
modal as (
  -- valor más frecuente por descripción; los null solo cuentan si no hay ningún valor
  select distinct on (k) k, valor
  from frec
  order by k, (valor is null), n desc, valor desc
),
nombres as (
  select distinct on (lower(p.descripcion)) lower(p.descripcion) as k, p.descripcion as nombre
  from ruleta.premios p
  order by lower(p.descripcion), p.creado_en, p.id
)
insert into ruleta.articulos (nombre, valor_sugerido)
select n.nombre, m.valor
from nombres n
join modal m on m.k = n.k
where not exists (select 1 from ruleta.articulos a where lower(a.nombre) = n.k and a.activo);

update ruleta.premios p
   set articulo_id = a.id
  from ruleta.articulos a
 where a.activo
   and lower(a.nombre) = lower(p.descripcion)
   and p.articulo_id is null;

-- ---------------------------------------------------------------------
-- Acceso: SOLO admin. anon no recibe nada.
-- ---------------------------------------------------------------------
revoke all on ruleta.articulos from anon;
grant select, insert, update, delete on ruleta.articulos to authenticated;
alter table ruleta.articulos enable row level security;

drop policy if exists articulos_admin_all on ruleta.articulos;
create policy articulos_admin_all on ruleta.articulos for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

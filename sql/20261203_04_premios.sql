-- =====================================================================
-- Ruleta CSD - ronda 2, fase 1: varios premios por categoría, cada uno con cantidad.
-- Aditiva y compatible hacia atrás: no se borra ninguna columna.
-- Orden de ejecución: 04 → 05 → 06 → 07 (ver docs/SUPABASE.md).
--
-- Incluye también las columnas `anulado*` de resultados (se usan en la fase 1c) porque
-- premios_disponibles() y resultados_publicos() ya deben filtrarlas.
-- La función de giro nueva (girar_premio) vive en la migración 05, porque necesita las
-- columnas del habilitador.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Tabla premios
-- ---------------------------------------------------------------------
create table if not exists ruleta.premios (
  id           uuid primary key default gen_random_uuid(),
  categoria_id uuid not null references ruleta.categorias(id) on delete cascade,
  descripcion  text not null,
  valor        numeric(12,2),
  cantidad     integer not null default 1 check (cantidad >= 1),
  orden        integer not null default 0,
  activo       boolean not null default true,
  creado_en    timestamptz not null default now()
);
create index if not exists ix_premios_categoria on ruleta.premios(categoria_id);

-- Backfill: un premio por categoría existente, a partir de las columnas antiguas.
-- Protegido: si la categoría ya tiene algún premio no duplica.
insert into ruleta.premios (categoria_id, descripcion, valor, cantidad, orden)
select c.id, c.premio_descripcion, c.premio_valor, 1, 0
from ruleta.categorias c
where c.premio_descripcion is not null
  and not exists (select 1 from ruleta.premios p where p.categoria_id = c.id);

-- Las columnas antiguas quedan DEPRECADAS (no se borran). Dejan de ser obligatorias
-- para que las categorías nuevas no necesiten un premio "de categoría".
alter table ruleta.categorias alter column premio_descripcion drop not null;
comment on column ruleta.categorias.premio_descripcion is
  'DEPRECATED (ronda 2): usar ruleta.premios. Se conserva por compatibilidad.';
comment on column ruleta.categorias.premio_valor is
  'DEPRECATED (ronda 2): usar ruleta.premios. Se conserva por compatibilidad.';

-- ---------------------------------------------------------------------
-- resultados: premio, unidad entregada y anulación
-- ---------------------------------------------------------------------
alter table ruleta.resultados
  add column if not exists premio_id uuid references ruleta.premios(id) on delete set null,
  add column if not exists premio_cantidad_indice integer,
  add column if not exists anulado boolean not null default false,
  add column if not exists anulado_en timestamptz,
  add column if not exists anulado_por uuid references auth.users(id);

create index if not exists ix_resultados_premio on ruleta.resultados(premio_id) where not anulado;

-- Backfill de resultados anteriores: se asocian al (único) premio migrado de su categoría.
update ruleta.resultados r
set premio_id = (
  select p.id from ruleta.premios p where p.categoria_id = r.categoria_id order by p.orden, p.creado_en limit 1
)
where r.premio_id is null;

update ruleta.resultados r
set premio_cantidad_indice = x.n
from (
  select id, row_number() over (partition by premio_id order by girado_en, id) as n
  from ruleta.resultados where premio_id is not null
) x
where r.id = x.id and r.premio_cantidad_indice is null;

-- ---------------------------------------------------------------------
-- preseleccion: ahora por PREMIO (un giro pendiente por premio a la vez)
-- ---------------------------------------------------------------------
alter table ruleta.preseleccion
  add column if not exists premio_id uuid references ruleta.premios(id) on delete cascade;

update ruleta.preseleccion ps
set premio_id = (
  select p.id from ruleta.premios p where p.categoria_id = ps.categoria_id order by p.orden, p.creado_en limit 1
)
where ps.premio_id is null;

-- unique(categoria_id) → índice único parcial por premio pendiente
alter table ruleta.preseleccion drop constraint if exists preseleccion_categoria_id_key;
create unique index if not exists ux_preseleccion_premio_pendiente
  on ruleta.preseleccion (premio_id) where not consumido;
create index if not exists ix_preseleccion_categoria on ruleta.preseleccion(categoria_id);

-- ---------------------------------------------------------------------
-- Grants + RLS de premios (misma forma que categorias)
-- ---------------------------------------------------------------------
grant select on ruleta.premios to anon, authenticated;
grant insert, update, delete on ruleta.premios to authenticated;
alter table ruleta.premios enable row level security;

drop policy if exists premios_publico_select on ruleta.premios;
create policy premios_publico_select on ruleta.premios for select to anon, authenticated
  using (exists (
    select 1 from ruleta.categorias c
    join ruleta.sorteos s on s.id = c.sorteo_id
    where c.id = premios.categoria_id and s.estado = 'activo'
  ));
drop policy if exists premios_admin_all on ruleta.premios;
create policy premios_admin_all on ruleta.premios for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

-- ---------------------------------------------------------------------
-- Cantidad restante por premio de una categoría
-- Cuenta resultados NO anulados. Solo premios activos; público únicamente si el sorteo
-- está activo (el admin puede consultarla también en borrador).
-- ---------------------------------------------------------------------
create or replace function ruleta.premios_disponibles(p_categoria_id uuid)
returns table (premio_id uuid, descripcion text, valor numeric,
               cantidad integer, entregados integer, restantes integer, orden integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select p.id, p.descripcion, p.valor::numeric, p.cantidad,
         coalesce(e.n, 0)::integer,
         greatest(p.cantidad - coalesce(e.n, 0), 0)::integer,
         p.orden
  from ruleta.premios p
  join ruleta.categorias c on c.id = p.categoria_id
  join ruleta.sorteos s on s.id = c.sorteo_id
  left join lateral (
    select count(*) as n from ruleta.resultados r where r.premio_id = p.id and not r.anulado
  ) e on true
  where p.categoria_id = p_categoria_id
    and p.activo
    and (s.estado = 'activo' or ruleta.es_admin())
  order by p.orden, p.creado_en;
$fn$;
revoke all on function ruleta.premios_disponibles(uuid) from public;
grant execute on function ruleta.premios_disponibles(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Ganadores públicos: sin anulados y con datos del premio (cambia el tipo de retorno,
-- por eso se recrea). Se mantiene el retraso de 8 s.
-- ---------------------------------------------------------------------
drop function if exists ruleta.resultados_publicos(uuid);
create function ruleta.resultados_publicos(p_sorteo_id uuid)
returns table (nombre_participante text, categoria_nombre text,
               premio_descripcion text, premio_valor numeric, girado_en timestamptz,
               premio_id uuid, premio_cantidad_indice integer, premio_cantidad integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select r.nombre_participante, r.categoria_nombre, r.premio_descripcion,
         r.premio_valor::numeric, r.girado_en,
         r.premio_id, r.premio_cantidad_indice, p.cantidad
  from ruleta.resultados r
  join ruleta.sorteos s on s.id = r.sorteo_id
  left join ruleta.premios p on p.id = r.premio_id
  where r.sorteo_id = p_sorteo_id
    and s.estado = 'activo'
    and not r.anulado
    and r.girado_en <= now() - interval '8 seconds'
  order by r.girado_en desc;
$fn$;
revoke all on function ruleta.resultados_publicos(uuid) from public;
grant execute on function ruleta.resultados_publicos(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Fijar la preselección de un premio (admin). Atómica: reemplaza la pendiente anterior
-- del premio; las ya consumidas se conservan como historial.
-- ---------------------------------------------------------------------
create or replace function ruleta.fijar_preseleccion(p_premio_id uuid, p_participante_id uuid)
returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_cat uuid;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  select p.categoria_id into v_cat from ruleta.premios p where p.id = p_premio_id;
  if not found then
    raise exception 'PREMIO_INVALIDO';
  end if;
  if not exists (select 1 from ruleta.participantes x where x.id = p_participante_id and x.categoria_id = v_cat) then
    raise exception 'PARTICIPANTE_INVALIDO';
  end if;

  delete from ruleta.preseleccion ps where ps.premio_id = p_premio_id and not ps.consumido;
  insert into ruleta.preseleccion (categoria_id, premio_id, participante_id, creado_por)
  values (v_cat, p_premio_id, p_participante_id, (select auth.uid()));
end;
$fn$;
revoke all on function ruleta.fijar_preseleccion(uuid, uuid) from public, anon;
grant execute on function ruleta.fijar_preseleccion(uuid, uuid) to authenticated;

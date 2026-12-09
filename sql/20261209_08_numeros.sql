-- =====================================================================
-- Ruleta CSD - ronda 3, fase 1: los participantes SON números.
-- Un participante es un número dentro de un sorteo; la categoría es la hoja de
-- asignación secreta detrás de ese número.
-- Aditiva y compatible hacia atrás. Repetible. Orden: 08 → 09 → 10 → 11 → 12 → 13.
-- Requiere 01..07.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Columnas
-- ---------------------------------------------------------------------
alter table ruleta.participantes
  add column if not exists numero    integer,
  add column if not exists sorteo_id uuid references ruleta.sorteos(id) on delete cascade;

do $c$
begin
  if not exists (select 1 from pg_constraint where conname = 'ck_participantes_numero_positivo') then
    alter table ruleta.participantes
      add constraint ck_participantes_numero_positivo check (numero is null or numero > 0);
  end if;
end;
$c$;

comment on column ruleta.participantes.numero is
  'Número del participante dentro del sorteo (único por sorteo). Es lo que ve la tira pública; el nombre solo aparece al revelar el ganador.';
comment on column ruleta.participantes.sorteo_id is
  'Desnormalizado a propósito (la unicidad del número es por sorteo). Lo rellena el trigger tg_participantes_sorteo desde la categoría: el cliente nunca lo manda.';
comment on column ruleta.participantes.activo is
  'Desde la ronda 3 significa "está presente" en la sala. Un ausente queda fuera de la tira y de la rifa de respaldo.';

-- ---------------------------------------------------------------------
-- Backfill de sorteo_id (desde la categoría)
-- ---------------------------------------------------------------------
update ruleta.participantes p
   set sorteo_id = c.sorteo_id
  from ruleta.categorias c
 where c.id = p.categoria_id
   and p.sorteo_id is null;

-- Backfill de numero: por sorteo, 1..N en el orden categoría → participante → nombre,
-- solo donde numero es null y continuando tras el mayor número existente (no renumera nada).
with base as (
  select s.id as sorteo_id, coalesce(max(px.numero), 0) as mx
  from ruleta.sorteos s
  left join ruleta.participantes px on px.sorteo_id = s.id
  group by s.id
),
orden as (
  select p.id,
         b.mx + row_number() over (
           partition by p.sorteo_id
           order by c.orden, p.orden, lower(p.nombre), p.id
         ) as n
  from ruleta.participantes p
  join ruleta.categorias c on c.id = p.categoria_id
  join base b on b.sorteo_id = p.sorteo_id
  where p.numero is null
)
update ruleta.participantes p
   set numero = o.n
  from orden o
 where o.id = p.id;

-- Tras el backfill todo participante tiene sorteo (la categoría es obligatoria): se fija NOT NULL.
alter table ruleta.participantes alter column sorteo_id set not null;

-- ---------------------------------------------------------------------
-- Unicidad y búsqueda
-- ---------------------------------------------------------------------
create unique index if not exists ux_participantes_sorteo_numero
  on ruleta.participantes (sorteo_id, numero) where numero is not null;
create index if not exists ix_participantes_sorteo on ruleta.participantes(sorteo_id);

-- ---------------------------------------------------------------------
-- Trigger: sorteo_id siempre sale de la categoría (nunca del cliente) y, al insertar sin
-- número, se asigna el siguiente libre del sorteo (así ningún alta queda "sin número" por descuido).
-- ---------------------------------------------------------------------
create or replace function ruleta.tg_participantes_sorteo() returns trigger
language plpgsql volatile set search_path = ruleta, public, pg_temp as $fn$
declare
  v_sorteo uuid;
begin
  select c.sorteo_id into v_sorteo from ruleta.categorias c where c.id = new.categoria_id;
  if v_sorteo is null then
    raise exception 'CATEGORIA_INVALIDA';
  end if;
  new.sorteo_id := v_sorteo;

  -- Alta sin número, o categoría movida a OTRO sorteo: siguiente número libre (serializado por sorteo).
  if (tg_op = 'INSERT' and new.numero is null)
     or (tg_op = 'UPDATE' and old.sorteo_id is distinct from new.sorteo_id) then
    perform pg_advisory_xact_lock(hashtext('ruleta.numero:' || v_sorteo::text));
    select coalesce(max(p.numero), 0) + 1 into new.numero
      from ruleta.participantes p where p.sorteo_id = v_sorteo;
  end if;
  return new;
end;
$fn$;
drop trigger if exists tg_participantes_sorteo on ruleta.participantes;
create trigger tg_participantes_sorteo before insert or update of categoria_id on ruleta.participantes
  for each row execute function ruleta.tg_participantes_sorteo();

-- ---------------------------------------------------------------------
-- Privacidad (RC9): el público ya no lee participantes. Solo ve números por numeros_en_juego().
-- ---------------------------------------------------------------------
drop policy if exists participantes_publico_select on ruleta.participantes;
revoke select on ruleta.participantes from anon;

-- ---------------------------------------------------------------------
-- resultados conserva el número (snapshot: una vez escrito no cambia nunca)
-- ---------------------------------------------------------------------
alter table ruleta.resultados add column if not exists numero_participante integer;
comment on column ruleta.resultados.numero_participante is
  'Snapshot del número del ganador al girar (como nombre_participante): una vez escrito no cambia.';

update ruleta.resultados r
   set numero_participante = p.numero
  from ruleta.participantes p
 where p.id = r.participante_id
   and r.numero_participante is null;

-- ---------------------------------------------------------------------
-- RPC admin
-- ---------------------------------------------------------------------

-- Renumera todo el sorteo p_desde..p_desde+N-1 (categoría → participante → nombre).
-- Rechaza si ya hay resultados vigentes: renumerar a mitad del evento haría mentir al historial.
create or replace function ruleta.renumerar_sorteo(p_sorteo_id uuid, p_desde integer default 1)
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_n integer;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_desde is null or p_desde < 1 then
    raise exception 'NUMERO_INVALIDO';
  end if;

  perform 1 from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found then
    raise exception 'SORTEO_NO_ENCONTRADO';
  end if;

  if exists (select 1 from ruleta.resultados r where r.sorteo_id = p_sorteo_id and not r.anulado) then
    raise exception 'SORTEO_CON_RESULTADOS';
  end if;

  -- El índice único no es diferible: se liberan todos los números antes de reasignar.
  update ruleta.participantes p set numero = null where p.sorteo_id = p_sorteo_id;

  with orden as (
    select p.id,
           p_desde - 1 + row_number() over (order by c.orden, p.orden, lower(p.nombre), p.id) as n
    from ruleta.participantes p
    join ruleta.categorias c on c.id = p.categoria_id
    where p.sorteo_id = p_sorteo_id
  )
  update ruleta.participantes p set numero = o.n from orden o where o.id = p.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$fn$;
revoke all on function ruleta.renumerar_sorteo(uuid, integer) from public, anon;
grant execute on function ruleta.renumerar_sorteo(uuid, integer) to authenticated;

-- Mueve a otra categoría a quienes tienen esos números. Los números que no existen se ignoran
-- en silencio (quien llama informa la diferencia). Devuelve cuántos se movieron.
create or replace function ruleta.mover_numeros(p_sorteo_id uuid, p_numeros integer[], p_categoria_id uuid)
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_n integer;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  perform 1 from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found then
    raise exception 'SORTEO_NO_ENCONTRADO';
  end if;
  if not exists (select 1 from ruleta.categorias c where c.id = p_categoria_id and c.sorteo_id = p_sorteo_id) then
    raise exception 'CATEGORIA_INVALIDA';
  end if;

  update ruleta.participantes p
     set categoria_id = p_categoria_id
   where p.sorteo_id = p_sorteo_id
     and p.numero = any (coalesce(p_numeros, '{}'::integer[]))
     and p.categoria_id <> p_categoria_id;
  get diagnostics v_n = row_count;
  return v_n;
exception when unique_violation then
  -- ux_participantes_categoria_nombre: ya hay alguien con ese nombre en la categoría destino
  raise exception 'NOMBRE_DUPLICADO';
end;
$fn$;
revoke all on function ruleta.mover_numeros(uuid, integer[], uuid) from public, anon;
grant execute on function ruleta.mover_numeros(uuid, integer[], uuid) to authenticated;

-- Fija el número de un participante (null = lo deja "sin número").
create or replace function ruleta.asignar_numero(p_participante_id uuid, p_numero integer)
returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_numero is not null and p_numero < 1 then
    raise exception 'NUMERO_INVALIDO';
  end if;

  update ruleta.participantes p set numero = p_numero where p.id = p_participante_id;
  if not found then
    raise exception 'PARTICIPANTE_INVALIDO';
  end if;
exception when unique_violation then
  raise exception 'NUMERO_DUPLICADO';
end;
$fn$;
revoke all on function ruleta.asignar_numero(uuid, integer) from public, anon;
grant execute on function ruleta.asignar_numero(uuid, integer) to authenticated;

-- =====================================================================
-- Ruleta CSD - schema `ruleta` (proyecto Supabase: csd-core)
-- Migración aditiva y compatible hacia atrás: solo crea objetos nuevos
-- dentro del schema `ruleta`. No toca ningún otro schema.
-- Ejecutar UNA vez en el SQL editor de Supabase (ver docs/SUPABASE.md).
-- =====================================================================

create schema if not exists ruleta;
grant usage on schema ruleta to anon, authenticated;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------

create table if not exists ruleta.admins (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  nombre    text not null,
  creado_en timestamptz not null default now()
);

-- Helper: ¿el usuario actual es admin de la Ruleta?
-- security definer + search_path fijo (pg_temp al final) para que no se pueda secuestrar.
create or replace function ruleta.es_admin() returns boolean
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select exists (select 1 from ruleta.admins a where a.user_id = (select auth.uid()));
$fn$;
revoke all on function ruleta.es_admin() from public;
grant execute on function ruleta.es_admin() to anon, authenticated;

create table if not exists ruleta.sorteos (
  id                    uuid primary key default gen_random_uuid(),
  nombre                text not null,
  descripcion           text,
  estado                text not null default 'borrador'
                          check (estado in ('borrador','activo','finalizado')),
  permitir_repetidos    boolean not null default false,
  permitir_giro_publico boolean not null default false,
  creado_por            uuid references auth.users(id),
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now()
);
-- solo un sorteo activo a la vez
create unique index if not exists ux_sorteos_un_activo on ruleta.sorteos ((estado)) where estado = 'activo';

create table if not exists ruleta.categorias (
  id                 uuid primary key default gen_random_uuid(),
  sorteo_id          uuid not null references ruleta.sorteos(id) on delete cascade,
  nombre             text not null,
  premio_descripcion text not null,
  premio_valor       numeric(12,2),
  color              text not null default '#F57C00',
  orden              integer not null default 0,
  activa             boolean not null default true
);
create index if not exists ix_categorias_sorteo on ruleta.categorias(sorteo_id);

create table if not exists ruleta.participantes (
  id           uuid primary key default gen_random_uuid(),
  categoria_id uuid not null references ruleta.categorias(id) on delete cascade,
  nombre       text not null,
  nota         text,
  activo       boolean not null default true,
  ya_gano      boolean not null default false,
  orden        integer not null default 0,
  creado_en    timestamptz not null default now()
);
create index if not exists ix_participantes_categoria on ruleta.participantes(categoria_id);
-- sin nombres repetidos (sin distinguir mayúsculas) dentro de una categoría
create unique index if not exists ux_participantes_categoria_nombre
  on ruleta.participantes (categoria_id, lower(nombre));

-- TABLA SECRETA: nunca legible por anon
create table if not exists ruleta.preseleccion (
  id              uuid primary key default gen_random_uuid(),
  categoria_id    uuid not null unique references ruleta.categorias(id) on delete cascade,
  participante_id uuid not null references ruleta.participantes(id) on delete cascade,
  consumido       boolean not null default false,
  creado_por      uuid references auth.users(id),
  creado_en       timestamptz not null default now()
);

create table if not exists ruleta.resultados (
  id                  uuid primary key default gen_random_uuid(),
  sorteo_id           uuid not null references ruleta.sorteos(id) on delete cascade,
  categoria_id        uuid not null references ruleta.categorias(id) on delete cascade,
  participante_id     uuid references ruleta.participantes(id) on delete set null,
  nombre_participante text not null,
  categoria_nombre    text not null,
  premio_descripcion  text not null,
  premio_valor        numeric(12,2),
  fue_preseleccionado boolean not null default false,
  girado_por          uuid references auth.users(id),
  girado_en           timestamptz not null default now()
);
create index if not exists ix_resultados_sorteo on ruleta.resultados(sorteo_id, girado_en desc);
create index if not exists ix_resultados_categoria on ruleta.resultados(categoria_id, girado_en desc);

-- ---------------------------------------------------------------------
-- Triggers de apoyo
-- ---------------------------------------------------------------------

create or replace function ruleta.tg_sorteos_actualizado() returns trigger
language plpgsql set search_path = ruleta, public, pg_temp as $fn$
begin
  new.actualizado_en := now();
  return new;
end;
$fn$;
drop trigger if exists tg_sorteos_actualizado on ruleta.sorteos;
create trigger tg_sorteos_actualizado before update on ruleta.sorteos
  for each row execute function ruleta.tg_sorteos_actualizado();

-- Defensa en profundidad: solo se pueden borrar sorteos en borrador.
create or replace function ruleta.tg_sorteos_solo_borrador() returns trigger
language plpgsql set search_path = ruleta, public, pg_temp as $fn$
begin
  if old.estado <> 'borrador' then
    raise exception 'SOLO_BORRADOR: únicamente se pueden eliminar sorteos en borrador';
  end if;
  return old;
end;
$fn$;
drop trigger if exists tg_sorteos_solo_borrador on ruleta.sorteos;
create trigger tg_sorteos_solo_borrador before delete on ruleta.sorteos
  for each row execute function ruleta.tg_sorteos_solo_borrador();

-- ---------------------------------------------------------------------
-- Grants (el schema es nuevo: no hereda los default privileges de public)
-- ---------------------------------------------------------------------

grant select on ruleta.sorteos, ruleta.categorias, ruleta.participantes to anon, authenticated;
grant insert, update, delete on ruleta.sorteos, ruleta.categorias, ruleta.participantes to authenticated;

grant select, insert, update, delete on ruleta.preseleccion, ruleta.resultados to authenticated;
grant select on ruleta.admins to authenticated;

-- la preselección jamás es accesible para anon
revoke all on ruleta.preseleccion from anon;
revoke all on ruleta.resultados from anon;
revoke all on ruleta.admins from anon;

-- ---------------------------------------------------------------------
-- RLS: activada en TODAS las tablas
-- ---------------------------------------------------------------------

alter table ruleta.admins        enable row level security;
alter table ruleta.sorteos       enable row level security;
alter table ruleta.categorias    enable row level security;
alter table ruleta.participantes enable row level security;
alter table ruleta.preseleccion  enable row level security;
alter table ruleta.resultados    enable row level security;

-- admins: cada usuario ve su fila; los admins ven todas. Sin insert/update/delete desde el cliente.
drop policy if exists admins_select on ruleta.admins;
create policy admins_select on ruleta.admins for select to authenticated
  using (user_id = (select auth.uid()) or ruleta.es_admin());

-- sorteos
drop policy if exists sorteos_publico_select on ruleta.sorteos;
create policy sorteos_publico_select on ruleta.sorteos for select to anon, authenticated
  using (estado = 'activo');
drop policy if exists sorteos_admin_all on ruleta.sorteos;
create policy sorteos_admin_all on ruleta.sorteos for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

-- categorias (visibles si su sorteo está activo)
drop policy if exists categorias_publico_select on ruleta.categorias;
create policy categorias_publico_select on ruleta.categorias for select to anon, authenticated
  using (exists (select 1 from ruleta.sorteos s where s.id = categorias.sorteo_id and s.estado = 'activo'));
drop policy if exists categorias_admin_all on ruleta.categorias;
create policy categorias_admin_all on ruleta.categorias for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

-- participantes (visibles si su categoría pertenece a un sorteo activo)
drop policy if exists participantes_publico_select on ruleta.participantes;
create policy participantes_publico_select on ruleta.participantes for select to anon, authenticated
  using (exists (
    select 1 from ruleta.categorias c
    join ruleta.sorteos s on s.id = c.sorteo_id
    where c.id = participantes.categoria_id and s.estado = 'activo'
  ));
drop policy if exists participantes_admin_all on ruleta.participantes;
create policy participantes_admin_all on ruleta.participantes for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

-- preseleccion: SIN política para anon. Solo admin.
drop policy if exists preseleccion_admin_all on ruleta.preseleccion;
create policy preseleccion_admin_all on ruleta.preseleccion for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

-- resultados: solo admin por RLS; el público entra por ruleta.resultados_publicos()
drop policy if exists resultados_admin_all on ruleta.resultados;
create policy resultados_admin_all on ruleta.resultados for all to authenticated
  using (ruleta.es_admin()) with check (ruleta.es_admin());

-- ---------------------------------------------------------------------
-- Ganadores públicos (omite fue_preseleccionado a propósito)
-- Solo devuelve giros con más de 8 s de antigüedad: una pantalla secundaria que
-- consulte justo después de un giro no debe adelantar el resultado antes de que
-- termine la animación (máx. 7.5 s) en la pantalla principal.
-- ---------------------------------------------------------------------

create or replace function ruleta.resultados_publicos(p_sorteo_id uuid)
returns table (nombre_participante text, categoria_nombre text,
               premio_descripcion text, premio_valor numeric, girado_en timestamptz)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select r.nombre_participante, r.categoria_nombre, r.premio_descripcion,
         r.premio_valor::numeric, r.girado_en
  from ruleta.resultados r
  join ruleta.sorteos s on s.id = r.sorteo_id
  where r.sorteo_id = p_sorteo_id
    and s.estado = 'activo'
    and r.girado_en <= now() - interval '8 seconds'
  order by r.girado_en desc;
$fn$;
revoke all on function ruleta.resultados_publicos(uuid) from public;
grant execute on function ruleta.resultados_publicos(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- El giro: el ganador se decide AQUÍ, en PostgreSQL.
-- ---------------------------------------------------------------------

create or replace function ruleta.girar(p_categoria_id uuid)
returns table (participante_id uuid, nombre text, categoria_nombre text,
               premio_descripcion text, premio_valor numeric)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  v_cat         ruleta.categorias%rowtype;
  v_sorteo      ruleta.sorteos%rowtype;
  v_pre         ruleta.preseleccion%rowtype;
  v_ganador     ruleta.participantes%rowtype;
  v_hay_pre     boolean := false;  -- existía una preselección pendiente
  v_hay_ganador boolean := false;  -- bandera explícita (un record no es fiable para null-test)
  v_fue_preset  boolean := false;  -- el ganador salió de la preselección
begin
  -- 1. categoría válida
  select * into v_cat from ruleta.categorias c where c.id = p_categoria_id;
  if not found or not v_cat.activa then
    raise exception 'CATEGORIA_INVALIDA';
  end if;

  -- 2. sorteo activo; FOR UPDATE serializa giros concurrentes
  select * into v_sorteo from ruleta.sorteos s where s.id = v_cat.sorteo_id for update;
  if not found or v_sorteo.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;

  -- 3. autorización: única comprobación de quién puede girar
  if not ruleta.es_admin() and not v_sorteo.permitir_giro_publico then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  -- 4. preselección pendiente para esta categoría
  select * into v_pre from ruleta.preseleccion ps
    where ps.categoria_id = p_categoria_id and not ps.consumido;
  v_hay_pre := found;

  if v_hay_pre then
    select * into v_ganador from ruleta.participantes p
      where p.id = v_pre.participante_id
        and p.categoria_id = p_categoria_id
        and p.activo
        and (v_sorteo.permitir_repetidos or not p.ya_gano);
    if found then
      v_hay_ganador := true;
      v_fue_preset := true;
    end if;
  end if;

  -- 5. si no hay ganador aún: aleatorio entre los elegibles
  if not v_hay_ganador then
    select * into v_ganador from ruleta.participantes p
      where p.categoria_id = p_categoria_id
        and p.activo
        and (v_sorteo.permitir_repetidos or not p.ya_gano)
      order by random() limit 1;
    v_hay_ganador := found;
    if not v_hay_ganador then
      raise exception 'SIN_PARTICIPANTES';
    end if;
  end if;

  -- 6. la preselección pendiente se gasta con este giro (se usara o no)
  if v_hay_pre then
    update ruleta.preseleccion ps set consumido = true where ps.id = v_pre.id;
  end if;

  -- 7. marcar al ganador
  if not v_sorteo.permitir_repetidos then
    update ruleta.participantes p set ya_gano = true where p.id = v_ganador.id;
  end if;

  -- 8. registro (snapshots)
  insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, nombre_participante,
                                 categoria_nombre, premio_descripcion, premio_valor,
                                 fue_preseleccionado, girado_por)
  values (v_sorteo.id, v_cat.id, v_ganador.id, v_ganador.nombre,
          v_cat.nombre, v_cat.premio_descripcion, v_cat.premio_valor,
          v_fue_preset, (select auth.uid()));

  -- 9. solo cinco columnas; fue_preseleccionado nunca sale de aquí
  return query select v_ganador.id, v_ganador.nombre::text, v_cat.nombre::text,
                      v_cat.premio_descripcion::text, v_cat.premio_valor::numeric;
end;
$fn$;
revoke all on function ruleta.girar(uuid) from public;
-- La función aplica el paso 3 por sí misma: anon solo pasa si el sorteo tiene
-- permitir_giro_publico = true. No se restringe por grants porque el flag es por sorteo.
grant execute on function ruleta.girar(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Realtime (opcional): permite que el panel de admin reciba inserts de `resultados`.
-- RLS sigue aplicando, así que anon no recibe nada. Si la publicación no existe, no pasa nada.
-- ---------------------------------------------------------------------
do $rt$
begin
  alter publication supabase_realtime add table ruleta.resultados;
exception when others then
  raise notice 'Realtime no configurado para ruleta.resultados (%): el panel usa sondeo.', sqlerrm;
end;
$rt$;

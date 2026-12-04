-- =====================================================================
-- Ruleta CSD - ronda 2, fase 2: habilitador de giros + giro por premio.
-- Reemplaza el diseño antiguo (permitir_giro_publico = "cualquiera puede girar").
-- Requiere la migración 04 (premios, anulado).
-- =====================================================================

alter table ruleta.sorteos
  add column if not exists giro_habilitado boolean not null default false,
  add column if not exists auto_bloquear_tras_giro boolean not null default true;

comment on column ruleta.sorteos.permitir_giro_publico is
  'DEPRECATED (ronda 2): sustituido por giro_habilitado. Se conserva por compatibilidad; ya no se consulta.';
comment on column ruleta.sorteos.giro_habilitado is
  'Interruptor de la ruleta: solo un admin puede cambiarlo (RLS sorteos_admin_all). girar_premio() exige true.';
comment on column ruleta.sorteos.auto_bloquear_tras_giro is
  'Si es true, girar_premio() vuelve a poner giro_habilitado = false tras cada giro correcto.';

-- ---------------------------------------------------------------------
-- girar_premio: el ganador se decide AQUÍ, en PostgreSQL.
-- (No puede llamarse girar(p_premio_id): Postgres no admite dos funciones girar(uuid).)
-- No exige cuenta: nadie fuera de la empresa tiene el enlace; la barrera es el interruptor.
-- ---------------------------------------------------------------------
create or replace function ruleta.girar_premio(p_premio_id uuid)
returns table (participante_id uuid, nombre text, categoria_nombre text,
               premio_id uuid, premio_descripcion text, premio_valor numeric,
               premio_cantidad_indice integer, premio_cantidad integer, restantes integer)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  v_premio      ruleta.premios%rowtype;
  v_cat         ruleta.categorias%rowtype;
  v_sorteo      ruleta.sorteos%rowtype;
  v_pre         ruleta.preseleccion%rowtype;
  v_ganador     ruleta.participantes%rowtype;
  v_entregados  integer;
  v_indice      integer;
  v_hay_pre     boolean := false;
  v_hay_ganador boolean := false;
  v_fue_preset  boolean := false;
begin
  -- 1. premio válido y activo
  select * into v_premio from ruleta.premios p where p.id = p_premio_id;
  if not found or not v_premio.activo then
    raise exception 'PREMIO_INVALIDO';
  end if;

  -- 2. categoría activa y sorteo activo; FOR UPDATE serializa giros concurrentes
  select * into v_cat from ruleta.categorias c where c.id = v_premio.categoria_id;
  if not found or not v_cat.activa then
    raise exception 'CATEGORIA_INVALIDA';
  end if;
  select * into v_sorteo from ruleta.sorteos s where s.id = v_cat.sorteo_id for update;
  if not found or v_sorteo.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;

  -- 3. habilitador (sustituye por completo la comprobación de cuenta)
  if not v_sorteo.giro_habilitado then
    raise exception 'GIRO_BLOQUEADO';
  end if;

  -- 4. unidades ya entregadas de este premio (sin anuladas)
  select count(*) into v_entregados from ruleta.resultados r where r.premio_id = v_premio.id and not r.anulado;
  if v_entregados >= v_premio.cantidad then
    raise exception 'PREMIO_AGOTADO';
  end if;
  v_indice := v_entregados + 1;

  -- 5. preselección pendiente de ESTE premio
  select * into v_pre from ruleta.preseleccion ps
    where ps.premio_id = v_premio.id and not ps.consumido
    order by ps.creado_en desc limit 1;
  v_hay_pre := found;

  if v_hay_pre then
    select * into v_ganador from ruleta.participantes p
      where p.id = v_pre.participante_id
        and p.categoria_id = v_cat.id
        and p.activo
        and (v_sorteo.permitir_repetidos or not p.ya_gano);
    if found then
      v_hay_ganador := true;
      v_fue_preset := true;
    end if;
  end if;

  -- aleatorio entre los elegibles
  if not v_hay_ganador then
    select * into v_ganador from ruleta.participantes p
      where p.categoria_id = v_cat.id
        and p.activo
        and (v_sorteo.permitir_repetidos or not p.ya_gano)
      order by random() limit 1;
    v_hay_ganador := found;
    if not v_hay_ganador then
      raise exception 'SIN_PARTICIPANTES';
    end if;
  end if;

  -- la preselección pendiente se gasta con este giro (se usara o no)
  if v_hay_pre then
    update ruleta.preseleccion ps set consumido = true where ps.id = v_pre.id;
  end if;

  -- marcar al ganador
  if not v_sorteo.permitir_repetidos then
    update ruleta.participantes p set ya_gano = true where p.id = v_ganador.id;
  end if;

  -- 6. registro (snapshots del premio + unidad)
  insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, nombre_participante,
                                 categoria_nombre, premio_descripcion, premio_valor,
                                 fue_preseleccionado, girado_por, premio_id, premio_cantidad_indice)
  values (v_sorteo.id, v_cat.id, v_ganador.id, v_ganador.nombre,
          v_cat.nombre, v_premio.descripcion, v_premio.valor,
          v_fue_preset, (select auth.uid()), v_premio.id, v_indice);

  -- re-bloqueo automático
  if v_sorteo.auto_bloquear_tras_giro then
    update ruleta.sorteos s set giro_habilitado = false where s.id = v_sorteo.id;
  end if;

  -- 7. fue_preseleccionado nunca sale de aquí
  return query select v_ganador.id, v_ganador.nombre::text, v_cat.nombre::text,
                      v_premio.id, v_premio.descripcion::text, v_premio.valor::numeric,
                      v_indice, v_premio.cantidad, (v_premio.cantidad - v_indice);
end;
$fn$;
revoke all on function ruleta.girar_premio(uuid) from public;
grant execute on function ruleta.girar_premio(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- girar(p_categoria_id): DEPRECADA. Envoltorio fino para no romper un despliegue a medias:
-- toma el primer premio con unidades restantes de la categoría y llama a girar_premio.
-- ---------------------------------------------------------------------
create or replace function ruleta.girar(p_categoria_id uuid)
returns table (participante_id uuid, nombre text, categoria_nombre text,
               premio_descripcion text, premio_valor numeric)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_premio uuid;
begin
  select d.premio_id into v_premio
  from ruleta.premios_disponibles(p_categoria_id) d
  where d.restantes > 0
  order by d.orden limit 1;
  if v_premio is null then
    raise exception 'PREMIO_AGOTADO';
  end if;
  return query
    select g.participante_id, g.nombre, g.categoria_nombre, g.premio_descripcion, g.premio_valor
    from ruleta.girar_premio(v_premio) g;
end;
$fn$;
comment on function ruleta.girar(uuid) is 'DEPRECATED (ronda 2): usar ruleta.girar_premio(p_premio_id).';
revoke all on function ruleta.girar(uuid) from public;
grant execute on function ruleta.girar(uuid) to anon, authenticated;

-- =====================================================================
-- Ruleta CSD - ronda 4, fase 1: números de prueba (RD-10, RD-11).
-- Un participante `es_prueba` queda fuera del sorteo (pozo, contadores, cobertura) pero sigue en la hoja
-- del panel, en gris, hasta que se borra. Aditiva y repetible. Requiere 08, 10, 12, 13.
-- =====================================================================

alter table ruleta.participantes add column if not exists es_prueba boolean not null default false;
comment on column ruleta.participantes.es_prueba is
  'true = número de prueba: queda fuera del sorteo (numeros_en_juego, numeros_respaldo, conteos_publicos, cobertura de resumen_stock) pero sigue en la hoja del panel. No es lo mismo que activo (presente/ausente).';

create index if not exists ix_participantes_es_prueba on ruleta.participantes (sorteo_id) where es_prueba;

-- ---------------------------------------------------------------------
-- Las cuatro funciones del pozo y los conteos: cuerpo idéntico al vigente + `and not p.es_prueba`.
-- ---------------------------------------------------------------------
create or replace function ruleta.numeros_en_juego(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select p.id, p.numero
  from ruleta.participantes p
  join ruleta.sorteos s    on s.id = p.sorteo_id
  join ruleta.categorias c on c.id = p.categoria_id
  where p.sorteo_id = p_sorteo_id
    and p.numero is not null
    and p.activo                                   -- "está presente"
    and not p.es_prueba                            -- los de prueba nunca entran al pozo
    and c.activa
    and (s.permitir_repetidos or not p.ya_gano)
    and (s.estado = 'activo' or ruleta.es_admin()) -- el admin puede previsualizar en borrador
    -- su categoría aún tiene premios: un número con la categoría agotada sale solo de la tira
    -- en lugar de producir un ganador sin premio (RC13)
    and exists (
      select 1 from ruleta.premios pr
      where pr.categoria_id = p.categoria_id
        and pr.activo
        and pr.cantidad > (select count(*) from ruleta.resultados r where r.premio_id = pr.id and not r.anulado)
    )
  order by p.numero;
$fn$;
revoke all on function ruleta.numeros_en_juego(uuid) from public;
grant execute on function ruleta.numeros_en_juego(uuid) to anon, authenticated;

create or replace function ruleta.numeros_respaldo(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select p.id, p.numero
  from ruleta.participantes p
  join ruleta.sorteos s on s.id = p.sorteo_id
  where p.sorteo_id = p_sorteo_id
    and p.numero is not null
    and p.activo
    and not p.es_prueba
    and (s.estado = 'activo' or ruleta.es_admin())
    and not exists (
      select 1 from ruleta.resultados r
      where r.participante_id = p.id and r.es_respaldo and not r.anulado
    )
  order by p.numero;
$fn$;
revoke all on function ruleta.numeros_respaldo(uuid) from public;
grant execute on function ruleta.numeros_respaldo(uuid) to anon, authenticated;

create or replace function ruleta.conteos_publicos(p_sorteo_id uuid)
returns table (numeros integer, unidades integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select
    (select count(*) from ruleta.participantes p
      where p.sorteo_id = s.id and p.numero is not null and not p.es_prueba)::integer,
    coalesce((select sum(pr.cantidad) from ruleta.premios pr
              join ruleta.categorias c on c.id = pr.categoria_id
              where c.sorteo_id = s.id and pr.activo), 0)::integer
  from ruleta.sorteos s
  where s.id = p_sorteo_id
    and (s.estado = 'activo' or ruleta.es_admin());
$fn$;
revoke all on function ruleta.conteos_publicos(uuid) from public;
grant execute on function ruleta.conteos_publicos(uuid) to anon, authenticated;

-- resumen_stock: los de prueba no cuentan en números, presentes ni cobertura. Misma firma que la 13.
create or replace function ruleta.resumen_stock(p_sorteo_id uuid)
returns table (premios integer, unidades integer, entregadas integer, restantes integer,
               monto_total numeric, monto_entregado numeric, monto_restante numeric,
               numeros integer, presentes integer, en_juego integer,
               sin_premio integer, cobertura integer)
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return query
    with s as (select * from ruleta.stock_premios(p_sorteo_id)),
    t as (
      select count(*)::integer                       as x_premios,
             coalesce(sum(s.cantidad), 0)::integer   as x_unidades,
             coalesce(sum(s.entregados), 0)::integer as x_entregadas,
             coalesce(sum(s.restantes), 0)::integer  as x_restantes,
             coalesce(sum(s.monto_total), 0)::numeric     as x_mt,
             coalesce(sum(s.monto_entregado), 0)::numeric as x_me,
             coalesce(sum(s.monto_restante), 0)::numeric  as x_mr
      from s
    ),
    n as (
      select count(*) filter (where p.numero is not null)::integer as x_numeros,
             count(*) filter (where p.numero is not null and p.activo)::integer as x_presentes,
             -- presentes que aún no tienen ningún premio vigente
             count(*) filter (
               where p.numero is not null and p.activo
                 and not exists (select 1 from ruleta.resultados r where r.participante_id = p.id and not r.anulado)
             )::integer as x_sin_premio
      from ruleta.participantes p
      where p.sorteo_id = p_sorteo_id
        and not p.es_prueba
    ),
    j as (select count(*)::integer as x_en_juego from ruleta.numeros_en_juego(p_sorteo_id))
    select t.x_premios, t.x_unidades, t.x_entregadas, t.x_restantes, t.x_mt, t.x_me, t.x_mr,
           n.x_numeros, n.x_presentes, j.x_en_juego, n.x_sin_premio,
           (t.x_restantes - n.x_sin_premio)::integer
    from t, n, j;
end;
$fn$;
revoke all on function ruleta.resumen_stock(uuid) from public, anon;
grant execute on function ruleta.resumen_stock(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Marca / desmarca en bloque. NO toca activo, ya_gano ni resultados (E12).
-- ---------------------------------------------------------------------
create or replace function ruleta.marcar_prueba(p_ids uuid[], p_es_prueba boolean)
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_n integer := 0;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;
  update ruleta.participantes p
     set es_prueba = coalesce(p_es_prueba, false)
   where p.id = any(p_ids)
     and p.es_prueba is distinct from coalesce(p_es_prueba, false);
  get diagnostics v_n = row_count;
  return v_n;
end;
$fn$;
revoke all on function ruleta.marcar_prueba(uuid[], boolean) from public, anon;
grant execute on function ruleta.marcar_prueba(uuid[], boolean) to authenticated;

-- ---------------------------------------------------------------------
-- Borrado en bloque. Se niegan (y se devuelven por número) los que tengan algún resultado vigente (E10):
-- borrar al ganador dejaría el resultado huérfano. El resto del lote sí se borra.
-- ---------------------------------------------------------------------
create or replace function ruleta.borrar_participantes(p_ids uuid[])
returns table (borrados integer, omitidos integer, omitidos_numeros integer[])
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_borrados integer := 0;
  v_om       integer[];
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return query select 0, 0, '{}'::integer[];
    return;
  end if;

  select coalesce(array_agg(p.numero order by p.numero) filter (where p.numero is not null), '{}'::integer[])
    into v_om
    from ruleta.participantes p
   where p.id = any(p_ids)
     and exists (select 1 from ruleta.resultados r where r.participante_id = p.id and not r.anulado);

  delete from ruleta.participantes p
   where p.id = any(p_ids)
     and not exists (select 1 from ruleta.resultados r where r.participante_id = p.id and not r.anulado);
  get diagnostics v_borrados = row_count;

  return query select v_borrados,
                      (select count(*)::integer from ruleta.participantes p
                        where p.id = any(p_ids)
                          and exists (select 1 from ruleta.resultados r where r.participante_id = p.id and not r.anulado)),
                      v_om;
end;
$fn$;
revoke all on function ruleta.borrar_participantes(uuid[]) from public, anon;
grant execute on function ruleta.borrar_participantes(uuid[]) to authenticated;

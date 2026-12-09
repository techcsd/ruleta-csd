-- =====================================================================
-- Ruleta CSD - ronda 3, fase 6: inventario global y cobertura.
-- SOLO admin (hay dinero): anon no recibe nada. Aditiva y repetible. Requiere 04, 08, 09, 10.
-- Solo cuentan los premios activos; todo conteo filtra `not anulado`.
-- =====================================================================

create or replace function ruleta.stock_premios(p_sorteo_id uuid)
returns table (premio_id uuid, categoria_nombre text, articulo_nombre text,
               descripcion text, valor numeric, cantidad integer,
               entregados integer, restantes integer,
               monto_total numeric, monto_entregado numeric, monto_restante numeric)
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return query
    select pr.id, c.nombre::text, a.nombre::text, pr.descripcion::text, pr.valor::numeric, pr.cantidad,
           e.n::integer,
           greatest(pr.cantidad - e.n, 0)::integer,
           (coalesce(pr.valor, 0) * pr.cantidad)::numeric,
           (coalesce(pr.valor, 0) * e.n)::numeric,
           (coalesce(pr.valor, 0) * greatest(pr.cantidad - e.n, 0))::numeric
    from ruleta.premios pr
    join ruleta.categorias c on c.id = pr.categoria_id
    left join ruleta.articulos a on a.id = pr.articulo_id
    left join lateral (
      select count(*) as n from ruleta.resultados r where r.premio_id = pr.id and not r.anulado
    ) e on true
    where c.sorteo_id = p_sorteo_id
      and pr.activo
    order by c.orden, c.nombre, pr.orden, pr.creado_en, pr.id;
end;
$fn$;
revoke all on function ruleta.stock_premios(uuid) from public, anon;
grant execute on function ruleta.stock_premios(uuid) to authenticated;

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

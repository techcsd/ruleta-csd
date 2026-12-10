-- =====================================================================
-- Ruleta CSD - ronda 5, fase 1: la COLA de premios (RE-04, RE-10).
-- El orden de los premios deja de ser por categoría: hay un orden GLOBAL (premios.orden_cola) y la cola se
-- CALCULA (no se almacena): unidades de premio en orden, con "entregado" y "elegibles" derivados en cada consulta.
-- Por eso no puede desincronizarse de marcar_ausente() ni del respaldo (E8).
-- Aditiva y repetible. Requiere 04, 08, 16, 17.
-- =====================================================================

alter table ruleta.premios add column if not exists orden_cola integer;
comment on column ruleta.premios.orden_cola is
  'Orden GLOBAL del sorteo (ronda 5): 0 sale primero. null = al final, por (categoria.orden, premio.orden). Lo escribe fijar_orden_cola().';

-- Backfill idempotente: solo los que aún están en null. Segunda pasada: no cambia nada.
update ruleta.premios p
   set orden_cola = c.orden * 1000 + p.orden
  from ruleta.categorias c
 where c.id = p.categoria_id
   and p.orden_cola is null;

create index if not exists ix_premios_orden_cola on ruleta.premios (orden_cola);

-- ---------------------------------------------------------------------
-- _cola: la cola de UNIDADES de un sorteo. INTERNA (nadie la ejecuta desde fuera): lleva categoria_id, que
-- no puede salir por ninguna superficie pública. La usan cola_premios (admin), premio_actual y el motor.
--  · un premio con cantidad = 4 ocupa 4 filas seguidas (unidad_indice 1..4);
--  · entregado = la unidad ya cuenta entre los resultados vigentes (misma regla que el stock: se cuentan
--    los no anulados, y las unidades 1..n son las entregadas);
--  · elegibles = quién podría ganar esa unidad AHORA: de su categoría (activa), presente, no de prueba y,
--    salvo permitir_repetidos, que no haya ganado ya.
-- ---------------------------------------------------------------------
create or replace function ruleta._cola(p_sorteo_id uuid)
returns table (posicion integer, premio_id uuid, categoria_id uuid, descripcion text, valor numeric,
               icono text, cantidad integer, unidad_indice integer, entregado boolean, elegibles integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  with base as (
    select pr.id as pid, pr.categoria_id as cid, pr.descripcion as descr, pr.valor as val, pr.icono as ico,
           pr.cantidad as cant, pr.orden_cola as oc, pr.orden as po, pr.creado_en as pcreado, c.orden as co,
           (select count(*) from ruleta.resultados r where r.premio_id = pr.id and not r.anulado)::integer as entregados,
           (select count(*) from ruleta.participantes p
             where p.categoria_id = pr.categoria_id
               and c.activa
               and p.activo
               and not p.es_prueba
               and (s.permitir_repetidos or not p.ya_gano))::integer as eleg
      from ruleta.premios pr
      join ruleta.categorias c on c.id = pr.categoria_id
      join ruleta.sorteos s    on s.id = c.sorteo_id
     where c.sorteo_id = p_sorteo_id
       and pr.activo
  )
  select (row_number() over (order by coalesce(b.oc, 999999), b.co, b.po, b.pcreado, b.pid, u.n))::integer,
         b.pid, b.cid, b.descr::text, b.val::numeric, b.ico::text, b.cant, u.n::integer,
         (u.n <= b.entregados), b.eleg
    from base b
   cross join lateral generate_series(1, b.cant) as u(n)
   order by 1;
$fn$;
revoke all on function ruleta._cola(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- cola_premios: SOLO admin (lleva categoria_id).
-- ---------------------------------------------------------------------
create or replace function ruleta.cola_premios(p_sorteo_id uuid)
returns table (posicion integer, premio_id uuid, categoria_id uuid, descripcion text, valor numeric,
               icono text, cantidad integer, unidad_indice integer, entregado boolean, elegibles integer)
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return query select * from ruleta._cola(p_sorteo_id);
end;
$fn$;
revoke all on function ruleta.cola_premios(uuid) from public, anon;
grant execute on function ruleta.cola_premios(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- premio_actual: la primera unidad pendiente CON elegibles (RE-10 / E9). Un premio sin elegibles sencillamente
-- no es nunca el actual: se salta solo. 0 filas si no queda ninguna. INTERNA: la llaman el motor y estado_publico
-- (que decide qué parte del resultado sale por fuera).
-- ---------------------------------------------------------------------
create or replace function ruleta.premio_actual(p_sorteo_id uuid)
returns table (posicion integer, premio_id uuid, categoria_id uuid, descripcion text, valor numeric,
               icono text, cantidad integer, unidad_indice integer, entregado boolean, elegibles integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select * from ruleta._cola(p_sorteo_id) q
   where not q.entregado and q.elegibles > 0
   order by q.posicion
   limit 1;
$fn$;
revoke all on function ruleta.premio_actual(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- fijar_orden_cola: recibe los ids de premio en el orden deseado y escribe orden_cola = 0, 1, 2…
-- Los premios del mismo sorteo que no vengan en la lista van detrás, conservando su orden relativo.
-- ---------------------------------------------------------------------
create or replace function ruleta.fijar_orden_cola(p_ids uuid[])
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_sorteo uuid;
  v_n      integer;
  v_otros  integer;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  v_n := coalesce(array_length(p_ids, 1), 0);
  if v_n = 0 then
    return 0;
  end if;

  -- todos los ids deben ser premios del MISMO sorteo
  select c.sorteo_id into v_sorteo
    from ruleta.premios pr join ruleta.categorias c on c.id = pr.categoria_id
   where pr.id = any (p_ids)
   limit 1;
  if v_sorteo is null
     or (select count(distinct pr.id) from ruleta.premios pr join ruleta.categorias c on c.id = pr.categoria_id
          where pr.id = any (p_ids) and c.sorteo_id = v_sorteo) <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'PREMIO_INVALIDO';
  end if;

  -- los ids repetidos cuentan una sola vez (gana la primera aparición)
  update ruleta.premios pr
     set orden_cola = t.ord - 1
    from (select x.id, row_number() over (order by min(x.ord)) as ord
            from unnest(p_ids) with ordinality as x(id, ord)
           group by x.id) t
   where pr.id = t.id;

  -- el resto del sorteo, detrás, en el orden en que ya estaba
  select count(*) into v_otros from (select distinct x from unnest(p_ids) x) d;
  update ruleta.premios pr
     set orden_cola = v_otros + r.rn - 1
    from (select p2.id,
                 row_number() over (order by coalesce(p2.orden_cola, 999999), c2.orden, p2.orden, p2.creado_en, p2.id) as rn
            from ruleta.premios p2 join ruleta.categorias c2 on c2.id = p2.categoria_id
           where c2.sorteo_id = v_sorteo and not (p2.id = any (p_ids))) r
   where pr.id = r.id;

  return v_otros;
end;
$fn$;
revoke all on function ruleta.fijar_orden_cola(uuid[]) from public, anon;
grant execute on function ruleta.fijar_orden_cola(uuid[]) to authenticated;

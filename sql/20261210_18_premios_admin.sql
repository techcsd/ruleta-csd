-- =====================================================================
-- Ruleta CSD - ronda 4, fase 3: gestión de premios y del catálogo (RD-17, RD-18, RD-19).
-- El guardia vive AQUÍ, no en el botón: un premio con resultados vigentes no se mueve ni se borra (E8, E9).
-- Aditiva y repetible. Requiere 04, 09, 17.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Mover un premio a otra categoría DEL MISMO sorteo. Se niega si ya entregó unidades: resultados.categoria_id y
-- el premio dejarían de coincidir y el Inventario no cuadraría.
-- ---------------------------------------------------------------------
create or replace function ruleta.mover_premio(p_premio_id uuid, p_categoria_id uuid)
returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_premio ruleta.premios%rowtype;
  v_origen ruleta.categorias%rowtype;
  v_destino ruleta.categorias%rowtype;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  select * into v_premio from ruleta.premios pr where pr.id = p_premio_id for update;
  if not found then
    raise exception 'PREMIO_INVALIDO';
  end if;
  select * into v_destino from ruleta.categorias c where c.id = p_categoria_id;
  if not found then
    raise exception 'CATEGORIA_INVALIDA';
  end if;
  if v_premio.categoria_id = p_categoria_id then
    raise exception 'CATEGORIA_IGUAL';
  end if;
  select * into v_origen from ruleta.categorias c where c.id = v_premio.categoria_id;
  if v_origen.sorteo_id is distinct from v_destino.sorteo_id then
    raise exception 'CATEGORIA_OTRO_SORTEO';
  end if;
  if exists (select 1 from ruleta.resultados r where r.premio_id = v_premio.id and not r.anulado) then
    raise exception 'PREMIO_CON_RESULTADOS';
  end if;

  update ruleta.premios pr
     set categoria_id = p_categoria_id,
         orden = (select coalesce(max(x.orden), -1) + 1 from ruleta.premios x where x.categoria_id = p_categoria_id)
   where pr.id = p_premio_id;
end;
$fn$;
revoke all on function ruleta.mover_premio(uuid, uuid) from public, anon;
grant execute on function ruleta.mover_premio(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Borrar un premio. Misma negativa: con resultados vigentes se desactiva, no se borra (E9).
-- ---------------------------------------------------------------------
create or replace function ruleta.borrar_premio(p_premio_id uuid)
returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if not exists (select 1 from ruleta.premios pr where pr.id = p_premio_id) then
    raise exception 'PREMIO_INVALIDO';
  end if;
  if exists (select 1 from ruleta.resultados r where r.premio_id = p_premio_id and not r.anulado) then
    raise exception 'PREMIO_CON_RESULTADOS';
  end if;
  delete from ruleta.premios pr where pr.id = p_premio_id;
end;
$fn$;
revoke all on function ruleta.borrar_premio(uuid) from public, anon;
grant execute on function ruleta.borrar_premio(uuid) to authenticated;

-- La versión en bloque: borra los limpios y devuelve el nombre de los omitidos.
create or replace function ruleta.borrar_premios(p_ids uuid[])
returns table (borrados integer, omitidos integer, omitidos_nombres text[])
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_borrados integer := 0;
  v_nombres  text[];
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return query select 0, 0, '{}'::text[];
    return;
  end if;

  select coalesce(array_agg(pr.descripcion::text order by pr.descripcion), '{}'::text[])
    into v_nombres
    from ruleta.premios pr
   where pr.id = any(p_ids)
     and exists (select 1 from ruleta.resultados r where r.premio_id = pr.id and not r.anulado);

  delete from ruleta.premios pr
   where pr.id = any(p_ids)
     and not exists (select 1 from ruleta.resultados r where r.premio_id = pr.id and not r.anulado);
  get diagnostics v_borrados = row_count;

  return query select v_borrados, coalesce(cardinality(v_nombres), 0), v_nombres;
end;
$fn$;
revoke all on function ruleta.borrar_premios(uuid[]) from public, anon;
grant execute on function ruleta.borrar_premios(uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- Catálogo (RD-19). ruleta.articulos ya tiene RLS de admin para todo (policy articulos_admin_all, migración 09:
-- `for all` + grant select/insert/update/delete a authenticated), así que no hace falta ninguna policy nueva.
-- borrar_articulo: si algún premio lo usa NO borra, lo desactiva (sin error: la interfaz lo explica).
-- ---------------------------------------------------------------------
create or replace function ruleta.borrar_articulo(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if exists (select 1 from ruleta.premios pr where pr.articulo_id = p_id) then
    update ruleta.articulos a set activo = false where a.id = p_id;
  else
    delete from ruleta.articulos a where a.id = p_id;
  end if;
end;
$fn$;
revoke all on function ruleta.borrar_articulo(uuid) from public, anon;
grant execute on function ruleta.borrar_articulo(uuid) to authenticated;

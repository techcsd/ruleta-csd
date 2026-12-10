-- =====================================================================
-- Ruleta CSD - ronda 4, fase 2: íconos de premio (RD-14).
-- `icono` es la CLAVE del set de íconos del frontend. null = se adivina por el nombre y, si no, se usa el genérico.
-- Viaja DENTRO de la respuesta del giro (nunca en una consulta aparte: el momento de la petición delataría el giro, E7)
-- y es la copia del PREMIO, no la del catálogo (E6).
-- Aditiva y repetible. Requiere 09, 10, 12, 13, 15.
--
-- Postgres no deja cambiar el tipo de retorno con `create or replace`: las funciones con una columna nueva al final se
-- recrean con drop + create (misma firma, mismos permisos). Los cuerpos son los vigentes + `icono`.
-- =====================================================================

alter table ruleta.articulos add column if not exists icono text;
alter table ruleta.premios   add column if not exists icono text;
comment on column ruleta.articulos.icono is
  'Clave del set de íconos del frontend; null = se adivina por el nombre y, si no, se usa el genérico. Sin check: un valor desconocido cae en el genérico.';
comment on column ruleta.premios.icono is
  'Clave del set de íconos del frontend (copia del artículo al enlazarlo, como descripcion y valor); null = se adivina por el nombre y, si no, se usa el genérico. Sin check: un valor desconocido cae en el genérico.';

-- ---------------------------------------------------------------------
-- girar_numero: el ganador se decide AQUÍ. Cuerpo idéntico a la 10 + icono al final de la tabla de retorno.
-- ---------------------------------------------------------------------
drop function if exists ruleta.girar_numero(uuid);
create function ruleta.girar_numero(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer, nombre text,
               premio_id uuid, premio_descripcion text, premio_valor numeric,
               premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, numeros_restantes integer, icono text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  v_sorteo      ruleta.sorteos%rowtype;
  v_part        ruleta.participantes%rowtype;
  v_cat         ruleta.categorias%rowtype;
  v_premio      ruleta.premios%rowtype;
  v_pid         uuid;
  v_entregados  integer;
  v_indice      integer;
  v_pozo        integer;
begin
  -- 1. sorteo activo; FOR UPDATE serializa giros concurrentes
  select * into v_sorteo from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found or v_sorteo.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;

  -- el modo respaldo y el normal nunca se mezclan por accidente
  if v_sorteo.respaldo_premio_id is not null then
    raise exception 'MODO_RESPALDO_ACTIVO';
  end if;

  -- 2. habilitador
  if not v_sorteo.giro_habilitado then
    raise exception 'GIRO_BLOQUEADO';
  end if;

  -- 3. ganador: un número al azar del pozo
  select n.participante_id into v_pid
    from ruleta.numeros_en_juego(p_sorteo_id) n
   order by random() limit 1;
  if v_pid is null then
    raise exception 'SIN_NUMEROS_EN_JUEGO';
  end if;
  select * into v_part from ruleta.participantes p where p.id = v_pid;
  select * into v_cat  from ruleta.categorias c where c.id = v_part.categoria_id;

  -- 4. premio: al azar entre los de la categoría DEL GANADOR con unidades. Inalcanzable por la
  --    condición 4 del pozo: es una guarda contra errores, no un camino normal.
  select pr.* into v_premio
    from ruleta.premios pr
   where pr.categoria_id = v_cat.id
     and pr.activo
     and pr.cantidad > (select count(*) from ruleta.resultados r where r.premio_id = pr.id and not r.anulado)
   order by random() limit 1;
  if not found then
    raise exception 'PREMIO_AGOTADO';
  end if;

  -- 5. unidad que se entrega
  select count(*) into v_entregados from ruleta.resultados r where r.premio_id = v_premio.id and not r.anulado;
  v_indice := v_entregados + 1;

  -- 6. marcar al ganador
  if not v_sorteo.permitir_repetidos then
    update ruleta.participantes p set ya_gano = true where p.id = v_part.id;
  end if;

  -- 7. registro con todos los snapshots
  insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, numero_participante,
                                 nombre_participante, categoria_nombre, premio_descripcion, premio_valor,
                                 premio_id, premio_cantidad_indice, girado_por)
  values (v_sorteo.id, v_cat.id, v_part.id, v_part.numero,
          v_part.nombre, v_cat.nombre, v_premio.descripcion, v_premio.valor,
          v_premio.id, v_indice, (select auth.uid()));

  -- 8. re-bloqueo automático
  if v_sorteo.auto_bloquear_tras_giro then
    update ruleta.sorteos s set giro_habilitado = false where s.id = v_sorteo.id;
  end if;

  -- 9. cuántos números siguen en juego DESPUÉS de este giro
  select count(*) into v_pozo from ruleta.numeros_en_juego(p_sorteo_id);

  return query select v_part.id, v_part.numero, v_part.nombre::text,
                      v_premio.id, v_premio.descripcion::text, v_premio.valor::numeric,
                      v_indice, v_premio.cantidad, (v_premio.cantidad - v_indice), v_pozo,
                      v_premio.icono::text;
end;
$fn$;
revoke all on function ruleta.girar_numero(uuid) from public;
grant execute on function ruleta.girar_numero(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- rifa_respaldo: cuerpo idéntico a la 12 + icono.
-- ---------------------------------------------------------------------
drop function if exists ruleta.rifa_respaldo(uuid, uuid);
create function ruleta.rifa_respaldo(p_sorteo_id uuid, p_premio_id uuid)
returns table (participante_id uuid, numero integer, nombre text,
               premio_id uuid, premio_descripcion text, premio_valor numeric,
               premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, numeros_restantes integer, icono text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  v_sorteo      ruleta.sorteos%rowtype;
  v_part        ruleta.participantes%rowtype;
  v_cat         ruleta.categorias%rowtype;
  v_premio      ruleta.premios%rowtype;
  v_pid         uuid;
  v_entregados  integer;
  v_indice      integer;
  v_pozo        integer;
begin
  select * into v_sorteo from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found or v_sorteo.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;
  if not v_sorteo.giro_habilitado then
    raise exception 'GIRO_BLOQUEADO';
  end if;

  select * into v_premio from ruleta.premios pr where pr.id = p_premio_id;
  if not found or not v_premio.activo then
    raise exception 'PREMIO_INVALIDO';
  end if;
  select * into v_cat from ruleta.categorias c where c.id = v_premio.categoria_id;
  if not found or v_cat.sorteo_id <> p_sorteo_id then
    raise exception 'PREMIO_INVALIDO';
  end if;
  -- solo se rifa el premio que el admin armó: los dos modos no se mezclan por accidente
  if v_sorteo.respaldo_premio_id is distinct from p_premio_id then
    raise exception 'RESPALDO_NO_ARMADO';
  end if;

  select count(*) into v_entregados from ruleta.resultados r where r.premio_id = v_premio.id and not r.anulado;
  if v_entregados >= v_premio.cantidad then
    raise exception 'PREMIO_AGOTADO';
  end if;
  v_indice := v_entregados + 1;

  select n.participante_id into v_pid
    from ruleta.numeros_respaldo(p_sorteo_id) n
   order by random() limit 1;
  if v_pid is null then
    raise exception 'SIN_NUMEROS_EN_JUEGO';
  end if;
  select * into v_part from ruleta.participantes p where p.id = v_pid;

  insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, numero_participante,
                                 nombre_participante, categoria_nombre, premio_descripcion, premio_valor,
                                 premio_id, premio_cantidad_indice, girado_por, es_respaldo)
  values (v_sorteo.id, v_cat.id, v_part.id, v_part.numero,
          v_part.nombre, v_cat.nombre, v_premio.descripcion, v_premio.valor,
          v_premio.id, v_indice, (select auth.uid()), true);

  if v_sorteo.auto_bloquear_tras_giro then
    update ruleta.sorteos s set giro_habilitado = false where s.id = v_sorteo.id;
  end if;
  -- última unidad entregada: el sorteo vuelve solo al modo normal
  if v_indice >= v_premio.cantidad then
    update ruleta.sorteos s set respaldo_premio_id = null where s.id = v_sorteo.id;
  end if;

  select count(*) into v_pozo from ruleta.numeros_respaldo(p_sorteo_id);

  return query select v_part.id, v_part.numero, v_part.nombre::text,
                      v_premio.id, v_premio.descripcion::text, v_premio.valor::numeric,
                      v_indice, v_premio.cantidad, (v_premio.cantidad - v_indice), v_pozo,
                      v_premio.icono::text;
end;
$fn$;
revoke all on function ruleta.rifa_respaldo(uuid, uuid) from public;
grant execute on function ruleta.rifa_respaldo(uuid, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- girar_remoto: cuerpo idéntico a la 15 + icono (devuelve lo mismo que las dos anteriores).
-- ---------------------------------------------------------------------
drop function if exists ruleta.girar_remoto(uuid);
create function ruleta.girar_remoto(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer, nombre text,
               premio_id uuid, premio_descripcion text, premio_valor numeric,
               premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, numeros_restantes integer, icono text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_n    integer := 0;
  v_i    integer := 0;
  v_resp uuid;
begin
  -- Espera hasta ~1,5 s a que la petición del admin esté confirmada (cada intento ve lo ya confirmado) y la reclama.
  loop
    update ruleta.sorteos s
       set giro_atendido = s.giro_solicitud
     where s.id = p_sorteo_id
       and s.estado = 'activo'
       and s.giro_solicitud > s.giro_atendido
       and s.giro_solicitado_en > now() - interval '20 seconds';
    get diagnostics v_n = row_count;
    exit when v_n > 0 or v_i >= 30;
    v_i := v_i + 1;
    perform pg_sleep(0.05);
  end loop;
  if v_n = 0 then
    return; -- nadie lo pidió (o ya lo reclamó otra presentación)
  end if;

  select s.respaldo_premio_id into v_resp from ruleta.sorteos s where s.id = p_sorteo_id;
  if v_resp is not null then
    return query select * from ruleta.rifa_respaldo(p_sorteo_id, v_resp);
  else
    return query select * from ruleta.girar_numero(p_sorteo_id);
  end if;
end;
$fn$;
revoke all on function ruleta.girar_remoto(uuid) from public;
grant execute on function ruleta.girar_remoto(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- resultados_publicos(uuid, integer): + icono (copia del premio, ya con el retraso de 8 s). La de 1 argumento
-- (deprecada) no se toca: sigue llamando a esta con select-list explícita y devuelve lo mismo que antes.
-- ---------------------------------------------------------------------
drop function if exists ruleta.resultados_publicos(uuid, integer);
create function ruleta.resultados_publicos(p_sorteo_id uuid, p_limite integer)
returns table (numero_participante integer, nombre_participante text,
               premio_descripcion text, premio_valor numeric, girado_en timestamptz,
               premio_id uuid, premio_cantidad_indice integer, premio_cantidad integer,
               es_respaldo boolean, icono text)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select r.numero_participante, r.nombre_participante, r.premio_descripcion,
         r.premio_valor::numeric, r.girado_en,
         r.premio_id, r.premio_cantidad_indice, p.cantidad, r.es_respaldo, p.icono
  from ruleta.resultados r
  join ruleta.sorteos s on s.id = r.sorteo_id
  left join ruleta.premios p on p.id = r.premio_id
  where r.sorteo_id = p_sorteo_id
    and s.estado = 'activo'
    and not r.anulado
    and r.girado_en <= now() - interval '8 seconds'
  order by r.girado_en desc
  limit least(greatest(coalesce(p_limite, 100), 1), 500);
$fn$;
revoke all on function ruleta.resultados_publicos(uuid, integer) from public;
grant execute on function ruleta.resultados_publicos(uuid, integer) to anon, authenticated;

-- ---------------------------------------------------------------------
-- stock_premios y premios_sobrantes (admin): + icono al final.
-- ---------------------------------------------------------------------
drop function if exists ruleta.stock_premios(uuid);
create function ruleta.stock_premios(p_sorteo_id uuid)
returns table (premio_id uuid, categoria_nombre text, articulo_nombre text,
               descripcion text, valor numeric, cantidad integer,
               entregados integer, restantes integer,
               monto_total numeric, monto_entregado numeric, monto_restante numeric,
               icono text)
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
           (coalesce(pr.valor, 0) * greatest(pr.cantidad - e.n, 0))::numeric,
           pr.icono::text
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

drop function if exists ruleta.premios_sobrantes(uuid);
create function ruleta.premios_sobrantes(p_sorteo_id uuid)
returns table (premio_id uuid, categoria_id uuid, categoria_nombre text, descripcion text,
               valor numeric, cantidad integer, entregados integer, restantes integer, icono text)
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return query
    select pr.id, c.id, c.nombre::text, pr.descripcion::text, pr.valor::numeric, pr.cantidad,
           e.n::integer, (pr.cantidad - e.n)::integer, pr.icono::text
    from ruleta.premios pr
    join ruleta.categorias c on c.id = pr.categoria_id
    left join lateral (
      select count(*) as n from ruleta.resultados r where r.premio_id = pr.id and not r.anulado
    ) e on true
    where c.sorteo_id = p_sorteo_id
      and pr.activo
      and pr.cantidad > e.n
    order by pr.valor desc nulls last, pr.descripcion, pr.id;
end;
$fn$;
revoke all on function ruleta.premios_sobrantes(uuid) from public, anon;
grant execute on function ruleta.premios_sobrantes(uuid) to authenticated;

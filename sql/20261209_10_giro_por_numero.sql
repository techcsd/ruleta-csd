-- =====================================================================
-- Ruleta CSD - ronda 3, fase 3: el motor nuevo. NÚMERO → CATEGORÍA → PREMIO.
-- Se sortea un número; la categoría de ese número decide de qué premios puede salir el premio.
-- Aditiva y repetible. Requiere 04, 05, 08. NO toca girar_premio(uuid) ni girar(uuid).
-- =====================================================================

-- Columnas que usa este motor y que se documentan en la fase 5 (respaldo). Se añaden aquí porque
-- girar_numero debe negarse en modo respaldo y resultados_publicos devuelve es_respaldo.
-- La migración 12 repite el `add column if not exists`: es inocuo.
alter table ruleta.resultados add column if not exists es_respaldo boolean not null default false;
alter table ruleta.sorteos
  add column if not exists respaldo_premio_id uuid references ruleta.premios(id) on delete set null;

-- ---------------------------------------------------------------------
-- El pozo: qué números pueden ganar ahora mismo. SOLO devuelve números (y el id opaco que la
-- tira necesita para posarse sobre el ganador). Ni nombres ni categorías.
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

-- ---------------------------------------------------------------------
-- Totales para los contadores públicos ("Quedan 37 de 104 números", "42 de 104 entregados").
-- La pantalla pública ya no puede leer participantes ni premios por categoría: solo recibe dos
-- cifras agregadas (sin nombres, sin categorías, sin dinero).
-- ---------------------------------------------------------------------
create or replace function ruleta.conteos_publicos(p_sorteo_id uuid)
returns table (numeros integer, unidades integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select
    (select count(*) from ruleta.participantes p where p.sorteo_id = s.id and p.numero is not null)::integer,
    coalesce((select sum(pr.cantidad) from ruleta.premios pr
              join ruleta.categorias c on c.id = pr.categoria_id
              where c.sorteo_id = s.id and pr.activo), 0)::integer
  from ruleta.sorteos s
  where s.id = p_sorteo_id
    and (s.estado = 'activo' or ruleta.es_admin());
$fn$;
revoke all on function ruleta.conteos_publicos(uuid) from public;
grant execute on function ruleta.conteos_publicos(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- El giro: el ganador se decide AQUÍ, en PostgreSQL.
-- No lee ni devuelve fue_preseleccionado; ruleta.preseleccion no se consulta.
-- ---------------------------------------------------------------------
create or replace function ruleta.girar_numero(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer, nombre text,
               premio_id uuid, premio_descripcion text, premio_valor numeric,
               premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, numeros_restantes integer)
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
                      v_indice, v_premio.cantidad, (v_premio.cantidad - v_indice), v_pozo;
end;
$fn$;
revoke all on function ruleta.girar_numero(uuid) from public;
-- No exige cuenta (como girar_premio): la barrera es el interruptor giro_habilitado.
grant execute on function ruleta.girar_numero(uuid) to anon, authenticated;

comment on function ruleta.girar_premio(uuid) is 'DEPRECATED (ronda 3): usar ruleta.girar_numero(p_sorteo_id).';
comment on function ruleta.girar(uuid)        is 'DEPRECATED (ronda 3): usar ruleta.girar_numero(p_sorteo_id).';

-- ---------------------------------------------------------------------
-- Ganadores públicos: SIN categoría (RC9). Retraso de 8 s, sin anulados, con límite.
-- La versión de 2 argumentos NO lleva `default`: con `f(uuid)` ya existiendo, un `f(uuid, int default 100)`
-- haría ambigua la llamada f(x) ("function is not unique"). El frontend siempre pasa el límite.
-- ---------------------------------------------------------------------
create or replace function ruleta.resultados_publicos(p_sorteo_id uuid, p_limite integer)
returns table (numero_participante integer, nombre_participante text,
               premio_descripcion text, premio_valor numeric, girado_en timestamptz,
               premio_id uuid, premio_cantidad_indice integer, premio_cantidad integer,
               es_respaldo boolean)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select r.numero_participante, r.nombre_participante, r.premio_descripcion,
         r.premio_valor::numeric, r.girado_en,
         r.premio_id, r.premio_cantidad_indice, p.cantidad, r.es_respaldo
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

-- Envoltorio DEPRECADO de 1 argumento: mismo tipo de retorno que antes (no se puede borrar una función),
-- pero categoria_nombre sale siempre null: la categoría ya no se filtra por ninguna superficie pública.
create or replace function ruleta.resultados_publicos(p_sorteo_id uuid)
returns table (nombre_participante text, categoria_nombre text,
               premio_descripcion text, premio_valor numeric, girado_en timestamptz,
               premio_id uuid, premio_cantidad_indice integer, premio_cantidad integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select g.nombre_participante, null::text, g.premio_descripcion, g.premio_valor, g.girado_en,
         g.premio_id, g.premio_cantidad_indice, g.premio_cantidad
  from ruleta.resultados_publicos(p_sorteo_id, 500) g;
$fn$;
revoke all on function ruleta.resultados_publicos(uuid) from public;
grant execute on function ruleta.resultados_publicos(uuid) to anon, authenticated;
comment on function ruleta.resultados_publicos(uuid) is
  'DEPRECATED (ronda 3): usar ruleta.resultados_publicos(p_sorteo_id, p_limite). categoria_nombre ya sale siempre null.';

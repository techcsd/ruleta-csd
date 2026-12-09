-- =====================================================================
-- Ruleta CSD - ronda 3, fase 5: rifa de respaldo.
-- Va PREMIO PRIMERO (al revés que el sorteo principal) y se activa a mano solo cuando hace falta:
-- se elige un premio sobrante y se sortea entre los PRESENTES, sin mirar categorías ni ya_gano.
-- Aditiva y repetible. Requiere 04, 05, 08, 10 (que ya añade las dos columnas; aquí se repiten).
-- =====================================================================

alter table ruleta.resultados add column if not exists es_respaldo boolean not null default false;
alter table ruleta.sorteos
  add column if not exists respaldo_premio_id uuid references ruleta.premios(id) on delete set null;

comment on column ruleta.resultados.es_respaldo is
  'true si el premio salió de la rifa de respaldo (rifa_respaldo). No toca participantes.ya_gano.';
comment on column ruleta.sorteos.respaldo_premio_id is
  'Si no es null el sorteo está en MODO RESPALDO: la pantalla pública rifa ESE premio con numeros_respaldo() y girar_numero() se niega (MODO_RESPALDO_ACTIVO). Solo un admin lo cambia (RLS sorteos_admin_all). Se limpia solo al entregarse la última unidad.';

-- ---------------------------------------------------------------------
-- Premios sobrantes (admin): todo premio activo de cualquier categoría del sorteo con unidades por entregar.
-- ---------------------------------------------------------------------
create or replace function ruleta.premios_sobrantes(p_sorteo_id uuid)
returns table (premio_id uuid, categoria_id uuid, categoria_nombre text, descripcion text,
               valor numeric, cantidad integer, entregados integer, restantes integer)
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  return query
    select pr.id, c.id, c.nombre::text, pr.descripcion::text, pr.valor::numeric, pr.cantidad,
           e.n::integer, (pr.cantidad - e.n)::integer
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

-- ---------------------------------------------------------------------
-- Pozo de respaldo: SOLO presentes con número. La categoría se ignora; ya_gano se ignora (RC18: alguien
-- puede terminar la noche con dos premios). Se excluye a quien ya ganó un premio de RESPALDO vigente (E15).
-- Solo números, igual que numeros_en_juego.
-- ---------------------------------------------------------------------
create or replace function ruleta.numeros_respaldo(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer)
language sql stable security definer set search_path = ruleta, public, pg_temp as $fn$
  select p.id, p.numero
  from ruleta.participantes p
  join ruleta.sorteos s on s.id = p.sorteo_id
  where p.sorteo_id = p_sorteo_id
    and p.numero is not null
    and p.activo
    and (s.estado = 'activo' or ruleta.es_admin())
    and not exists (
      select 1 from ruleta.resultados r
      where r.participante_id = p.id and r.es_respaldo and not r.anulado
    )
  order by p.numero;
$fn$;
revoke all on function ruleta.numeros_respaldo(uuid) from public;
grant execute on function ruleta.numeros_respaldo(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- La rifa: el premio viene dado, el ganador sale de numeros_respaldo. NO toca ya_gano.
-- Exige sorteo activo, giro_habilitado, el premio armado en sorteos.respaldo_premio_id y respeta
-- auto_bloquear_tras_giro. Misma forma de retorno que girar_numero.
-- ---------------------------------------------------------------------
create or replace function ruleta.rifa_respaldo(p_sorteo_id uuid, p_premio_id uuid)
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
                      v_indice, v_premio.cantidad, (v_premio.cantidad - v_indice), v_pozo;
end;
$fn$;
revoke all on function ruleta.rifa_respaldo(uuid, uuid) from public;
grant execute on function ruleta.rifa_respaldo(uuid, uuid) to anon, authenticated;

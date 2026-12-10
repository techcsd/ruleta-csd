-- =====================================================================
-- Ruleta CSD - ronda 5b: PARTICIPANTES PREFERENCIALES y PREMIOS PREMIUM.
-- El admin marca a ciertas personas como preferenciales y a ciertos premios como premium. Al sortear un premio premium,
-- los preferenciales de la categoría pesan MÁS en el sorteo (no es exclusivo: el resto sigue pudiendo ganar). Los premios
-- que no son premium se sortean exactamente igual que antes.
-- El ganador se sigue decidiendo AQUÍ, en PostgreSQL. Nada de esto sale por estado_publico: la tira muestra a todos los
-- elegibles igual y los flags no se devuelven nunca por ninguna función pública. participantes no es legible por anon.
-- Aditiva y repetible. Requiere 21.
-- =====================================================================

alter table ruleta.participantes add column if not exists preferencial boolean not null default false;
comment on column ruleta.participantes.preferencial is
  'true = preferencial: pesa más al sortear un premio premium (girar_premio_actual). Solo lo cambia un admin (RLS). Nunca sale por una función pública.';

alter table ruleta.premios add column if not exists premium boolean not null default false;
comment on column ruleta.premios.premium is
  'true = premio premium: su ganador se elige con mayor probabilidad entre los participantes preferenciales de la categoría (peso 5 contra 1).';

-- ---------------------------------------------------------------------
-- girar_premio_actual: cuerpo idéntico a la 21; solo cambia la elección del ganador (paso 5).
--  · premio normal: uno al azar, igual que siempre;
--  · premio premium: sorteo PONDERADO. Cada elegible recibe la clave  -ln(1-random()) / peso  y gana la menor
--    (método exponencial: equivale a elegir con probabilidad proporcional al peso). Peso 5 para un preferencial, 1 para el resto.
-- ---------------------------------------------------------------------
create or replace function ruleta.girar_premio_actual(p_sorteo_id uuid)
returns table (participante_id uuid, nombre text, premio_id uuid, premio_descripcion text,
               premio_valor numeric, premio_icono text, premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, proximo_descripcion text, proximo_icono text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  c_peso_preferencial constant numeric := 5;
  v_sorteo  ruleta.sorteos%rowtype;
  v_unidad  record;
  v_prox    record;
  v_part    ruleta.participantes%rowtype;
  v_cat     ruleta.categorias%rowtype;
  v_premio  ruleta.premios%rowtype;
begin
  select * into v_sorteo from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found or v_sorteo.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;
  if v_sorteo.respaldo_premio_id is not null then
    raise exception 'MODO_RESPALDO_ACTIVO';
  end if;
  if not v_sorteo.giro_habilitado then
    raise exception 'GIRO_BLOQUEADO';
  end if;

  select * into v_unidad from ruleta.premio_actual(p_sorteo_id);
  if v_unidad.premio_id is null then
    if exists (select 1 from ruleta._cola(p_sorteo_id) q where not q.entregado) then
      raise exception 'SIN_PARTICIPANTES_ELEGIBLES';
    end if;
    raise exception 'SIN_PREMIOS_EN_COLA';
  end if;
  select * into v_premio from ruleta.premios pr where pr.id = v_unidad.premio_id;
  select * into v_cat    from ruleta.categorias c where c.id = v_unidad.categoria_id;

  select p.* into v_part
    from ruleta.participantes p
   where p.categoria_id = v_cat.id
     and p.activo
     and not p.es_prueba
     and (v_sorteo.permitir_repetidos or not p.ya_gano)
   order by case
              when v_premio.premium
                then (-ln(1 - random())) / (case when p.preferencial then c_peso_preferencial else 1 end)
              else random()
            end
   limit 1;
  if not found then
    raise exception 'SIN_PARTICIPANTES_ELEGIBLES';
  end if;

  insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, numero_participante,
                                 nombre_participante, categoria_nombre, premio_descripcion, premio_valor,
                                 premio_id, premio_cantidad_indice, girado_por)
  values (v_sorteo.id, v_cat.id, v_part.id, v_part.numero,
          v_part.nombre, v_cat.nombre, v_premio.descripcion, v_premio.valor,
          v_premio.id, v_unidad.unidad_indice, (select auth.uid()));

  if not v_sorteo.permitir_repetidos then
    update ruleta.participantes p set ya_gano = true where p.id = v_part.id;
  end if;

  if v_sorteo.auto_bloquear_tras_giro then
    update ruleta.sorteos s set giro_habilitado = false where s.id = v_sorteo.id;
  end if;

  select * into v_prox from ruleta.premio_actual(p_sorteo_id);

  return query select v_part.id, v_part.nombre::text,
                      v_premio.id, v_premio.descripcion::text, v_premio.valor::numeric, v_premio.icono::text,
                      v_unidad.unidad_indice, v_premio.cantidad, (v_premio.cantidad - v_unidad.unidad_indice),
                      v_prox.descripcion::text, v_prox.icono::text;
end;
$fn$;
revoke all on function ruleta.girar_premio_actual(uuid) from public;
grant execute on function ruleta.girar_premio_actual(uuid) to anon, authenticated;
comment on function ruleta.girar_premio_actual(uuid) is
  'Ronda 5: el motor. Premio de la cabeza de la cola → participante de SU categoría (activo, no de prueba, sin premio ya salvo permitir_repetidos). Premio normal: al azar. Premio premium: ponderado, los preferenciales pesan 5 contra 1. Devuelve también el próximo premio.';

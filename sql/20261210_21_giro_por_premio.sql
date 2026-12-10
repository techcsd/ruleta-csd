-- =====================================================================
-- Ruleta CSD - ronda 5, fase 2: el motor INVERTIDO (RE-07, RE-12, RE-13).
--
--   ANTES (ronda 3-4):  número al azar  →  su categoría  →  premio al azar de esa categoría   (girar_numero)
--   AHORA (ronda 5):    premio de la COLA →  su categoría  →  participante al azar de esa categoría
--
-- Es la misma relación leída al revés, pero solo esta permite anunciar el premio ANTES del giro.
-- El ganador se decide AQUÍ, en PostgreSQL. Aditiva y repetible. Requiere 10, 11, 12, 15, 16, 17, 20.
-- girar_numero(uuid) y compañía NO se borran: se marcan DEPRECATED (E16).
-- =====================================================================

-- ---------------------------------------------------------------------
-- girar_premio_actual: la unidad de la cabeza de la cola + un participante al azar de SU categoría.
-- Estructura copiada de girar_numero (sorteo for update, modo respaldo, habilitador, snapshots, re-bloqueo).
-- ---------------------------------------------------------------------
create or replace function ruleta.girar_premio_actual(p_sorteo_id uuid)
returns table (participante_id uuid, nombre text, premio_id uuid, premio_descripcion text,
               premio_valor numeric, premio_icono text, premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, proximo_descripcion text, proximo_icono text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  v_sorteo  ruleta.sorteos%rowtype;
  v_unidad  record;
  v_prox    record;
  v_part    ruleta.participantes%rowtype;
  v_cat     ruleta.categorias%rowtype;
  v_premio  ruleta.premios%rowtype;
begin
  -- 1. sorteo activo; FOR UPDATE serializa giros concurrentes (dos presentaciones abiertas a la vez)
  select * into v_sorteo from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found or v_sorteo.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;

  -- 2. el modo respaldo y el normal nunca se mezclan por accidente
  if v_sorteo.respaldo_premio_id is not null then
    raise exception 'MODO_RESPALDO_ACTIVO';
  end if;

  -- 3. habilitador
  if not v_sorteo.giro_habilitado then
    raise exception 'GIRO_BLOQUEADO';
  end if;

  -- 4. cabeza de la cola: primera unidad pendiente con elegibles (los premios sin elegibles se saltan solos)
  select * into v_unidad from ruleta.premio_actual(p_sorteo_id);
  if v_unidad.premio_id is null then
    -- quedan unidades pero nadie puede ganarlas ≠ no queda nada por sortear
    if exists (select 1 from ruleta._cola(p_sorteo_id) q where not q.entregado) then
      raise exception 'SIN_PARTICIPANTES_ELEGIBLES';
    end if;
    raise exception 'SIN_PREMIOS_EN_COLA';
  end if;
  select * into v_premio from ruleta.premios pr where pr.id = v_unidad.premio_id;
  select * into v_cat    from ruleta.categorias c where c.id = v_unidad.categoria_id;

  -- 5. ganador: un participante al azar de la categoría del premio
  select p.* into v_part
    from ruleta.participantes p
   where p.categoria_id = v_cat.id
     and p.activo
     and not p.es_prueba
     and (v_sorteo.permitir_repetidos or not p.ya_gano)
   order by random() limit 1;
  if not found then
    -- el paso 4 ya lo filtró: solo pasa si alguien se marcó ausente entre medias
    raise exception 'SIN_PARTICIPANTES_ELEGIBLES';
  end if;

  -- 6. registro con los mismos campos y snapshots que siempre (numero_participante es lo que haya: puede ser null)
  insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, numero_participante,
                                 nombre_participante, categoria_nombre, premio_descripcion, premio_valor,
                                 premio_id, premio_cantidad_indice, girado_por)
  values (v_sorteo.id, v_cat.id, v_part.id, v_part.numero,
          v_part.nombre, v_cat.nombre, v_premio.descripcion, v_premio.valor,
          v_premio.id, v_unidad.unidad_indice, (select auth.uid()));

  -- 7. marcar al ganador
  if not v_sorteo.permitir_repetidos then
    update ruleta.participantes p set ya_gano = true where p.id = v_part.id;
  end if;

  -- 8. re-bloqueo automático
  if v_sorteo.auto_bloquear_tras_giro then
    update ruleta.sorteos s set giro_habilitado = false where s.id = v_sorteo.id;
  end if;

  -- 9. el próximo premio, ya con este giro contado (la pantalla lo anuncia sin otro viaje)
  select * into v_prox from ruleta.premio_actual(p_sorteo_id);

  return query select v_part.id, v_part.nombre::text,
                      v_premio.id, v_premio.descripcion::text, v_premio.valor::numeric, v_premio.icono::text,
                      v_unidad.unidad_indice, v_premio.cantidad, (v_premio.cantidad - v_unidad.unidad_indice),
                      v_prox.descripcion::text, v_prox.icono::text;
end;
$fn$;
revoke all on function ruleta.girar_premio_actual(uuid) from public;
-- No exige cuenta (como girar_numero): la barrera es el interruptor giro_habilitado.
grant execute on function ruleta.girar_premio_actual(uuid) to anon, authenticated;
comment on function ruleta.girar_premio_actual(uuid) is
  'Ronda 5: el motor. Premio de la cabeza de la cola → participante al azar de SU categoría (activo, no de prueba, sin premio ya salvo permitir_repetidos). Devuelve también el próximo premio.';

-- ---------------------------------------------------------------------
-- girar_remoto (RE-12): MISMA firma de uso y MISMO contrato (reclama la petición del admin y gira en un solo
-- viaje; 0 filas si no hay petición). Solo cambia a quién llama. El tipo de retorno pasa a ser el del motor nuevo,
-- así que se recrea con drop + create; en modo respaldo se adapta lo que devuelve rifa_respaldo.
-- ---------------------------------------------------------------------
drop function if exists ruleta.girar_remoto(uuid);
create function ruleta.girar_remoto(p_sorteo_id uuid)
returns table (participante_id uuid, nombre text, premio_id uuid, premio_descripcion text,
               premio_valor numeric, premio_icono text, premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, proximo_descripcion text, proximo_icono text)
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
    return query select r.participante_id, r.nombre, r.premio_id, r.premio_descripcion, r.premio_valor, r.icono,
                        r.premio_cantidad_indice, r.premio_cantidad, r.restantes, null::text, null::text
                   from ruleta.rifa_respaldo(p_sorteo_id, v_resp) r;
  else
    return query select * from ruleta.girar_premio_actual(p_sorteo_id);
  end if;
end;
$fn$;
revoke all on function ruleta.girar_remoto(uuid) from public;
grant execute on function ruleta.girar_remoto(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Deprecaciones (nada se borra, todo sigue funcionando). RE-03, E16.
-- ---------------------------------------------------------------------
comment on function ruleta.girar_numero(uuid) is
  'DEPRECATED (ronda 5): usar ruleta.girar_premio_actual(p_sorteo_id). Sigue viva para poder revertir el frontend.';
comment on function ruleta.numeros_en_juego(uuid) is
  'DEPRECATED (ronda 5): el pozo lo da estado_publico().elegibles (nombres del premio actual). Sigue viva.';
comment on function ruleta.renumerar_sorteo(uuid, integer) is
  'DEPRECATED (ronda 5): los números ya no se usan en la interfaz. Sigue viva.';
comment on function ruleta.mover_numeros(uuid, integer[], uuid) is
  'DEPRECATED (ronda 5): mover gente de categoría se hace por selección (UPDATE participantes.categoria_id). Sigue viva.';
comment on function ruleta.asignar_numero(uuid, integer) is
  'DEPRECATED (ronda 5): los números ya no se usan en la interfaz. Sigue viva.';

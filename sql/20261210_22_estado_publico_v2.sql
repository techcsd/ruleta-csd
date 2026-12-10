-- =====================================================================
-- Ruleta CSD - ronda 5, fase 3: estado_publico v2 (RE-09, RE-16).
--
-- ⚠ CAMBIA A PROPÓSITO LO QUE VE `anon`. La v1 (ronda 4) prometía «no devuelve nombres de quien sigue en juego».
-- Esa promesa se rompe en la mitad: a partir de aquí SÍ devuelve los NOMBRES de los elegibles del premio que se
-- sortea ahora, porque es lo que la tira pinta. Lo que sigue sin salir NUNCA:
--   · categoria_id ni categoria_nombre (ni del premio, ni del participante, ni en ganadores);
--   · nota, ya_gano, activo, es_prueba, numero;
--   · la lista completa de participantes: solo los elegibles del premio actual (o todos los presentes en respaldo);
--   · los contadores públicos (se quitaron a propósito) → `conteos` y `numeros` desaparecen del payload.
-- No se repone el select de anon sobre ruleta.participantes: los nombres salen por esta RPC, filtrados, o no salen.
--
-- Misma firma. Aditiva y repetible. Requiere 12, 16, 17, 20.
-- =====================================================================

create or replace function ruleta.estado_publico(p_sorteo_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_s        ruleta.sorteos%rowtype;
  v_unidad   record;
  v_premio   jsonb := null;
  v_eleg     jsonb := '[]'::jsonb;
  v_ganad    jsonb;
  v_respaldo jsonb := null;
begin
  if p_sorteo_id is null then
    select * into v_s from ruleta.sorteos s where s.estado = 'activo' limit 1;
  else
    -- igual que las demás funciones públicas: un sorteo que no está activo solo lo ve un admin
    select * into v_s from ruleta.sorteos s where s.id = p_sorteo_id and (s.estado = 'activo' or ruleta.es_admin());
  end if;
  if not found then
    return jsonb_build_object('sorteo', null);
  end if;

  if v_s.respaldo_premio_id is not null then
    -- modo respaldo: manda premio_respaldo; elegibles = todos los presentes (el mismo pozo que rifa_respaldo)
    select coalesce(jsonb_agg(jsonb_build_object('participante_id', x.id, 'nombre', x.nombre) order by random()), '[]'::jsonb)
      into v_eleg
      from (select p.id, p.nombre
              from ruleta.numeros_respaldo(v_s.id) n
              join ruleta.participantes p on p.id = n.participante_id) x;
    select jsonb_build_object(
             'premio_id', pr.id,
             'descripcion', pr.descripcion,
             'valor', pr.valor,
             'cantidad', pr.cantidad,
             'entregados', e.n,
             'restantes', greatest(pr.cantidad - e.n, 0),
             'icono', pr.icono)
      into v_respaldo
      from ruleta.premios pr
      left join lateral (
        select count(*)::integer as n from ruleta.resultados r where r.premio_id = pr.id and not r.anulado
      ) e on true
     where pr.id = v_s.respaldo_premio_id;
  else
    select * into v_unidad from ruleta.premio_actual(v_s.id);
    if v_unidad.premio_id is not null then
      -- SIN categoria_id: la categoría solo se usa aquí dentro para elegir a los elegibles
      v_premio := jsonb_build_object(
        'premio_id', v_unidad.premio_id,
        'descripcion', v_unidad.descripcion,
        'valor', v_unidad.valor,
        'icono', v_unidad.icono,
        'unidad_indice', v_unidad.unidad_indice,
        'cantidad', v_unidad.cantidad);
      -- barajados: el orden de la tira no debe insinuar nada (ni alfabético ni de alta)
      select coalesce(jsonb_agg(jsonb_build_object('participante_id', p.id, 'nombre', p.nombre) order by random()), '[]'::jsonb)
        into v_eleg
        from ruleta.participantes p
       where p.categoria_id = v_unidad.categoria_id
         and p.activo
         and not p.es_prueba
         and (v_s.permitir_repetidos or not p.ya_gano);
    end if;
  end if;

  -- ganadores con el retraso de 8 s de resultados_publicos, SIN el número (RE-01)
  select coalesce(jsonb_agg(to_jsonb(g) - 'numero_participante'), '[]'::jsonb)
    into v_ganad from ruleta.resultados_publicos(v_s.id, 100) g;

  return jsonb_build_object(
    'sorteo', to_jsonb(v_s),
    'premio_actual', v_premio,
    'elegibles', v_eleg,
    'ganadores', v_ganad,
    'premio_respaldo', v_respaldo,
    'servidor_en', now()
  );
end;
$fn$;
revoke all on function ruleta.estado_publico(uuid) from public;
grant execute on function ruleta.estado_publico(uuid) to anon, authenticated;
comment on function ruleta.estado_publico(uuid) is
  'Ronda 5 (v2): sorteo activo + premio_actual (sin categoría) + NOMBRES de los elegibles de ese premio, barajados (o todos los presentes en modo respaldo) + ganadores (retraso de 8 s, sin número) + premio de respaldo. Es lo ÚNICO que ve anon de los participantes. Nunca devuelve categorías, números, notas ni flags, ni la lista completa. Ya no devuelve conteos.';

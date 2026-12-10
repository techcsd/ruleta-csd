-- =====================================================================
-- Ruleta CSD - ronda 4, fase 4: estado público en UN solo viaje (RD-04).
-- Hoy la pantalla pública pide el sorteo y, hasta conocer su id, no puede pedir el pozo, los conteos ni los
-- ganadores. Esta función los junta: sorteo + números + conteos + ganadores + premio de respaldo.
-- REUTILIZA numeros_en_juego / numeros_respaldo / conteos_publicos / resultados_publicos (no copia su SQL, así que
-- hereda el filtro es_prueba y el retraso de 8 s). La llama anon: NO devuelve nombres ni categorías de quien sigue en juego.
-- Aditiva y repetible. Requiere 10, 12, 16, 17.
-- =====================================================================

create or replace function ruleta.estado_publico(p_sorteo_id uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_s        ruleta.sorteos%rowtype;
  v_numeros  jsonb;
  v_conteos  jsonb;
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
    select coalesce(jsonb_agg(jsonb_build_object('participante_id', n.participante_id, 'numero', n.numero) order by n.numero), '[]'::jsonb)
      into v_numeros from ruleta.numeros_respaldo(v_s.id) n;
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
    select coalesce(jsonb_agg(jsonb_build_object('participante_id', n.participante_id, 'numero', n.numero) order by n.numero), '[]'::jsonb)
      into v_numeros from ruleta.numeros_en_juego(v_s.id) n;
  end if;

  select coalesce((select jsonb_build_object('numeros', c.numeros, 'unidades', c.unidades)
                     from ruleta.conteos_publicos(v_s.id) c limit 1),
                  jsonb_build_object('numeros', 0, 'unidades', 0))
    into v_conteos;

  -- el orden lo da resultados_publicos (más reciente primero); el agregado lo conserva
  select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb)
    into v_ganad from ruleta.resultados_publicos(v_s.id, 100) g;

  return jsonb_build_object(
    'sorteo', to_jsonb(v_s),
    'numeros', v_numeros,
    'conteos', v_conteos,
    'ganadores', v_ganad,
    'premio_respaldo', v_respaldo,
    'servidor_en', now()
  );
end;
$fn$;
revoke all on function ruleta.estado_publico(uuid) from public;
grant execute on function ruleta.estado_publico(uuid) to anon, authenticated;
comment on function ruleta.estado_publico(uuid) is
  'Ronda 4: sorteo activo + pozo (normal o de respaldo) + conteos + ganadores (retraso de 8 s) + premio de respaldo, en un solo viaje. Reutiliza las funciones públicas existentes; no devuelve nombres ni categorías de quien sigue en juego.';

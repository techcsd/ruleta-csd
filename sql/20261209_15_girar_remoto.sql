-- =====================================================================
-- Ruleta CSD - ronda 3: giro remoto de UN solo viaje. La presentación llama girar_remoto() en cuanto le llega la orden del móvil
-- (Broadcast, ~50 ms): la función espera unos milisegundos a que la petición autenticada del admin (solicitar_giro, que viaja
-- en paralelo) quede confirmada, la RECLAMA de forma atómica y gira en la MISMA transacción. Sin petición válida de un admin
-- no gira nada (devuelve 0 filas): un Broadcast falso no puede provocar un giro.
-- Aditiva y repetible. Requiere 10 (girar_numero), 12 (rifa_respaldo) y 14 (solicitar_giro).
-- =====================================================================

create or replace function ruleta.girar_remoto(p_sorteo_id uuid)
returns table (participante_id uuid, numero integer, nombre text,
               premio_id uuid, premio_descripcion text, premio_valor numeric,
               premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, numeros_restantes integer)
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

comment on function ruleta.reclamar_giro(uuid) is 'DEPRECATED: girar_remoto() reclama y gira en un solo viaje.';

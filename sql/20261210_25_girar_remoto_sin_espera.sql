-- =====================================================================
-- Ruleta CSD - ronda 5c: girar_remoto sin esperas bloqueantes.
-- Con varias presentaciones abiertas (o una pestaña olvidada), cada orden de giro la intentan reclamar TODAS a la vez. Antes
-- las que perdían la carrera se quedaban esperando el bloqueo de la fila del sorteo (mientras la ganadora giraba) y el servidor
-- las cortaba con un 500 (statement timeout del rol anon): la pantalla mostraba «No se pudo girar la ruleta».
-- Ahora la reclamación usa `for update skip locked`: si otra presentación ya está atendiendo la orden, esta sale AL INSTANTE
-- con 0 filas (igual que cuando nadie la pidió). El contrato no cambia: misma firma, misma forma de retorno.
-- Aditiva y repetible. Requiere 24 (girar_premio_actual) y 21 (forma de retorno de girar_remoto).
-- =====================================================================

create or replace function ruleta.girar_remoto(p_sorteo_id uuid)
returns table (participante_id uuid, nombre text, premio_id uuid, premio_descripcion text,
               premio_valor numeric, premio_icono text, premio_cantidad_indice integer, premio_cantidad integer,
               restantes integer, proximo_descripcion text, proximo_icono text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_id   uuid;
  v_i    integer := 0;
  v_resp uuid;
begin
  -- Espera hasta ~1,5 s a que la petición del admin esté confirmada y la reclama. Sin bloquear: el bloqueo solo se toma
  -- cuando hay una petición vigente, y si otra presentación lo tiene ya (la está atendiendo) se sale sin hacer nada.
  loop
    select s.id into v_id
      from ruleta.sorteos s
     where s.id = p_sorteo_id
       and s.estado = 'activo'
       and s.giro_solicitud > s.giro_atendido
       and s.giro_solicitado_en > now() - interval '20 seconds'
       for update skip locked;
    if v_id is not null then
      update ruleta.sorteos s set giro_atendido = s.giro_solicitud where s.id = v_id;
      exit;
    end if;

    -- ¿hay una petición vigente que no pudimos bloquear? Otra presentación la está atendiendo: no se espera.
    if exists (select 1 from ruleta.sorteos s
                where s.id = p_sorteo_id and s.estado = 'activo'
                  and s.giro_solicitud > s.giro_atendido
                  and s.giro_solicitado_en > now() - interval '20 seconds') then
      return;
    end if;

    exit when v_i >= 30;
    v_i := v_i + 1;
    perform pg_sleep(0.05);
  end loop;
  if v_id is null then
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

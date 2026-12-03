-- =====================================================================
-- Ruleta CSD - activación atómica de un sorteo
-- Activar uno finaliza cualquier otro activo en la misma transacción
-- (el índice único ux_sorteos_un_activo exige un solo activo a la vez).
-- Aditiva: solo crea funciones nuevas.
-- =====================================================================

create or replace function ruleta.activar_sorteo(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_estado text;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  select s.estado into v_estado from ruleta.sorteos s where s.id = p_id for update;
  if not found then
    raise exception 'SORTEO_NO_ENCONTRADO';
  end if;

  update ruleta.sorteos s set estado = 'finalizado' where s.estado = 'activo' and s.id <> p_id;
  update ruleta.sorteos s set estado = 'activo' where s.id = p_id;
end;
$fn$;
revoke all on function ruleta.activar_sorteo(uuid) from public, anon;
grant execute on function ruleta.activar_sorteo(uuid) to authenticated;

create or replace function ruleta.finalizar_sorteo(p_id uuid) returns void
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  update ruleta.sorteos s set estado = 'finalizado' where s.id = p_id and s.estado = 'activo';
end;
$fn$;
revoke all on function ruleta.finalizar_sorteo(uuid) from public, anon;
grant execute on function ruleta.finalizar_sorteo(uuid) to authenticated;

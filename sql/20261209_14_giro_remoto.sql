-- =====================================================================
-- Ruleta CSD - ronda 3: giro remoto. Un admin (p. ej. desde el móvil) pide un giro y la pantalla de presentación lo ejecuta
-- (con su animación, sonido y revelación). Aditiva y repetible. Requiere 05 (habilitador).
--
-- Seguridad: la petición es una escritura sobre `sorteos` que SOLO puede hacer un admin (RPC admin). La presentación la
-- recibe por Realtime y la RECLAMA de forma atómica: aunque haya dos presentaciones abiertas, solo una gira.
-- El ganador sigue decidiéndose en PostgreSQL (girar_numero / rifa_respaldo), nunca en el navegador.
-- =====================================================================

alter table ruleta.sorteos
  add column if not exists giro_solicitud    integer not null default 0,
  add column if not exists giro_atendido     integer not null default 0,
  add column if not exists giro_solicitado_en timestamptz;

comment on column ruleta.sorteos.giro_solicitud is 'Contador de giros pedidos desde un panel de admin (solicitar_giro). La presentación gira cuando sube.';
comment on column ruleta.sorteos.giro_atendido  is 'Último giro_solicitud ya reclamado por una presentación (reclamar_giro).';

-- El admin pide un giro. También habilita la ruleta (es una orden explícita de un admin: un solo toque en el móvil).
-- Idempotente 4 s: un doble toque no pide dos giros.
create or replace function ruleta.solicitar_giro(p_sorteo_id uuid)
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_s ruleta.sorteos%rowtype;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  select * into v_s from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found or v_s.estado <> 'activo' then
    raise exception 'SORTEO_NO_ACTIVO';
  end if;
  if v_s.giro_solicitado_en is not null and v_s.giro_solicitado_en > now() - interval '4 seconds' then
    return v_s.giro_solicitud; -- ya hay una petición reciente
  end if;
  update ruleta.sorteos s
     set giro_solicitud = s.giro_solicitud + 1,
         giro_solicitado_en = now(),
         giro_habilitado = true
   where s.id = p_sorteo_id
  returning s.giro_solicitud into v_s.giro_solicitud;
  return v_s.giro_solicitud;
end;
$fn$;
revoke all on function ruleta.solicitar_giro(uuid) from public, anon;
grant execute on function ruleta.solicitar_giro(uuid) to authenticated;

-- La presentación reclama la petición pendiente: devuelve true a UNA sola. Caduca a los 20 s (una petición vieja no debe
-- disparar un giro cuando alguien abre la presentación más tarde).
create or replace function ruleta.reclamar_giro(p_sorteo_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_n integer;
begin
  update ruleta.sorteos s
     set giro_atendido = s.giro_solicitud
   where s.id = p_sorteo_id
     and s.estado = 'activo'
     and s.giro_solicitud > s.giro_atendido
     and s.giro_solicitado_en > now() - interval '20 seconds';
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$fn$;
revoke all on function ruleta.reclamar_giro(uuid) from public;
grant execute on function ruleta.reclamar_giro(uuid) to anon, authenticated;

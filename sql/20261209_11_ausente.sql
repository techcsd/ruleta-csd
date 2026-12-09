-- =====================================================================
-- Ruleta CSD - ronda 3, fase 4: "No estaba presente".
-- Deshace un giro cuyo ganador no está en la sala y devuelve su premio al bote.
-- Aditiva y repetible. Requiere 04, 05, 07, 08, 10.
-- =====================================================================

alter table ruleta.resultados
  add column if not exists anulado_motivo text
    check (anulado_motivo is null or anulado_motivo in ('reinicio','ausente'));

-- Los resultados anulados hasta hoy solo pudieron anularse con un reinicio (ronda 2).
update ruleta.resultados set anulado_motivo = 'reinicio' where anulado and anulado_motivo is null;

-- ---------------------------------------------------------------------
-- marcar_ausente: una sola transacción.
--  · el resultado queda anulado (motivo 'ausente');
--  · el participante pasa a activo = false (fuera del bote el resto de la noche);
--  · ya_gano vuelve a false (salvo que conserve otro premio vigente del sorteo principal);
--  · el premio no necesita nada: todo conteo filtra `not anulado`, así que la unidad vuelve sola.
-- ---------------------------------------------------------------------
create or replace function ruleta.marcar_ausente(p_resultado_id uuid)
returns table (premio_descripcion text, numero integer, nombre text)
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
#variable_conflict use_column
declare
  v_sorteo uuid;
  v_res    ruleta.resultados%rowtype;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  select r.sorteo_id into v_sorteo from ruleta.resultados r where r.id = p_resultado_id;
  if not found then
    raise exception 'RESULTADO_NO_ENCONTRADO';
  end if;

  -- mismo orden de bloqueo que girar_numero (sorteo primero): ningún giro concurrente
  perform 1 from ruleta.sorteos s where s.id = v_sorteo for update;
  select * into v_res from ruleta.resultados r where r.id = p_resultado_id for update;
  if v_res.anulado then
    raise exception 'RESULTADO_YA_ANULADO';
  end if;

  update ruleta.resultados r
     set anulado = true, anulado_motivo = 'ausente', anulado_en = now(), anulado_por = (select auth.uid())
   where r.id = v_res.id;

  if v_res.participante_id is not null then
    update ruleta.participantes p
       set activo = false,
           ya_gano = exists (
             select 1 from ruleta.resultados r
             where r.participante_id = p.id and not r.anulado and not r.es_respaldo
           )
     where p.id = v_res.participante_id;
  end if;

  return query select v_res.premio_descripcion::text, v_res.numero_participante, v_res.nombre_participante::text;
end;
$fn$;
revoke all on function ruleta.marcar_ausente(uuid) from public, anon;
grant execute on function ruleta.marcar_ausente(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- reiniciar_sorteo (de la 07): ahora sella el motivo 'reinicio' y desarma el modo respaldo
-- (si no, girar_numero se negaría con MODO_RESPALDO_ACTIVO tras un reinicio). Todo lo demás igual.
-- ---------------------------------------------------------------------
create or replace function ruleta.reiniciar_sorteo(p_sorteo_id uuid)
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_anulados integer;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  perform 1 from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found then
    raise exception 'SORTEO_NO_ENCONTRADO';
  end if;

  update ruleta.resultados r
     set anulado = true, anulado_motivo = 'reinicio', anulado_en = now(), anulado_por = (select auth.uid())
   where r.sorteo_id = p_sorteo_id and not r.anulado;
  get diagnostics v_anulados = row_count;

  update ruleta.participantes p
     set ya_gano = false
   where p.ya_gano
     and p.categoria_id in (select c.id from ruleta.categorias c where c.sorteo_id = p_sorteo_id);

  update ruleta.preseleccion ps
     set consumido = false
   where ps.id in (
     select distinct on (x.premio_id) x.id
     from ruleta.preseleccion x
     join ruleta.premios pr on pr.id = x.premio_id
     join ruleta.categorias c on c.id = pr.categoria_id
     where c.sorteo_id = p_sorteo_id
       and x.consumido
       and not exists (
         select 1 from ruleta.preseleccion y where y.premio_id = x.premio_id and not y.consumido
       )
     order by x.premio_id, x.creado_en asc
   );

  update ruleta.sorteos s set giro_habilitado = false, respaldo_premio_id = null where s.id = p_sorteo_id;

  return v_anulados;
end;
$fn$;
revoke all on function ruleta.reiniciar_sorteo(uuid) from public, anon;
grant execute on function ruleta.reiniciar_sorteo(uuid) to authenticated;

-- RC25: los sorteos NUEVOS giran libremente mientras la ruleta esté habilitada. Solo cambia el default de la
-- columna: los sorteos existentes NO se modifican.
alter table ruleta.sorteos alter column auto_bloquear_tras_giro set default false;

comment on table ruleta.preseleccion is 'DEPRECATED (ronda 3): el amaño ahora es la asignación de números a categorías. girar_numero() no la consulta.';
comment on function ruleta.fijar_preseleccion(uuid, uuid) is 'DEPRECATED (ronda 3): el amaño ahora es la asignación de números a categorías.';

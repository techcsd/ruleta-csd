-- =====================================================================
-- Ruleta CSD - ronda 2, fase 1c: reiniciar los resultados de un sorteo.
-- ANULA (no borra) los resultados: un reinicio accidental es recuperable.
-- Requiere la migración 04 (columnas anulado*) y 05 (giro_habilitado).
-- =====================================================================

create or replace function ruleta.reiniciar_sorteo(p_sorteo_id uuid)
returns integer
language plpgsql volatile security definer set search_path = ruleta, public, pg_temp as $fn$
declare
  v_anulados integer;
begin
  if not ruleta.es_admin() then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;

  -- bloquea el sorteo: ningún giro concurrente mientras se reinicia
  perform 1 from ruleta.sorteos s where s.id = p_sorteo_id for update;
  if not found then
    raise exception 'SORTEO_NO_ENCONTRADO';
  end if;

  -- 1. anular resultados vigentes
  update ruleta.resultados r
     set anulado = true, anulado_en = now(), anulado_por = (select auth.uid())
   where r.sorteo_id = p_sorteo_id and not r.anulado;
  get diagnostics v_anulados = row_count;

  -- 2. los participantes vuelven a poder ganar (NO se toca `activo`)
  update ruleta.participantes p
     set ya_gano = false
   where p.ya_gano
     and p.categoria_id in (select c.id from ruleta.categorias c where c.sorteo_id = p_sorteo_id);

  -- 3. preselecciones: vuelven a quedar pendientes. El índice único parcial admite una sola
  --    pendiente por premio, así que por premio se restaura la consumida MÁS ANTIGUA (la del
  --    montaje original) y solo si no hay ya otra pendiente.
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

  -- 4. la ruleta nunca queda armada justo después de un reinicio
  update ruleta.sorteos s set giro_habilitado = false where s.id = p_sorteo_id;

  return v_anulados;
end;
$fn$;
revoke all on function ruleta.reiniciar_sorteo(uuid) from public, anon;
grant execute on function ruleta.reiniciar_sorteo(uuid) to authenticated;

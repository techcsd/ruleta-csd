-- =====================================================================
-- Ruleta CSD - ronda 2, fase 3: Realtime (postgres_changes) para la vista pública.
-- Añade sorteos, categorias y premios a la publicación supabase_realtime.
-- Idempotente: si la tabla ya está publicada no hace nada.
-- Realtime aplica RLS: un sorteo en borrador se hace visible justo cuando pasa a 'activo'.
-- =====================================================================

do $rt$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'La publicación supabase_realtime no existe: activa Realtime en el proyecto y repite.';
    return;
  end if;
  foreach t in array array['sorteos', 'categorias', 'premios'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'ruleta' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table ruleta.%I', t);
    end if;
  end loop;
end;
$rt$;

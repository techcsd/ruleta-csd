-- =====================================================================
-- Ruleta CSD - alta del único administrador
--
-- * Se ejecuta UNA sola vez, a mano, en el SQL editor de Supabase (proyecto csd-core).
-- * Si el correo no existe todavía en csd-core -> Authentication -> Users, créalo allí
--   primero (Add user, con contraseña) y luego corre este script.
-- * Pertenecer a ruleta.admins es lo ÚNICO que da acceso de administrador en esta app.
--   Ser usuario del SGC no da nada aquí, y ser admin de la Ruleta no da nada en el SGC.
-- * Idempotente (on conflict do nothing) y falla en voz alta si el correo no existe.
-- =====================================================================

do $seed$
declare
  v_email constant text := 'tecnologia@constructorasd.com';
  v_uid   uuid;
begin
  select u.id into v_uid from auth.users u where lower(u.email) = lower(v_email) limit 1;

  if v_uid is null then
    raise exception
      'No existe el usuario % en auth.users. Créalo en Authentication -> Users y vuelve a ejecutar este script.',
      v_email;
  end if;

  insert into ruleta.admins (user_id, nombre)
  values (v_uid, 'Tecnología CSD')
  on conflict (user_id) do nothing;

  raise notice 'Admin de la Ruleta listo: % (%)', v_email, v_uid;
end;
$seed$;

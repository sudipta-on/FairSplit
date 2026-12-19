-- Accounts that sign in with an MPIN have no other way in than their username: keep it required.
create or replace function public.update_my_username(new_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean text := nullif(lower(btrim(coalesce(new_username, ''))), '');
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if clean is not null and clean !~ '^[a-z][a-z0-9_.]{2,23}$' then
    raise exception 'Usernames are 3 to 24 characters: letters, numbers, "_" or ".", starting with a letter.'
      using errcode = '22023';
  end if;
  -- MPIN accounts sign in only with their username, so removing it would lock them out.
  if clean is null and exists (select 1 from private.pins p where p.user_id = uid) then
    raise exception 'You sign in with your username and MPIN, so the username can be changed but not removed.'
      using errcode = '22023';
  end if;
  if clean is not null and exists (
      select 1 from auth.users u
       where lower(u.email) = clean || '@staff.fairsplit.internal' and u.id <> uid) then
    raise exception 'That username is taken.' using errcode = '23505';
  end if;
  if clean is not null and exists (
      select 1 from public.profiles p where p.username = clean and p.user_id <> uid) then
    raise exception 'That username is taken.' using errcode = '23505';
  end if;

  insert into public.profiles (user_id, username, updated_at)
  values (uid, clean, now())
  on conflict (user_id) do update set username = excluded.username, updated_at = now();

  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id, after)
  values (uid, 'user', 'username_updated', 'user', uid, jsonb_build_object('username', clean));
  return clean;
exception
  when unique_violation then
    raise exception 'That username is taken.' using errcode = '23505';
end;
$$;

-- FairSplit: usernames, so people can sign in with a username or their email.
--
--   profiles.username         unique (stored lowercase), 3 to 24 characters: a-z, 0-9, "_" and "."
--   update_my_username()      sets or clears the caller's username
--   my_account()              now also returns the username
--   service_email_for_login() service role only: the sign-in Edge Function turns a username into the
--                             account's email on the server, so no email address is ever revealed
--   service_login_*()         service role only: throttles repeated wrong passwords per username
--
-- A username can't be the same as a staff ID (the local part of an address on the reserved staff
-- domain), so a staff ID always means the same account.

alter table public.profiles add column username text
  check (username is null or username ~ '^[a-z][a-z0-9_.]{2,23}$');
create unique index profiles_username_key on public.profiles (username) where username is not null;

create table private.login_failures (
  identifier text not null,
  failed_at timestamptz not null default now()
);
create index login_failures_identifier_idx on private.login_failures (identifier, failed_at desc);

/** Sets (or, with null or '', clears) the caller's username. */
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
revoke all on function public.update_my_username(text) from public, anon;
grant execute on function public.update_my_username(text) to authenticated;

create or replace function public.my_account()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  p public.profiles;
  email text;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into p from public.profiles where user_id = uid;
  select u.email into email from auth.users u where u.id = uid;
  return jsonb_build_object(
    'email', email,
    'username', p.username,
    'display_name', coalesce(p.display_name,
      (select m.display_name from public.group_members m where m.user_id = uid order by m.created_at limit 1)),
    'avatar_id', p.avatar_id,
    'memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'group_id', g.id, 'group_name', g.name, 'role', m.role, 'member_id', m.id)
             order by m.created_at), '[]')
        from public.group_members m join public.groups g on g.id = m.group_id
       where m.user_id = uid and m.status <> 'inactive' and g.status <> 'archived'));
end;
$$;

/** Service role: the email behind a username, or null. Never exposed to browsers. */
create or replace function public.service_email_for_login(identifier text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email from public.profiles p join auth.users u on u.id = p.user_id
   where p.username = lower(btrim($1));
$$;

/** Service role: false once a username has 8 wrong passwords in 15 minutes. */
create or replace function public.service_login_allowed(identifier text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) < 8 from private.login_failures f
   where f.identifier = lower(btrim($1)) and f.failed_at > now() - interval '15 minutes';
$$;

create or replace function public.service_login_result(identifier text, succeeded boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if succeeded then
    delete from private.login_failures where login_failures.identifier = lower(btrim(service_login_result.identifier));
  else
    insert into private.login_failures (identifier) values (lower(btrim(service_login_result.identifier)));
  end if;
  delete from private.login_failures where failed_at < now() - interval '1 day';
end;
$$;

revoke all on function public.service_email_for_login(text) from public, anon, authenticated;
revoke all on function public.service_login_allowed(text) from public, anon, authenticated;
revoke all on function public.service_login_result(text, boolean) from public, anon, authenticated;
grant execute on function public.service_email_for_login(text) to service_role;
grant execute on function public.service_login_allowed(text) to service_role;
grant execute on function public.service_login_result(text, boolean) to service_role;

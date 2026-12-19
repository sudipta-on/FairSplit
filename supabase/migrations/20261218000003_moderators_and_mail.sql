-- FairSplit: moderator accounts, email notifications through the outbox, and the moderator
-- workspace's first read-only view.
--
-- Mail flow: database functions only *queue* rows in public.email_outbox. The admin-actions and
-- request-group Edge Functions (service role) claim queued rows, render them and post them to the
-- Apps Script relay. Nothing here sends mail directly, so a relay outage only delays delivery.

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------

create or replace function private.enqueue_email(
  recipient text,
  template_name text,
  payload jsonb,
  dedupe_key text,
  importance smallint default 3
)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.email_outbox (to_email, template, data, priority, idempotency_key)
  values (recipient, template_name, payload, importance, dedupe_key)
  on conflict (idempotency_key) do nothing;
$$;
revoke all on function private.enqueue_email(text, text, jsonb, text, smallint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Who is signed in: superadmin, moderator of how many groups, and the temporary-password gate
-- ---------------------------------------------------------------------------------------------

drop function if exists public.my_staff_status();
create function public.my_staff_status()
returns table (is_superadmin boolean, must_change_password boolean, moderator_groups integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (select 1 from public.platform_roles r where r.user_id = (select auth.uid())),
    coalesce((select s.must_change from private.staff_password_state s
              where s.user_id = (select auth.uid())), false),
    (select count(*)::integer from public.group_members m
       join public.groups g on g.id = m.group_id
      where m.user_id = (select auth.uid()) and m.role = 'moderator'
        and m.status <> 'inactive' and g.status <> 'archived');
$$;
revoke all on function public.my_staff_status() from public, anon;
grant execute on function public.my_staff_status() to authenticated;

/** Same as before, and an invited moderator becomes active once they set their own password. */
create or replace function public.complete_password_change()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  current_hash text;
  state private.staff_password_state;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into state from private.staff_password_state where user_id = uid for update;
  if not found then
    return true;
  end if;
  select encrypted_password into current_hash from auth.users where id = uid;
  if current_hash is null or current_hash = state.initial_password_hash then
    return false;
  end if;
  update private.staff_password_state
     set must_change = false, changed_at = now()
   where user_id = uid;
  update public.group_members
     set status = 'active', updated_at = now()
   where user_id = uid and role = 'moderator' and status = 'invited';
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id)
  values (uid, 'staff', 'password_changed', 'user', uid);
  return true;
end;
$$;
revoke all on function public.complete_password_change() from public, anon;
grant execute on function public.complete_password_change() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Requester notifications: queued whenever a request changes state
-- ---------------------------------------------------------------------------------------------

create or replace function private.notify_request_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  created public.groups;
  moderator public.group_members;
  reference text := upper(left(new.id::text, 8));
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status in ('needs_info', 'rejected') then
    perform private.enqueue_email(
      new.email, 'request_update',
      jsonb_build_object('fullName', new.full_name, 'groupName', new.group_name, 'status', new.status,
                         'note', new.admin_note, 'reference', reference),
      'request_update:' || new.id || ':' || new.status || ':' || extract(epoch from now())::bigint);
  elsif new.status = 'fulfilled' then
    select * into created from public.groups where request_id = new.id order by created_at desc limit 1;
    select * into moderator from public.group_members
     where group_id = created.id and role = 'moderator' order by created_at limit 1;
    -- If the requester is also the moderator, their invite email says everything.
    if created.id is not null and lower(coalesce(moderator.contact_email, '')) <> lower(new.email) then
      perform private.enqueue_email(
        new.email, 'request_approved',
        jsonb_build_object('fullName', new.full_name, 'groupName', created.name, 'groupCode', created.code,
                           'moderatorName', moderator.display_name, 'reference', reference),
        'request_approved:' || new.id);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_request_change() from public, anon, authenticated;

create trigger group_request_notify
  after update of status on public.group_creation_requests
  for each row execute function private.notify_request_change();

-- ---------------------------------------------------------------------------------------------
-- Service-role-only functions used by the Edge Functions
-- ---------------------------------------------------------------------------------------------

/** Looks up an auth account by email (auth.users is not exposed over the API). */
create or replace function public.service_user_id_by_email(address text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from auth.users where lower(email) = lower(btrim(address)) limit 1;
$$;

/**
 * Links a group's moderator row to an auth account and queues the invite email.
 * new_account: the Edge Function has just created the account, so it starts with a temporary
 * password that must be changed. Superadmin accounts never receive a temporary password.
 */
create or replace function public.service_link_moderator(target_group uuid, moderator_user uuid, new_account boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  g public.groups;
  m public.group_members;
  wants_password boolean;
begin
  select * into g from public.groups where id = target_group;
  if not found then
    raise exception 'group not found' using errcode = 'P0002';
  end if;
  select * into m from public.group_members
   where group_id = target_group and role = 'moderator' order by created_at limit 1 for update;
  if not found then
    raise exception 'group has no moderator' using errcode = 'P0002';
  end if;

  if new_account then
    insert into private.staff_password_state (user_id, initial_password_hash, must_change)
    select id, coalesce(encrypted_password, ''), true from auth.users where id = moderator_user
    on conflict (user_id) do nothing;
  end if;

  wants_password := not exists (select 1 from public.platform_roles where user_id = moderator_user)
    and exists (select 1 from private.staff_password_state where user_id = moderator_user and must_change);

  update public.group_members
     set user_id = moderator_user,
         status = case when wants_password then 'invited'::public.member_status else 'active'::public.member_status end,
         updated_at = now()
   where id = m.id;

  perform private.enqueue_email(
    m.contact_email, 'moderator_invite',
    jsonb_build_object('groupId', g.id, 'groupName', g.name, 'groupCode', g.code,
                       'moderatorName', m.display_name, 'userId', moderator_user,
                       'includePassword', wants_password),
    'moderator_invite:' || g.id || ':' || extract(epoch from clock_timestamp())::bigint,
    1::smallint);

  insert into audit.logs (actor_role, group_id, action, entity_type, entity_id, after)
  values ('system', g.id, 'moderator_invited', 'group_member', m.id,
          jsonb_build_object('new_account', new_account));
end;
$$;

/**
 * Called by the mail worker right after it sets a fresh temporary password, so the
 * must-change check compares against the password in that email. Refuses superadmins and
 * accounts that already chose their own password.
 */
create or replace function public.service_mark_temporary_password(target_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update private.staff_password_state s
     set initial_password_hash = u.encrypted_password
    from auth.users u
   where s.user_id = target_user and u.id = target_user and s.must_change
     and not exists (select 1 from public.platform_roles r where r.user_id = target_user);
end;
$$;

/** True if this account may be sent a new temporary password. */
create or replace function public.service_may_reset_password(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.staff_password_state where user_id = target_user and must_change)
     and not exists (select 1 from public.platform_roles where user_id = target_user);
$$;

/** Claims a batch of mail to send. Rows stuck in 'sending' for 10 minutes are retried. */
create or replace function public.service_claim_emails(batch integer default 10)
returns setof public.email_outbox
language sql
volatile
security definer
set search_path = ''
as $$
  update public.email_outbox o
     set status = 'sending', attempts = o.attempts + 1, run_after = now() + interval '10 minutes'
   where o.id in (
     select id from public.email_outbox
      where (status in ('queued', 'failed', 'deferred') and attempts < 5 and run_after <= now())
         or (status = 'sending' and run_after <= now() and attempts < 5)
      order by priority, created_at
      limit greatest(1, least(batch, 25))
      for update skip locked)
  returning o.*;
$$;

create or replace function public.service_finish_email(email_id uuid, delivered boolean, failure text default null)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.email_outbox
     set status = case when delivered then 'sent' else 'failed' end,
         sent_at = case when delivered then now() else null end,
         last_error = case when delivered then null else left(failure, 300) end,
         -- Back off: 1, 4, 9, 16 minutes.
         run_after = case when delivered then run_after else now() + make_interval(mins => attempts * attempts) end
   where id = email_id;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.service_user_id_by_email(text)',
    'public.service_link_moderator(uuid, uuid, boolean)',
    'public.service_mark_temporary_password(uuid)',
    'public.service_may_reset_password(uuid)',
    'public.service_claim_emails(integer)',
    'public.service_finish_email(uuid, boolean, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Admin: email delivery status
-- ---------------------------------------------------------------------------------------------

create or replace function public.admin_email_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform private.assert_superadmin();
  select jsonb_build_object(
    'queued',  (select count(*) from public.email_outbox where status in ('queued', 'deferred', 'sending')),
    'failed',  (select count(*) from public.email_outbox where status = 'failed'),
    'sent_7d', (select count(*) from public.email_outbox where status = 'sent' and sent_at > now() - interval '7 days'),
    'last_sent_at', (select max(sent_at) from public.email_outbox),
    'recent', (
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'template', template,
               'to', case when to_email = 'owner' then 'You (admin inbox)' else to_email end,
               'status', status, 'attempts', attempts, 'last_error', last_error,
               'created_at', created_at, 'sent_at', sent_at) order by created_at desc), '[]')
      from (select * from public.email_outbox order by created_at desc limit 12) t
    )
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_email_status() from public, anon;
grant execute on function public.admin_email_status() to authenticated;

/** Group list now also says whether the moderator has signed in yet. */
drop function if exists public.admin_list_groups();
create function public.admin_list_groups()
returns table (
  id uuid, code text, name text, status public.group_status, settlement_mode public.settlement_mode,
  created_at timestamptz, member_count bigint, moderator_name text, moderator_email text,
  moderator_status public.member_status
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_superadmin();
  return query
    select g.id, g.code, g.name, g.status, g.settlement_mode, g.created_at,
           (select count(*) from public.group_members m where m.group_id = g.id and m.status <> 'inactive'),
           mod.display_name, mod.contact_email, mod.status
    from public.groups g
    left join lateral (
      select m.display_name, m.contact_email, m.status from public.group_members m
       where m.group_id = g.id and m.role = 'moderator' order by m.created_at limit 1
    ) mod on true
    order by g.created_at desc;
end;
$$;
revoke all on function public.admin_list_groups() from public, anon;
grant execute on function public.admin_list_groups() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Moderator workspace (read-only for now; expenses arrive with M3)
-- ---------------------------------------------------------------------------------------------

create or replace function public.moderator_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  result jsonb;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from private.staff_password_state where user_id = uid and must_change) then
    raise exception 'change your password first' using errcode = '42501';
  end if;
  -- Admin notes and the original request are deliberately left out: those are admin-only.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'code', g.code, 'name', g.name, 'status', g.status,
           'settlement_mode', g.settlement_mode, 'created_at', g.created_at,
           'members', (
             select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'display_name', x.display_name,
                      'member_code', x.member_code, 'role', x.role, 'status', x.status)
                    order by x.role, x.created_at), '[]')
             from public.group_members x where x.group_id = g.id and x.status <> 'inactive'))
         order by g.created_at desc), '[]')
    into result
    from public.groups g
    join public.group_members m on m.group_id = g.id
   where m.user_id = uid and m.role = 'moderator' and m.status <> 'inactive' and g.status <> 'archived';
  return result;
end;
$$;
revoke all on function public.moderator_overview() from public, anon;
grant execute on function public.moderator_overview() to authenticated;

-- Staff pages are not visits: the moderator workspace joins /admin.
create or replace function public.record_visit(visitor uuid, page text, referrer text, device text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  clean_path text := split_part(split_part(coalesce(page, ''), '?', 1), '#', 1);
  host text := lower(nullif(btrim(coalesce(referrer, '')), ''));
begin
  if visitor is null or clean_path !~ '^/[A-Za-z0-9/_-]{0,80}$' or device not in ('mobile', 'tablet', 'desktop') then
    return;
  end if;
  if clean_path like '/admin%' or clean_path like '/moderator%' then
    return;
  end if;
  if host is not null and host !~ '^[a-z0-9.-]{1,100}$' then
    host := null;
  end if;
  if (select count(*) from private.site_visits where day = today) >= 20000 then
    return;
  end if;
  insert into private.site_visits (day, visitor_id, path, referrer_host, device)
  values (today, visitor, clean_path, host, device)
  on conflict (day, visitor_id, path) do nothing;
end;
$$;

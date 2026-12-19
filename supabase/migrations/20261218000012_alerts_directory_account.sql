-- Alerts (notifications) and reimbursement requests, the member directory with opt-in contact
-- details, username availability, email changes with a code, setting an own MPIN, and 15-item
-- activity lists. Older alerts and activity are kept; screens show the latest 15.

-- ───────────────────────────── contact details (opt-in) ─────────────────────────────

alter table public.profiles
  add column phone text check (phone is null or phone ~ '^\+?[0-9][0-9 ]{6,15}$'),
  add column share_contact boolean not null default false;

/** Saves the caller's phone number and whether their group can see their contact details. */
create or replace function public.update_my_contact(new_phone text, share boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean text := nullif(btrim(coalesce(new_phone, '')), '');
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if clean is not null and clean !~ '^\+?[0-9][0-9 ]{6,15}$' then
    raise exception 'Enter a phone number like +91 98765 43210.' using errcode = '22023';
  end if;
  insert into public.profiles (user_id, phone, share_contact, updated_at)
  values (uid, clean, coalesce(share, false), now())
  on conflict (user_id) do update
    set phone = excluded.phone, share_contact = excluded.share_contact, updated_at = now();
end;
$$;
revoke all on function public.update_my_contact(text, boolean) from public, anon;
grant execute on function public.update_my_contact(text, boolean) to authenticated;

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
    -- Members added without an email get a private placeholder address; never show it.
    'email', case when email like '%@member.fairsplit.internal' then null else email end,
    'username', p.username,
    'has_pin', exists (select 1 from private.pins where user_id = uid),
    'is_staff_admin', exists (select 1 from public.platform_roles where user_id = uid),
    'phone', p.phone,
    'share_contact', coalesce(p.share_contact, false),
    'display_name', coalesce(p.display_name,
      (select m.display_name from public.group_members m where m.user_id = uid order by m.created_at limit 1)),
    'avatar_id', p.avatar_id,
    'memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'group_id', g.id, 'group_name', g.name, 'role', m.role, 'member_id', m.id)
             order by m.created_at), '[]')
        from public.group_members m join public.groups g on g.id = m.group_id
       where m.user_id = uid and m.status <> 'inactive' and g.status <> 'archived' and g.deleted_at is null));
end;
$$;
revoke all on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

/**
 * The group's people as any member sees them: name, avatar and role tag. Contact details appear
 * only for people who chose to share them.
 */
create or replace function public.group_directory(target_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, false, false);
  g public.groups;
begin
  select * into g from public.groups where id = target_group;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.id, 'name', m.display_name, 'avatar_id', p.avatar_id,
             'tag', case when m.role = 'moderator' then 'moderator'
                         when m.id = g.collector_member_id then 'collector' else 'member' end,
             'is_me', m.id = me.id,
             'phone', case when coalesce(p.share_contact, false) then p.phone end,
             'email', case when coalesce(p.share_contact, false) and u.email not like '%.fairsplit.internal'
                           then u.email end)
           order by (m.role = 'moderator') desc, m.display_name), '[]')
      from public.group_members m
      left join public.profiles p on p.user_id = m.user_id
      left join auth.users u on u.id = m.user_id
     where m.group_id = target_group and m.status <> 'inactive');
end;
$$;
revoke all on function public.group_directory(uuid) from public, anon;
grant execute on function public.group_directory(uuid) to authenticated;

-- ───────────────────────────── usernames ─────────────────────────────

/** Checks a username before saving: 'ok', 'yours', 'taken' or 'invalid'. Signed-in users only. */
create or replace function public.username_status(candidate text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean text := lower(btrim(coalesce(candidate, '')));
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if clean !~ '^[a-z][a-z0-9_.]{2,23}$' then
    return 'invalid';
  end if;
  if exists (select 1 from public.profiles where username = clean and user_id = uid) then
    return 'yours';
  end if;
  if exists (select 1 from public.profiles where username = clean)
     or exists (select 1 from auth.users where lower(email) = clean || '@staff.fairsplit.internal') then
    return 'taken';
  end if;
  return 'ok';
end;
$$;
revoke all on function public.username_status(text) from public, anon;
grant execute on function public.username_status(text) to authenticated;

-- ───────────────────────────── alerts ─────────────────────────────

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users on delete cascade,
  group_id   uuid references public.groups on delete cascade,
  kind       text not null check (kind in ('reimbursement_request', 'reimbursement_update', 'payment_recorded')),
  title      text not null check (char_length(title) <= 120),
  body       text check (char_length(body) <= 600),
  data       jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user_recent on public.notifications (user_id, created_at desc);
create index notifications_group on public.notifications (group_id);
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;

create or replace function private.notify(recipient uuid, target_group uuid, note_kind text, note_title text,
                                          note_body text, note_data jsonb)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.notifications (user_id, group_id, kind, title, body, data)
  select recipient, target_group, note_kind, left(note_title, 120), left(note_body, 600), coalesce(note_data, '{}')
   where recipient is not null;
$$;
revoke all on function private.notify(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;

-- ───────────────────────────── reimbursement requests ─────────────────────────────

create table public.reimbursement_requests (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups on delete cascade,
  member_id    uuid not null references public.group_members (id),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  spent_on     date not null,
  message      text check (char_length(message) <= 500),
  status       text not null default 'open' check (status in ('open', 'added', 'declined')),
  response     text check (char_length(response) <= 300),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  resolved_by  uuid references auth.users (id)
);
create index reimbursement_requests_group on public.reimbursement_requests (group_id, created_at desc);
create index reimbursement_requests_member on public.reimbursement_requests (member_id);
create index reimbursement_requests_resolved_by on public.reimbursement_requests (resolved_by);
alter table public.reimbursement_requests enable row level security;
revoke all on public.reimbursement_requests from public, anon, authenticated;

/** A member asks the moderators to add an expense they paid for. Every moderator gets an alert. */
create or replace function public.request_reimbursement(target_group uuid, amount_paise bigint, title text,
                                                        spent_on date, message text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, false, true);
  new_id uuid;
  open_count integer;
  moderator record;
begin
  if amount_paise is null or amount_paise <= 0 or amount_paise > 100000000 then
    raise exception 'Enter an amount between ₹0.01 and ₹10,00,000.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(title, ''))) not between 1 and 80 then
    raise exception 'Say what it was for, in up to 80 characters.' using errcode = '22023';
  end if;
  if spent_on is null or spent_on > (now() at time zone 'Asia/Kolkata')::date
     or spent_on < (now() at time zone 'Asia/Kolkata')::date - 120 then
    raise exception 'Choose the date you paid, within the last 4 months.' using errcode = '22023';
  end if;
  select count(*) into open_count from public.reimbursement_requests r
   where r.member_id = me.id and r.status = 'open';
  if open_count >= 10 then
    raise exception 'You have 10 requests waiting. Wait for the moderator to answer them first.' using errcode = '22023';
  end if;
  insert into public.reimbursement_requests (group_id, member_id, amount_paise, title, spent_on, message)
  values (target_group, me.id, amount_paise, btrim(title), spent_on, nullif(btrim(coalesce(message, '')), ''))
  returning id into new_id;
  for moderator in
    select m.user_id from public.group_members m
     where m.group_id = target_group and m.role = 'moderator' and m.status <> 'inactive' and m.user_id is not null
  loop
    perform private.notify(moderator.user_id, target_group, 'reimbursement_request',
      me.display_name || ' asks to be paid back ₹' || to_char(amount_paise / 100.0, 'FM99,99,99,990.00'),
      btrim(title) || coalesce(': ' || nullif(btrim(coalesce(message, '')), ''), ''),
      jsonb_build_object('request_id', new_id, 'member_id', me.id, 'amount_paise', amount_paise::text,
                         'title', btrim(title), 'spent_on', spent_on));
  end loop;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (me.user_id, 'member', target_group, 'reimbursement_requested', 'reimbursement', new_id,
          jsonb_build_object('amount_paise', amount_paise, 'title', btrim(title)));
  return new_id;
end;
$$;
revoke all on function public.request_reimbursement(uuid, bigint, text, date, text) from public, anon;
grant execute on function public.request_reimbursement(uuid, bigint, text, date, text) to authenticated;

/** A moderator answers a request: 'added' (they added the expense) or 'declined'. The member is told. */
create or replace function public.resolve_reimbursement(target_request uuid, outcome text, reply text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reimbursement_requests;
  me public.group_members;
  requester public.group_members;
begin
  select * into r from public.reimbursement_requests where id = target_request;
  if not found then
    raise exception 'Request not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(r.group_id, true, true);
  if outcome not in ('added', 'declined') then
    raise exception 'Choose added or declined.' using errcode = '22023';
  end if;
  if r.status <> 'open' then
    raise exception 'This request was already answered.' using errcode = '22023';
  end if;
  if outcome = 'declined' and char_length(btrim(coalesce(reply, ''))) < 3 then
    raise exception 'Say why you are declining it.' using errcode = '22023';
  end if;
  update public.reimbursement_requests
     set status = outcome, response = nullif(left(btrim(coalesce(reply, '')), 300), ''),
         resolved_at = now(), resolved_by = me.user_id
   where id = r.id;
  select * into requester from public.group_members where id = r.member_id;
  perform private.notify(requester.user_id, r.group_id, 'reimbursement_update',
    case when outcome = 'added' then 'Added: ' || r.title else 'Declined: ' || r.title end,
    case when outcome = 'added'
         then 'Your ₹' || to_char(r.amount_paise / 100.0, 'FM99,99,99,990.00') || ' is now an expense you paid for.'
         else coalesce(nullif(btrim(coalesce(reply, '')), ''), 'Your moderator declined this request.') end,
    jsonb_build_object('request_id', r.id, 'status', outcome));
  -- The other moderators' alerts for this request are now answered.
  update public.notifications set read_at = coalesce(read_at, now())
   where kind = 'reimbursement_request' and data ->> 'request_id' = r.id::text;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (me.user_id, 'moderator', r.group_id, 'reimbursement_' || outcome, 'reimbursement', r.id,
          jsonb_build_object('reply', reply));
end;
$$;
revoke all on function public.resolve_reimbursement(uuid, text, text) from public, anon;
grant execute on function public.resolve_reimbursement(uuid, text, text) to authenticated;

/** The caller's latest 15 alerts (older ones are kept), with the unread count and request status. */
create or replace function public.my_notifications()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'unread', (select count(*) from public.notifications n where n.user_id = uid and n.read_at is null
                 and (n.group_id is null or exists (select 1 from public.groups g
                       where g.id = n.group_id and g.deleted_at is null))),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', n.id, 'group_id', n.group_id, 'group_name', g.name, 'kind', n.kind, 'title', n.title,
               'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at,
               'data', n.data || case when n.kind = 'reimbursement_request' then jsonb_build_object(
                          'status', (select r.status from public.reimbursement_requests r
                                      where r.id::text = n.data ->> 'request_id')) else '{}'::jsonb end)
             order by n.created_at desc), '[]')
        from (select * from public.notifications x where x.user_id = uid
               order by x.created_at desc limit 15) n
        left join public.groups g on g.id = n.group_id
       where n.group_id is null or g.deleted_at is null));
end;
$$;
revoke all on function public.my_notifications() from public, anon;
grant execute on function public.my_notifications() to authenticated;

create or replace function public.mark_notifications_read(ids uuid[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.notifications set read_at = now()
   where user_id = (select auth.uid()) and read_at is null and (ids is null or id = any (ids));
$$;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Members hear when a payment from them is recorded.
do $$
declare
  body text := pg_get_functiondef(
    'public.record_settlement(uuid, uuid, uuid, bigint, date, date, text, text, text)'::regprocedure);
begin
  body := replace(body, '  return new_id;
end;', '  perform private.notify((select m.user_id from public.group_members m where m.id = from_member), target_group,
    ''payment_recorded'', ''Payment recorded: ₹'' || to_char(amount_paise / 100.0, ''FM99,99,99,990.00''),
    ''Your moderator recorded your payment to '' || (select m.display_name from public.group_members m where m.id = to_member) || ''.'',
    jsonb_build_object(''settlement_id'', new_id, ''month'', first_day));
  return new_id;
end;');
  if position('private.notify' in body) = 0 then
    raise exception 'record_settlement patch failed';
  end if;
  execute body;
end;
$$;

-- ───────────────────────────── admin: latest 15 activities ─────────────────────────────

do $$
declare
  body text := pg_get_functiondef('public.admin_dashboard()'::regprocedure);
begin
  if position('order by occurred_at desc limit 8' in body) = 0 then
    raise exception 'admin_dashboard patch failed';
  end if;
  execute replace(body, 'order by occurred_at desc limit 8', 'order by occurred_at desc limit 15');
end;
$$;

-- ───────────────────────────── own MPIN ─────────────────────────────

/**
 * Sets the caller's own MPIN after the account-actions function has checked their password or
 * current MPIN. Service role only. Also gives the account a username, which MPIN sign-in needs.
 */
create or replace function public.service_set_own_pin(target_user uuid, pin text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  problem text := private.pin_problem(pin);
begin
  if problem is not null then
    raise exception '%', problem using errcode = '22023';
  end if;
  if exists (select 1 from public.platform_roles where user_id = target_user) then
    raise exception 'The administrator account signs in with a password only.' using errcode = '42501';
  end if;
  insert into private.pins (user_id, pin_hash, must_change, failed, locked_until, updated_at)
  values (target_user, extensions.crypt(pin, extensions.gen_salt('bf', 10)), false, 0, null, now())
  on conflict (user_id) do update
    set pin_hash = excluded.pin_hash, must_change = false, failed = 0, locked_until = null, updated_at = now();
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id)
  values (target_user, 'user', 'pin_changed', 'user', target_user);
  return private.ensure_username(target_user,
    coalesce((select display_name from public.profiles where user_id = target_user),
             (select m.display_name from public.group_members m where m.user_id = target_user
               order by m.created_at limit 1), 'member'));
end;
$$;
revoke all on function public.service_set_own_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.service_set_own_pin(uuid, text) to service_role;

-- ───────────────────────────── email changes ─────────────────────────────

create table private.email_changes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users on delete cascade,
  email      text not null,
  code_hash  text,
  attempts   integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  done_at    timestamptz
);
create index email_changes_user on private.email_changes (user_id, created_at desc);
alter table private.email_changes enable row level security;
revoke all on private.email_changes from public, anon, authenticated;

/** Starts an email change: checks the address and limits, then queues an email with a code. */
create or replace function public.service_start_email_change(target_user uuid, new_email text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean text := lower(btrim(coalesce(new_email, '')));
  change_id uuid;
  person text;
begin
  if clean !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(clean) > 254 or clean like '%.fairsplit.internal' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if exists (select 1 from public.platform_roles where user_id = target_user) then
    raise exception 'The administrator''s sign-in address can''t be changed here.' using errcode = '42501';
  end if;
  if exists (select 1 from auth.users where lower(email) = clean and id <> target_user) then
    raise exception 'That email is already used by another account.' using errcode = '23505';
  end if;
  if exists (select 1 from auth.users where lower(email) = clean and id = target_user) then
    raise exception 'That is already your email address.' using errcode = '22023';
  end if;
  if (select count(*) from private.email_changes
       where user_id = target_user and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Too many codes asked for. Try again in an hour.' using errcode = '22023';
  end if;
  update private.email_changes set expires_at = now() where user_id = target_user and done_at is null;
  insert into private.email_changes (user_id, email) values (target_user, clean) returning id into change_id;
  person := coalesce((select display_name from public.profiles where user_id = target_user),
                     (select m.display_name from public.group_members m where m.user_id = target_user
                       order by m.created_at limit 1), 'there');
  perform private.enqueue_email(clean, 'email_verify',
    jsonb_build_object('changeId', change_id, 'name', person), 'email_verify:' || change_id::text, 1::smallint);
  return change_id;
end;
$$;
revoke all on function public.service_start_email_change(uuid, text) from public, anon, authenticated;
grant execute on function public.service_start_email_change(uuid, text) to service_role;

/** Called by the mail worker when it sends the code, so only a hash is ever stored. */
create or replace function public.service_set_email_code(change_id uuid, code text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.email_changes
     set code_hash = extensions.crypt(code, extensions.gen_salt('bf', 8))
   where id = change_id and done_at is null and expires_at > now();
$$;
revoke all on function public.service_set_email_code(uuid, text) from public, anon, authenticated;
grant execute on function public.service_set_email_code(uuid, text) to service_role;

/** Checks the code for the latest pending change: {status: ok|wrong|expired|locked, email}. */
create or replace function public.service_confirm_email_change(target_user uuid, code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c private.email_changes;
begin
  select * into c from private.email_changes
   where user_id = target_user and done_at is null
   order by created_at desc limit 1
   for update;
  if c.id is null or c.expires_at < now() or c.code_hash is null then
    return jsonb_build_object('status', 'expired');
  end if;
  if c.attempts >= 5 then
    return jsonb_build_object('status', 'locked');
  end if;
  if code is null or code !~ '^[0-9]{6}$' or extensions.crypt(code, c.code_hash) <> c.code_hash then
    update private.email_changes set attempts = attempts + 1 where id = c.id;
    return jsonb_build_object('status', 'wrong');
  end if;
  update private.email_changes set done_at = now() where id = c.id;
  return jsonb_build_object('status', 'ok', 'email', c.email);
end;
$$;
revoke all on function public.service_confirm_email_change(uuid, text) from public, anon, authenticated;
grant execute on function public.service_confirm_email_change(uuid, text) to service_role;

/** After the sign-in address changed: the moderators' contact address follows it. */
create or replace function public.service_finish_email_change(target_user uuid, new_email text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.group_members set contact_email = new_email where user_id = target_user;
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id, after)
  values (target_user, 'user', 'email_changed', 'user', target_user, jsonb_build_object('email', new_email));
end;
$$;
revoke all on function public.service_finish_email_change(uuid, text) from public, anon, authenticated;
grant execute on function public.service_finish_email_change(uuid, text) to service_role;

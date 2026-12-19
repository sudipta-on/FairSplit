-- FairSplit: member roles, default split ratios, collector & UPI, monthly bills with share links,
-- username + MPIN sign-in for members, and soft group deletion.
--
--   group_members.default_share   each member's default ratio for new expenses (1 = one share)
--   groups.collector_*            who collects, their UPI ID and payee name (for the bill's QR code)
--   groups.deleted_at             set when the administrator deletes a group (kept for the audit trail,
--                                 because expense versions are append-only)
--   private.pins                  bcrypt hashes of 6-digit MPINs with escalating lockouts. An MPIN is
--                                 checked here, never by Supabase Auth: the Auth password of a PIN
--                                 account is random and unknown to anyone.
--   public.bill_links             unguessable, expiring links to one member's bill for one month
--
-- Every function that changes something checks the caller's role itself; service_* functions are
-- for the Edge Functions (service role) only.

-- ───────────────────────────── columns & tables ─────────────────────────────

alter table public.group_members
  add column default_share numeric(6, 2) not null default 1
    check (default_share > 0 and default_share <= 100);

alter table public.groups
  add column collector_member_id uuid references public.group_members (id) on delete set null,
  add column collector_upi text check (collector_upi is null or collector_upi ~ '^[a-zA-Z0-9.\-_]{2,200}@[a-zA-Z]{2,64}$'),
  add column collector_payee_name text check (collector_payee_name is null or length(btrim(collector_payee_name)) between 1 and 60),
  add column deleted_at timestamptz;

create table private.pins (
  user_id      uuid primary key references auth.users on delete cascade,
  pin_hash     text not null,
  must_change  boolean not null default true,
  failed       integer not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table private.pins enable row level security;
revoke all on private.pins from public, anon, authenticated;

create table public.bill_links (
  token      text primary key check (length(token) >= 32),
  group_id   uuid not null references public.groups (id) on delete cascade,
  member_id  uuid not null references public.group_members (id) on delete cascade,
  month      date not null check (month = date_trunc('month', month)::date),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index bill_links_member_month_idx on public.bill_links (member_id, month);
alter table public.bill_links enable row level security;
revoke all on public.bill_links from public, anon, authenticated;

-- ───────────────────────────── MPIN helpers ─────────────────────────────

/** Why a PIN can't be used (null when it's fine): 6 digits, and not an easy-to-guess pattern. */
create or replace function private.pin_problem(pin text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  ascending boolean := true;
  descending boolean := true;
  i integer;
begin
  if pin is null or pin !~ '^[0-9]{6}$' then
    return 'An MPIN is exactly 6 digits.';
  end if;
  if pin ~ '^(.)\1{5}$' or pin ~ '^(..)\1\1$' or pin ~ '^(...)\1$' then
    return 'That MPIN is too easy to guess. Avoid repeated digits or patterns.';
  end if;
  for i in 2..6 loop
    if (substr(pin, i, 1)::integer - substr(pin, i - 1, 1)::integer + 10) % 10 <> 1 then ascending := false; end if;
    if (substr(pin, i - 1, 1)::integer - substr(pin, i, 1)::integer + 10) % 10 <> 1 then descending := false; end if;
  end loop;
  if ascending or descending then
    return 'That MPIN is too easy to guess. Avoid runs like 123456.';
  end if;
  return null;
end;
$$;
revoke all on function private.pin_problem(text) from public, anon, authenticated;

/**
 * Checks a PIN and counts failures: 'ok', 'invalid', 'locked' or 'no_pin'. Every 5th wrong PIN in a
 * row locks the account: 15 minutes, then 30, 60 … up to a day. Never raises, so the counter sticks.
 */
create or replace function private.check_pin(target_user uuid, pin text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  row_pin private.pins;
begin
  select * into row_pin from private.pins where user_id = target_user for update;
  if not found then
    return 'no_pin';
  end if;
  if row_pin.locked_until is not null and row_pin.locked_until > now() then
    return 'locked';
  end if;
  if pin is not null and pin ~ '^[0-9]{6}$' and row_pin.pin_hash = extensions.crypt(pin, row_pin.pin_hash) then
    update private.pins set failed = 0, locked_until = null where user_id = target_user;
    return 'ok';
  end if;
  update private.pins
     set failed = failed + 1,
         locked_until = case when (failed + 1) % 5 = 0
           then now() + least(interval '15 minutes' * power(2, (failed + 1) / 5 - 1), interval '24 hours')
           else locked_until end
   where user_id = target_user;
  return 'invalid';
end;
$$;
revoke all on function private.check_pin(uuid, text) from public, anon, authenticated;

/** A username for a new member, from their name: "Riya Sen" → "riyasen42". */
create or replace function private.new_username(base_name text)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  slug text := left(regexp_replace(lower(coalesce(base_name, '')), '[^a-z0-9]', '', 'g'), 14);
  candidate text;
  attempt integer := 0;
begin
  if slug !~ '^[a-z]' then
    slug := left('m' || slug, 14);
  end if;
  loop
    attempt := attempt + 1;
    candidate := slug || case
      when attempt <= 8 then (10 + floor(random() * 90))::integer::text
      when attempt <= 20 then (100 + floor(random() * 900))::integer::text
      else (1000 + floor(random() * 9000))::integer::text end;
    exit when not exists (select 1 from public.profiles where username = candidate)
          and not exists (select 1 from auth.users where lower(email) = candidate || '@staff.fairsplit.internal');
    if attempt > 60 then
      raise exception 'Could not pick a username. Try again.';
    end if;
  end loop;
  return candidate;
end;
$$;
revoke all on function private.new_username(text) from public, anon, authenticated;

/** The account's username, choosing one from `display_name` if it has none yet. */
create or replace function private.ensure_username(target_user uuid, display_name text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  current_name text;
begin
  select username into current_name from public.profiles where user_id = target_user;
  if current_name is not null then
    return current_name;
  end if;
  current_name := private.new_username(display_name);
  insert into public.profiles (user_id, username, updated_at)
  values (target_user, current_name, now())
  on conflict (user_id) do update set username = excluded.username, updated_at = now()
    where public.profiles.username is null;
  return (select username from public.profiles where user_id = target_user);
end;
$$;
revoke all on function private.ensure_username(uuid, text) from public, anon, authenticated;

-- ───────────────────────────── sign-in gates ─────────────────────────────

create or replace function private.require_member(target_group uuid, need_moderator boolean, for_write boolean)
returns public.group_members
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  me public.group_members;
  g public.groups;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if exists (select 1 from private.staff_password_state where user_id = uid and must_change) then
    raise exception 'Choose your own password first.' using errcode = '42501';
  end if;
  if exists (select 1 from private.pins where user_id = uid and must_change) then
    raise exception 'Choose your own MPIN first.' using errcode = '42501';
  end if;
  select * into g from public.groups where id = target_group;
  select * into me from public.group_members
   where group_id = target_group and user_id = uid and status <> 'inactive';
  if g.id is null or me.id is null or g.status = 'archived' or g.deleted_at is not null then
    raise exception 'You are not a member of this group.' using errcode = '42501';
  end if;
  if need_moderator and me.role <> 'moderator' then
    raise exception 'Only the group''s moderator can do this.' using errcode = '42501';
  end if;
  if for_write and g.status <> 'active' then
    raise exception 'This group is suspended, so it is read-only.' using errcode = '42501';
  end if;
  return me;
end;
$$;
revoke all on function private.require_member(uuid, boolean, boolean) from public, anon, authenticated;

drop function public.my_staff_status();
create function public.my_staff_status()
returns table (is_superadmin boolean, must_change_password boolean, moderator_groups integer,
               member_groups integer, must_change_pin boolean)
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
        and m.status <> 'inactive' and g.status <> 'archived' and g.deleted_at is null),
    (select count(*)::integer from public.group_members m
       join public.groups g on g.id = m.group_id
      where m.user_id = (select auth.uid()) and m.role = 'member'
        and m.status <> 'inactive' and g.status <> 'archived' and g.deleted_at is null),
    coalesce((select p.must_change from private.pins p where p.user_id = (select auth.uid())), false);
$$;
revoke all on function public.my_staff_status() from public, anon;
grant execute on function public.my_staff_status() to authenticated;

create or replace function public.my_groups()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  this_month date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if exists (select 1 from private.staff_password_state where user_id = uid and must_change) then
    raise exception 'Choose your own password first.' using errcode = '42501';
  end if;
  if exists (select 1 from private.pins where user_id = uid and must_change) then
    raise exception 'Choose your own MPIN first.' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', g.id, 'code', g.code, 'name', g.name, 'status', g.status,
             'role', m.role, 'member_id', m.id,
             'member_count', (select count(*) from public.group_members x
                               where x.group_id = g.id and x.status <> 'inactive'),
             'month_total', (select coalesce(sum(e.amount_paise), 0)::text from public.expenses e
                              where e.group_id = g.id and e.deleted_at is null and e.month = this_month),
             'my_balance', (select (b.paid - b.share)::text from private.member_balances(g.id) b
                             where b.member_id = m.id))
           order by m.role, g.created_at), '[]')
      from public.group_members m join public.groups g on g.id = m.group_id
     where m.user_id = uid and m.status <> 'inactive' and g.status <> 'archived' and g.deleted_at is null);
end;
$$;
revoke all on function public.my_groups() from public, anon;
grant execute on function public.my_groups() to authenticated;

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

-- ───────────────────────────── MPIN: user & service ─────────────────────────────

/**
 * Changes the caller's MPIN. Returns 'ok', 'wrong' (current MPIN is wrong) or 'locked'. A wrong
 * current MPIN counts towards the lockout, so this can't be used to guess it.
 */
create or replace function public.set_my_pin(current_pin text, new_pin text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  problem text := private.pin_problem(new_pin);
  outcome text;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if problem is not null then
    raise exception '%', problem using errcode = '22023';
  end if;
  if current_pin = new_pin then
    raise exception 'Choose a different MPIN from your current one.' using errcode = '22023';
  end if;
  outcome := private.check_pin(uid, current_pin);
  if outcome = 'no_pin' then
    raise exception 'This account signs in with a password, not an MPIN.' using errcode = '22023';
  end if;
  if outcome <> 'ok' then
    return case outcome when 'locked' then 'locked' else 'wrong' end;
  end if;
  update private.pins
     set pin_hash = extensions.crypt(new_pin, extensions.gen_salt('bf', 10)),
         must_change = false, failed = 0, locked_until = null, updated_at = now()
   where user_id = uid;
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id)
  values (uid, 'user', 'pin_changed', 'user', uid);
  return 'ok';
end;
$$;
revoke all on function public.set_my_pin(text, text) from public, anon;
grant execute on function public.set_my_pin(text, text) to authenticated;

/** Sign-in step 1 (service role): {status: ok|invalid|locked, email?} for a username + MPIN. */
create or replace function public.service_pin_login(identifier text, pin text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  target uuid;
  outcome text;
begin
  select p.user_id into target from public.profiles p where p.username = lower(btrim($1));
  if target is null or exists (select 1 from public.platform_roles where user_id = target) then
    return jsonb_build_object('status', 'invalid');
  end if;
  outcome := private.check_pin(target, $2);
  if outcome = 'ok' then
    return jsonb_build_object('status', 'ok', 'email', (select email from auth.users where id = target));
  end if;
  return jsonb_build_object('status', case outcome when 'locked' then 'locked' else 'invalid' end);
end;
$$;

/** Re-checks a signed-in user's own MPIN before a sensitive action: ok | invalid | locked | no_pin. */
create or replace function public.service_check_pin(target_user uuid, pin text)
returns text
language sql
volatile
security definer
set search_path = ''
as $$
  select private.check_pin($1, $2);
$$;

/** Sets a temporary MPIN (the user must choose their own at next sign-in). Never for a superadmin. */
create or replace function public.service_set_temp_pin(target_user uuid, pin text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if pin is null or pin !~ '^[0-9]{6}$' then
    raise exception 'bad pin' using errcode = '22023';
  end if;
  if exists (select 1 from public.platform_roles where user_id = target_user) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into private.pins (user_id, pin_hash, must_change, failed, locked_until, updated_at)
  values (target_user, extensions.crypt(pin, extensions.gen_salt('bf', 10)), true, 0, null, now())
  on conflict (user_id) do update
    set pin_hash = excluded.pin_hash, must_change = true, failed = 0, locked_until = null, updated_at = now();
  -- A PIN account never needs the password gate.
  update private.staff_password_state set must_change = false where user_id = target_user;
end;
$$;

/** True when an email may carry a fresh temporary MPIN: no MPIN yet, or only a temporary one. */
create or replace function public.service_may_issue_pin(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.platform_roles where user_id = $1)
     and not exists (select 1 from private.pins where user_id = $1 and not must_change);
$$;

/** Makes a password account choose a new password: the next invite email carries a temporary one. */
create or replace function public.service_force_password_reset(target_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.platform_roles where user_id = target_user) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into private.staff_password_state (user_id, initial_password_hash, must_change)
  select id, coalesce(encrypted_password, ''), true from auth.users where id = target_user
  on conflict (user_id) do update set must_change = true;
end;
$$;

-- ───────────────────────────── members & roles ─────────────────────────────

drop function public.moderator_add_member(uuid, text, text);
create function public.moderator_add_member(target_group uuid, member_name text, member_email text,
                                            member_role text, share numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  clean_name text := btrim(coalesce(member_name, ''));
  clean_email text := nullif(lower(btrim(coalesce(member_email, ''))), '');
  clean_role text := coalesce(member_role, 'member');
  next_number integer;
  created public.group_members;
begin
  if length(clean_name) not between 1 and 40 then
    raise exception 'Enter a name of up to 40 characters.' using errcode = '22023';
  end if;
  if clean_role not in ('member', 'collector', 'moderator') then
    raise exception 'Choose Member, Collector or Moderator.' using errcode = '22023';
  end if;
  if share is null or share <= 0 or share > 100 then
    raise exception 'The split ratio must be more than 0 and at most 100.' using errcode = '22023';
  end if;
  if clean_email is not null and clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter a valid email address, or leave it empty.' using errcode = '22023';
  end if;
  if clean_email like '%.fairsplit.internal' then
    raise exception 'Enter the member''s own email address.' using errcode = '22023';
  end if;
  if clean_email is not null and exists (
    select 1 from public.group_members where group_id = target_group and lower(contact_email) = clean_email
  ) then
    raise exception 'Someone in this group already uses that email.' using errcode = '23505';
  end if;
  if (select count(*) from public.group_members where group_id = target_group) >= 50 then
    raise exception 'Groups can have up to 50 people.' using errcode = '22023';
  end if;
  select coalesce(max(substring(member_code from '^M-(\d+)$')::integer), 0) + 1 into next_number
    from public.group_members where group_id = target_group;
  insert into public.group_members (group_id, display_name, member_code, role, status, contact_email, default_share)
  values (target_group, clean_name, 'M-' || lpad(next_number::text, 2, '0'),
          case when clean_role = 'moderator' then 'moderator' else 'member' end::public.group_role,
          'active', clean_email, round(share, 2))
  returning * into created;
  if clean_role = 'collector' then
    update public.groups set collector_member_id = created.id, settlement_mode = 'collector', updated_at = now()
     where id = target_group;
  end if;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values ((select auth.uid()), 'moderator', target_group, 'member_added', 'group_member', created.id,
          jsonb_build_object('name', clean_name, 'role', clean_role, 'share', round(share, 2),
                             'with_email', clean_email is not null));
  return jsonb_build_object('id', created.id);
end;
$$;
revoke all on function public.moderator_add_member(uuid, text, text, text, numeric) from public, anon;
grant execute on function public.moderator_add_member(uuid, text, text, text, numeric) to authenticated;

drop function public.moderator_update_member(uuid, text, text, boolean);
create function public.moderator_update_member(target_member uuid, new_name text, new_email text,
                                               active boolean, new_role text, new_share numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  me public.group_members;
  g public.groups;
  clean_name text := btrim(coalesce(new_name, ''));
  clean_email text := nullif(lower(btrim(coalesce(new_email, ''))), '');
  clean_role text := coalesce(new_role, 'member');
  balance bigint;
  was_collector boolean;
begin
  select * into m from public.group_members where id = target_member for update;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(m.group_id, true, true);
  select * into g from public.groups where id = m.group_id for update;
  was_collector := g.collector_member_id = m.id;

  if length(clean_name) not between 1 and 40 then
    raise exception 'Enter a name of up to 40 characters.' using errcode = '22023';
  end if;
  if clean_role not in ('member', 'collector', 'moderator') then
    raise exception 'Choose Member, Collector or Moderator.' using errcode = '22023';
  end if;
  if new_share is null or new_share <= 0 or new_share > 100 then
    raise exception 'The split ratio must be more than 0 and at most 100.' using errcode = '22023';
  end if;
  if not active and (m.role = 'moderator' or clean_role = 'moderator') then
    raise exception 'Make this person a member before deactivating them.' using errcode = '22023';
  end if;
  if m.role = 'moderator' and clean_role <> 'moderator' and not exists (
      select 1 from public.group_members x where x.group_id = m.group_id and x.id <> m.id
         and x.role = 'moderator' and x.status <> 'inactive') then
    raise exception 'A group needs at least one moderator. Make someone else a moderator first.' using errcode = '22023';
  end if;
  if not active and m.status <> 'inactive' then
    select paid - share into balance from private.member_balances(m.group_id) where member_id = m.id;
    if coalesce(balance, 0) <> 0 then
      raise exception 'Settle this member''s balance before deactivating them.' using errcode = '22023';
    end if;
  end if;
  if clean_email is distinct from lower(m.contact_email) then
    if m.user_id is not null then
      raise exception 'This member already has a sign-in, so their email can''t be changed here.' using errcode = '22023';
    end if;
    if clean_email is not null and clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      raise exception 'Enter a valid email address, or leave it empty.' using errcode = '22023';
    end if;
    if clean_email like '%.fairsplit.internal' then
      raise exception 'Enter the member''s own email address.' using errcode = '22023';
    end if;
    if clean_email is not null and exists (select 1 from public.group_members where group_id = m.group_id
         and id <> m.id and lower(contact_email) = clean_email) then
      raise exception 'Someone in this group already uses that email.' using errcode = '23505';
    end if;
  end if;

  update public.group_members
     set display_name = clean_name,
         contact_email = case when m.user_id is null then clean_email else contact_email end,
         role = case when clean_role = 'moderator' then 'moderator' else 'member' end::public.group_role,
         default_share = round(new_share, 2),
         status = case when not active then 'inactive'
                       when m.status = 'inactive' then 'active'
                       else m.status::text end::public.member_status,
         updated_at = now()
   where id = m.id;

  if clean_role = 'collector' and active then
    update public.groups set collector_member_id = m.id, settlement_mode = 'collector', updated_at = now()
     where id = g.id;
  elsif was_collector and (not active or clean_role = 'member') then
    update public.groups set collector_member_id = null, settlement_mode = 'peer_to_peer', updated_at = now()
     where id = g.id;
  end if;

  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, before, after)
  values ((select auth.uid()), 'moderator', m.group_id, 'member_updated', 'group_member', m.id,
          jsonb_build_object('role', m.role, 'collector', was_collector, 'share', m.default_share),
          jsonb_build_object('name', clean_name, 'active', active, 'role', clean_role, 'share', round(new_share, 2)));
  return jsonb_build_object('needs_login', m.user_id is null and active);
end;
$$;
revoke all on function public.moderator_update_member(uuid, text, text, boolean, text, numeric) from public, anon;
grant execute on function public.moderator_update_member(uuid, text, text, boolean, text, numeric) to authenticated;

/** Who to collect from: the collector (any active member), their UPI ID and the payee name. */
create or replace function public.set_collector_settings(target_group uuid, collector uuid, upi text, payee text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  clean_upi text := nullif(btrim(coalesce(upi, '')), '');
  clean_payee text := nullif(btrim(coalesce(payee, '')), '');
begin
  if collector is not null and not exists (
      select 1 from public.group_members where id = collector and group_id = target_group and status <> 'inactive') then
    raise exception 'Choose someone who is in this group.' using errcode = '22023';
  end if;
  if clean_upi is not null and clean_upi !~ '^[a-zA-Z0-9.\-_]{2,200}@[a-zA-Z]{2,64}$' then
    raise exception 'Enter a UPI ID like name@bank.' using errcode = '22023';
  end if;
  if clean_payee is not null and length(clean_payee) > 60 then
    raise exception 'The payee name can be up to 60 characters.' using errcode = '22023';
  end if;
  update public.groups
     set collector_member_id = collector,
         collector_upi = clean_upi,
         collector_payee_name = clean_payee,
         settlement_mode = case when collector is null then 'peer_to_peer' else 'collector' end::public.settlement_mode,
         updated_at = now()
   where id = target_group;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values ((select auth.uid()), 'moderator', target_group, 'collector_updated', 'group', target_group,
          jsonb_build_object('collector', collector, 'has_upi', clean_upi is not null));
end;
$$;
revoke all on function public.set_collector_settings(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_collector_settings(uuid, uuid, text, text) to authenticated;

-- ───────────────────────────── member sign-in accounts ─────────────────────────────

drop function public.moderator_invite_target(uuid);
drop function public.service_link_member(uuid, uuid, boolean);

/**
 * For the group-actions function, run as the caller: checks they moderate the member's group and
 * returns what's needed to give the member a sign-in or reset it. Moderators can't reset another
 * moderator's sign-in (the administrator can).
 */
create or replace function public.moderator_login_target(target_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  me public.group_members;
begin
  select * into m from public.group_members where id = target_member;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(m.group_id, true, true);
  if m.status = 'inactive' then
    raise exception 'Reactivate this member first.' using errcode = '22023';
  end if;
  if m.user_id is not null and m.role = 'moderator' and m.id <> me.id then
    raise exception 'Only the administrator can reset another moderator''s sign-in.' using errcode = '42501';
  end if;
  if m.id = me.id then
    raise exception 'Change your own sign-in from your account page.' using errcode = '22023';
  end if;
  if exists (select 1 from public.platform_roles where user_id = m.user_id) then
    raise exception 'This account can''t be reset here.' using errcode = '42501';
  end if;
  return jsonb_build_object('member_id', m.id, 'name', m.display_name, 'email', m.contact_email,
                            'user_id', m.user_id, 'role', m.role);
end;
$$;
revoke all on function public.moderator_login_target(uuid) from public, anon;
grant execute on function public.moderator_login_target(uuid) to authenticated;

/** The administrator's version of moderator_login_target, for any member of any group. */
create or replace function public.admin_login_target(target_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.group_members;
begin
  perform private.assert_superadmin();
  select * into m from public.group_members where id = target_member;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  if m.user_id is null then
    raise exception 'This person doesn''t have a sign-in yet. Their moderator can create one.' using errcode = '22023';
  end if;
  if exists (select 1 from public.platform_roles where user_id = m.user_id) then
    raise exception 'This account can''t be reset here.' using errcode = '42501';
  end if;
  return jsonb_build_object('member_id', m.id, 'name', m.display_name, 'email', m.contact_email,
                            'user_id', m.user_id, 'role', m.role);
end;
$$;
revoke all on function public.admin_login_target(uuid) from public, anon;
grant execute on function public.admin_login_target(uuid) to authenticated;

/** Queues the member's sign-in email (with a fresh temporary MPIN if `include_pin`). */
create or replace function private.queue_member_invite(target_member uuid, include_pin boolean, reset boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  g public.groups;
begin
  select * into m from public.group_members where id = target_member;
  select * into g from public.groups where id = m.group_id;
  if m.contact_email is null or m.user_id is null then
    return;
  end if;
  perform private.enqueue_email(
    m.contact_email, 'member_invite',
    jsonb_build_object('memberId', m.id, 'groupName', g.name, 'groupCode', g.code,
                       'memberName', m.display_name, 'userId', m.user_id, 'includePin', include_pin,
                       'reset', reset,
                       'username', (select username from public.profiles where user_id = m.user_id),
                       'moderatorName', (select display_name from public.group_members
                                          where group_id = g.id and role = 'moderator'
                                          order by created_at limit 1)),
    'member_invite:' || m.id || ':' || extract(epoch from clock_timestamp())::bigint,
    1::smallint);
end;
$$;
revoke all on function private.queue_member_invite(uuid, boolean, boolean) from public, anon, authenticated;

/**
 * Links a member to their account after group-actions has created or found it, and gives them a
 * username. Returns {username, needs_pin, emailed}: with needs_pin, the caller must set a temporary
 * MPIN and show it to the moderator (members with an email get theirs by email instead).
 */
create or replace function public.service_setup_member_login(target_member uuid, member_user uuid, new_account boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  fresh boolean;
  chosen text;
begin
  select * into m from public.group_members where id = target_member for update;
  if not found or m.status = 'inactive' then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if m.user_id is not null and m.user_id <> member_user then
    raise exception 'This member already has a sign-in.' using errcode = '23505';
  end if;
  if exists (select 1 from public.group_members where group_id = m.group_id and user_id = member_user and id <> m.id) then
    raise exception 'That account is already in this group.' using errcode = '23505';
  end if;
  if exists (select 1 from public.platform_roles where user_id = member_user) then
    raise exception 'That account can''t be added as a member.' using errcode = '42501';
  end if;
  -- A new MPIN only for accounts nobody has signed in to with their own password or MPIN yet.
  fresh := new_account
    or exists (select 1 from private.pins where user_id = member_user and must_change)
    or (not exists (select 1 from private.pins where user_id = member_user)
        and exists (select 1 from private.staff_password_state where user_id = member_user and must_change));
  chosen := private.ensure_username(member_user, m.display_name);
  update public.group_members set user_id = member_user, status = 'active', updated_at = now() where id = m.id;
  if fresh then
    update private.staff_password_state set must_change = false where user_id = member_user;
  end if;
  perform private.queue_member_invite(m.id, fresh, false);
  insert into audit.logs (actor_role, group_id, action, entity_type, entity_id, after)
  values ('system', m.group_id, 'member_login_created', 'group_member', m.id,
          jsonb_build_object('new_account', new_account, 'emailed', m.contact_email is not null));
  return jsonb_build_object('username', chosen, 'needs_pin', fresh and m.contact_email is null,
                            'emailed', m.contact_email is not null, 'fresh', fresh);
end;
$$;

/**
 * Resets a member's sign-in after the caller has been re-verified by the Edge Function. Members and
 * collectors (and moderators who already use an MPIN, or have no email) get a temporary MPIN: by
 * email when they have one, otherwise the caller shows it. Moderators with a password get a
 * temporary password by email. Returns {method: 'pin'|'password', username, emailed, needs_pin}.
 */
create or replace function public.service_reset_member_login(target_member uuid, actor uuid, actor_role text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  g public.groups;
  account_email text;
  uses_pin boolean;
  chosen text;
begin
  select * into m from public.group_members where id = target_member for update;
  if not found or m.user_id is null then
    raise exception 'This member has no sign-in yet.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.platform_roles where user_id = m.user_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into g from public.groups where id = m.group_id;
  select email into account_email from auth.users where id = m.user_id;
  uses_pin := m.role <> 'moderator'
           or exists (select 1 from private.pins where user_id = m.user_id)
           or account_email like '%@member.fairsplit.internal';
  chosen := private.ensure_username(m.user_id, m.display_name);
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (actor, actor_role, m.group_id, 'member_login_reset', 'group_member', m.id,
          jsonb_build_object('method', case when uses_pin then 'pin' else 'password' end));
  if uses_pin then
    perform private.queue_member_invite(m.id, true, true);
    return jsonb_build_object('method', 'pin', 'username', chosen, 'user_id', m.user_id,
                              'emailed', m.contact_email is not null, 'needs_pin', m.contact_email is null);
  end if;
  perform public.service_force_password_reset(m.user_id);
  perform private.enqueue_email(
    account_email, 'moderator_invite',
    jsonb_build_object('groupId', g.id, 'groupName', g.name, 'groupCode', g.code,
                       'moderatorName', m.display_name, 'userId', m.user_id, 'includePassword', true,
                       'reset', true),
    'moderator_reset:' || m.id || ':' || extract(epoch from clock_timestamp())::bigint,
    1::smallint);
  return jsonb_build_object('method', 'password', 'username', chosen, 'user_id', m.user_id,
                            'emailed', true, 'needs_pin', false);
end;
$$;

-- ───────────────────────────── dashboard ─────────────────────────────

create or replace function public.group_dashboard(target_group uuid, target_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, false, false);
  first_day date := date_trunc('month', coalesce(target_month, now())::timestamp)::date;
  g public.groups;
  is_mod boolean := me.role = 'moderator';
begin
  select * into g from public.groups where id = target_group;
  return jsonb_build_object(
    'group', jsonb_build_object('id', g.id, 'code', g.code, 'name', g.name, 'status', g.status,
               'settlement_mode', g.settlement_mode, 'default_payer_member_id', g.default_payer_member_id,
               'collector_member_id', g.collector_member_id, 'collector_upi', g.collector_upi,
               'collector_payee_name', g.collector_payee_name),
    'me', jsonb_build_object('member_id', me.id, 'role', me.role),
    'month', first_day,
    'month_closed', (select jsonb_build_object('closed_at', c.closed_at) from public.group_months c
                      where c.group_id = target_group and c.month = first_day),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'display_name', m.display_name, 'member_code', m.member_code, 'role', m.role,
               'status', m.status, 'avatar_id', p.avatar_id, 'has_account', m.user_id is not null,
               'default_share', m.default_share::text,
               'contact_email', case when is_mod then m.contact_email end,
               'username', case when is_mod then p.username end,
               'login_state', case
                 when not is_mod then null
                 when m.user_id is null then 'none'
                 when exists (select 1 from private.pins x where x.user_id = m.user_id and x.must_change)
                   or exists (select 1 from private.staff_password_state x where x.user_id = m.user_id and x.must_change)
                   then 'temporary'
                 else 'ready' end)
             order by m.created_at, m.id), '[]')
        from public.group_members m left join public.profiles p on p.user_id = m.user_id
       where m.group_id = target_group),
    'expenses', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'title', e.title, 'category', e.category, 'notes', e.notes,
               'amount_paise', e.amount_paise::text, 'expense_date', e.expense_date,
               'split_method', e.split_method, 'split_spec', e.split_spec, 'version', e.version,
               'created_at', e.created_at, 'updated_at', e.updated_at,
               'payers', (select coalesce(jsonb_agg(jsonb_build_object(
                            'member_id', p.member_id, 'amount_paise', p.amount_paise::text)), '[]')
                            from public.expense_payers p where p.expense_id = e.id),
               'shares', (select coalesce(jsonb_agg(jsonb_build_object(
                            'member_id', s.member_id, 'amount_paise', s.amount_paise::text,
                            'kind', s.kind, 'weight', s.weight::text)), '[]')
                            from public.expense_shares s where s.expense_id = e.id))
             order by e.expense_date desc, e.created_at desc), '[]')
        from public.expenses e
       where e.group_id = target_group and e.month = first_day and e.deleted_at is null),
    'month_activity', (
      select coalesce(jsonb_agg(jsonb_build_object('member_id', b.member_id, 'paid', b.paid::text,
               'share', b.share::text)), '[]')
        from private.member_balances(target_group, first_day) b),
    'balances', (
      select coalesce(jsonb_agg(jsonb_build_object('member_id', b.member_id,
               'balance', (b.paid - b.share)::text)), '[]')
        from private.member_balances(target_group) b));
end;
$$;
revoke all on function public.group_dashboard(uuid, date) from public, anon;
grant execute on function public.group_dashboard(uuid, date) to authenticated;

-- ───────────────────────────── bills ─────────────────────────────

/** One member's bill for one month: balance brought forward, this month's share and payments, due. */
create or replace function private.bill_data(target_member uuid, first_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  g public.groups;
  collector public.group_members;
  prev_paid bigint;
  prev_share bigint;
  cur_paid bigint;
  cur_share bigint;
  closing bigint;
begin
  select * into m from public.group_members where id = target_member;
  select * into g from public.groups where id = m.group_id;
  select * into collector from public.group_members where id = g.collector_member_id;

  select coalesce(sum(p.amount_paise), 0) into prev_paid from public.expense_payers p
    join public.expenses e on e.id = p.expense_id
   where p.member_id = m.id and e.deleted_at is null and e.month < first_day;
  select coalesce(sum(s.amount_paise), 0) into prev_share from public.expense_shares s
    join public.expenses e on e.id = s.expense_id
   where s.member_id = m.id and e.deleted_at is null and e.month < first_day;
  select coalesce(sum(p.amount_paise), 0) into cur_paid from public.expense_payers p
    join public.expenses e on e.id = p.expense_id
   where p.member_id = m.id and e.deleted_at is null and e.month = first_day;
  select coalesce(sum(s.amount_paise), 0) into cur_share from public.expense_shares s
    join public.expenses e on e.id = s.expense_id
   where s.member_id = m.id and e.deleted_at is null and e.month = first_day;
  closing := (prev_paid - prev_share) + (cur_paid - cur_share);

  return jsonb_build_object(
    'group', jsonb_build_object('name', g.name, 'code', g.code),
    'member', jsonb_build_object('id', m.id, 'name', m.display_name, 'code', m.member_code),
    'month', first_day,
    'previous_balance', (prev_paid - prev_share)::text,
    'month_share', cur_share::text,
    'month_paid', cur_paid::text,
    'closing_balance', closing::text,
    'due', greatest(-closing, 0)::text,
    'month_closed', exists (select 1 from public.group_months c where c.group_id = g.id and c.month = first_day),
    'collector', case when collector.id is null then null else jsonb_build_object(
                   'member_id', collector.id, 'name', collector.display_name,
                   'upi', g.collector_upi,
                   'payee_name', coalesce(g.collector_payee_name, collector.display_name)) end,
    'lines', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'title', e.title, 'date', e.expense_date, 'total', e.amount_paise::text,
               'share', coalesce((select sum(s.amount_paise) from public.expense_shares s
                                   where s.expense_id = e.id and s.member_id = m.id), 0)::text,
               'paid', coalesce((select sum(p.amount_paise) from public.expense_payers p
                                  where p.expense_id = e.id and p.member_id = m.id), 0)::text)
             order by e.expense_date, e.created_at), '[]')
        from public.expenses e
       where e.group_id = g.id and e.month = first_day and e.deleted_at is null
         and (exists (select 1 from public.expense_shares s where s.expense_id = e.id and s.member_id = m.id)
           or exists (select 1 from public.expense_payers p where p.expense_id = e.id and p.member_id = m.id))),
    'generated_at', now());
end;
$$;
revoke all on function private.bill_data(uuid, date) from public, anon, authenticated;

/** A member's bill, for the group's moderators or the member themselves. */
create or replace function public.member_bill(target_member uuid, target_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  me public.group_members;
begin
  select * into m from public.group_members where id = target_member;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(m.group_id, false, false);
  if me.role <> 'moderator' and me.id <> m.id then
    raise exception 'You can only see your own bill.' using errcode = '42501';
  end if;
  return private.bill_data(m.id, date_trunc('month', target_month)::date);
end;
$$;
revoke all on function public.member_bill(uuid, date) from public, anon;
grant execute on function public.member_bill(uuid, date) to authenticated;

/** A share link to a bill (re-used while it has a month or more left). Valid for 60 days. */
create or replace function public.create_bill_link(target_member uuid, target_month date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  me public.group_members;
  first_day date := date_trunc('month', target_month)::date;
  link public.bill_links;
begin
  select * into m from public.group_members where id = target_member;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(m.group_id, false, false);
  if me.role <> 'moderator' and me.id <> m.id then
    raise exception 'You can only share your own bill.' using errcode = '42501';
  end if;
  select * into link from public.bill_links
   where member_id = m.id and month = first_day and revoked_at is null and expires_at > now() + interval '30 days'
   order by created_at desc limit 1;
  if link.token is null then
    insert into public.bill_links (token, group_id, member_id, month, created_by, expires_at)
    values (translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_'),
            m.group_id, m.id, first_day, (select auth.uid()), now() + interval '60 days')
    returning * into link;
  end if;
  return jsonb_build_object('token', link.token, 'expires_at', link.expires_at);
end;
$$;
revoke all on function public.create_bill_link(uuid, date) from public, anon;
grant execute on function public.create_bill_link(uuid, date) to authenticated;

/** The bill behind a share link, for anyone holding it (no sign-in). Null when invalid or expired. */
create or replace function public.public_bill(link_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  link public.bill_links;
begin
  if link_token is null or link_token !~ '^[A-Za-z0-9_-]{32,64}$' then
    return null;
  end if;
  select l.* into link from public.bill_links l join public.groups g on g.id = l.group_id
   where l.token = link_token and l.revoked_at is null and l.expires_at > now()
     and g.deleted_at is null and g.status <> 'archived';
  if link.token is null then
    return null;
  end if;
  return private.bill_data(link.member_id, link.month) || jsonb_build_object('expires_at', link.expires_at);
end;
$$;
revoke all on function public.public_bill(text) from public;
grant execute on function public.public_bill(text) to anon, authenticated;

-- ───────────────────────────── admin: deleted groups ─────────────────────────────

/** Deletes a group (after the Edge Function re-checked the administrator's password). */
create or replace function public.admin_delete_group(target uuid, typed_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  admin_id uuid := private.assert_superadmin();
  g public.groups;
begin
  select * into g from public.groups where id = target for update;
  if not found or g.deleted_at is not null then
    raise exception 'Group not found.' using errcode = 'P0002';
  end if;
  if lower(btrim(coalesce(typed_name, ''))) <> lower(btrim(g.name)) then
    raise exception 'Type the group''s name exactly to confirm.' using errcode = '22023';
  end if;
  update public.groups set status = 'archived', deleted_at = now(), updated_at = now() where id = g.id;
  update public.bill_links set revoked_at = now() where group_id = g.id and revoked_at is null;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (admin_id, 'superadmin', g.id, 'group_deleted', 'group', g.id, jsonb_build_object('name', g.name, 'code', g.code));
end;
$$;
revoke all on function public.admin_delete_group(uuid, text) from public, anon;
grant execute on function public.admin_delete_group(uuid, text) to authenticated;

create or replace function public.admin_list_groups()
returns table (id uuid, code text, name text, status public.group_status, settlement_mode public.settlement_mode,
               created_at timestamptz, member_count bigint, moderator_name text, moderator_email text,
               moderator_status public.member_status)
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
    where g.deleted_at is null
    order by g.created_at desc;
end;
$$;

create or replace function public.admin_group_detail(target uuid)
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
    'group', to_jsonb(g) - 'request_id',
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name,
               'member_code', m.member_code, 'role', m.role, 'status', m.status,
               'contact_email', m.contact_email, 'created_at', m.created_at,
               'has_account', m.user_id is not null,
               'username', (select p.username from public.profiles p where p.user_id = m.user_id))
             order by m.role, m.created_at), '[]')
      from public.group_members m where m.group_id = g.id
    ),
    'admin_note', coalesce((select n.note from private.group_admin_notes n where n.group_id = g.id), ''),
    'request', (
      select jsonb_build_object('id', r.id, 'full_name', r.full_name, 'email', r.email,
                                'message', r.message, 'created_at', r.created_at)
      from public.group_creation_requests r where r.id = g.request_id
    ),
    'activity', (
      select coalesce(jsonb_agg(jsonb_build_object('at', l.occurred_at, 'action', l.action, 'after', l.after)
             order by l.occurred_at desc), '[]')
      from (select * from audit.logs where group_id = g.id order by occurred_at desc limit 20) l
    )
  ) into result
  from public.groups g where g.id = target and g.deleted_at is null;
  if result is null then
    raise exception 'group not found' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

-- The dashboard's group and member counts leave deleted groups out.
do $$
declare
  body text;
begin
  select pg_get_functiondef('public.admin_dashboard()'::regprocedure) into body;
  body := replace(body, '(select count(*) from public.groups)',
                        '(select count(*) from public.groups where deleted_at is null)');
  body := replace(body, '(select count(*) from public.groups where status = ''active'')',
                        '(select count(*) from public.groups where status = ''active'' and deleted_at is null)');
  body := replace(body, '(select count(*) from public.group_members where status <> ''inactive'')',
                        '(select count(*) from public.group_members m join public.groups g on g.id = m.group_id where m.status <> ''inactive'' and g.deleted_at is null)');
  execute body;
end;
$$;

-- A deleted group can't be brought back by changing its status.
do $$
declare
  body text;
begin
  select pg_get_functiondef('public.admin_set_group_status(uuid, public.group_status)'::regprocedure) into body;
  body := regexp_replace(body, 'perform private\.assert_superadmin\(\);',
    'perform private.assert_superadmin();
  if exists (select 1 from public.groups where id = target and deleted_at is not null) then
    raise exception ''This group was deleted.'' using errcode = ''22023'';
  end if;');
  execute body;
end;
$$;

-- ───────────────────────────── grants for service functions ─────────────────────────────

revoke all on function public.service_pin_login(text, text) from public, anon, authenticated;
revoke all on function public.service_check_pin(uuid, text) from public, anon, authenticated;
revoke all on function public.service_set_temp_pin(uuid, text) from public, anon, authenticated;
revoke all on function public.service_may_issue_pin(uuid) from public, anon, authenticated;
revoke all on function public.service_force_password_reset(uuid) from public, anon, authenticated;
revoke all on function public.service_setup_member_login(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.service_reset_member_login(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.service_pin_login(text, text) to service_role;
grant execute on function public.service_check_pin(uuid, text) to service_role;
grant execute on function public.service_set_temp_pin(uuid, text) to service_role;
grant execute on function public.service_may_issue_pin(uuid) to service_role;
grant execute on function public.service_force_password_reset(uuid) to service_role;
grant execute on function public.service_setup_member_login(uuid, uuid, boolean) to service_role;
grant execute on function public.service_reset_member_login(uuid, uuid, text) to service_role;

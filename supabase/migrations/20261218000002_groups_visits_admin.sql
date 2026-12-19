-- FairSplit: groups and memberships (first slice of §3.3), admin console RPCs, and privacy-friendly
-- visit counting. Everything here is superadmin-only except record_visit.

-- ---------------------------------------------------------------------------------------------
-- Group requests: the public form now asks only for name, email, group name and an optional note.
-- ---------------------------------------------------------------------------------------------
alter table public.group_creation_requests
  alter column expected_members drop not null,
  alter column purpose drop not null;

-- ---------------------------------------------------------------------------------------------
-- Groups and memberships
-- ---------------------------------------------------------------------------------------------
create type public.group_status as enum ('active', 'suspended', 'archived');
create type public.settlement_mode as enum ('peer_to_peer', 'collector');
create type public.group_role as enum ('moderator', 'member');
create type public.member_status as enum ('invited', 'active', 'inactive');

create table public.groups (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (code ~ '^FS-[A-HJ-NP-Z2-9]{6}$'),
  name            text not null check (length(btrim(name)) between 2 and 60),
  status          public.group_status not null default 'active',
  currency        char(3) not null default 'INR',
  timezone        text not null default 'Asia/Kolkata',
  settlement_mode public.settlement_mode not null default 'peer_to_peer',
  request_id      uuid references public.group_creation_requests,
  created_by      uuid references auth.users,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on public.groups (request_id);
create index on public.groups (created_by);
create index on public.groups (created_at desc);

create table public.group_members (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.groups on delete restrict,
  user_id       uuid references auth.users,
  display_name  text not null check (length(btrim(display_name)) between 1 and 40),
  member_code   text not null check (member_code ~ '^[A-Z0-9-]{3,16}$'),
  role          public.group_role not null default 'member',
  status        public.member_status not null default 'invited',
  contact_email text check (contact_email is null or contact_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (group_id, member_code),
  unique (id, group_id)
);
create index on public.group_members (group_id);
create index on public.group_members (user_id);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
-- Superadmins read everything. Member and moderator policies arrive with member sign-in (M3).
create policy "superadmins read groups" on public.groups
  for select to authenticated using ((select private.is_superadmin()));
create policy "superadmins read members" on public.group_members
  for select to authenticated using ((select private.is_superadmin()));
revoke all on public.groups, public.group_members from anon;
revoke insert, update, delete, truncate on public.groups, public.group_members from authenticated;
grant select on public.groups, public.group_members to authenticated;

-- Notes only administrators can see; never exposed to moderators or members.
create table private.group_admin_notes (
  group_id   uuid primary key references public.groups on delete cascade,
  note       text not null default '' check (length(note) <= 4000),
  updated_by uuid references auth.users,
  updated_at timestamptz not null default now()
);
revoke all on private.group_admin_notes from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Visits: one row per anonymous browser id, page and day. No IP address, no user agent string.
-- ---------------------------------------------------------------------------------------------
create table private.site_visits (
  id            bigint generated always as identity primary key,
  day           date not null default ((now() at time zone 'Asia/Kolkata')::date),
  visitor_id    uuid not null,
  path          text not null,
  referrer_host text,
  device        text not null check (device in ('mobile', 'tablet', 'desktop')),
  created_at    timestamptz not null default now(),
  unique (day, visitor_id, path)
);
create index on private.site_visits (day);
revoke all on private.site_visits from public, anon, authenticated;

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
  -- Staff pages are not counted as visits.
  if clean_path like '/admin%' then
    return;
  end if;
  if host is not null and host !~ '^[a-z0-9.-]{1,100}$' then
    host := null;
  end if;
  -- Hard ceiling so a script can't flood the table.
  if (select count(*) from private.site_visits where day = today) >= 20000 then
    return;
  end if;
  insert into private.site_visits (day, visitor_id, path, referrer_host, device)
  values (today, visitor, clean_path, host, device)
  on conflict (day, visitor_id, path) do nothing;
end;
$$;
revoke all on function public.record_visit(uuid, text, text, text) from public;
grant execute on function public.record_visit(uuid, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Admin console
-- ---------------------------------------------------------------------------------------------
create or replace function private.assert_superadmin()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null or not exists (select 1 from public.platform_roles where user_id = uid and role = 'superadmin') then
    raise exception 'superadmin only' using errcode = '42501';
  end if;
  if exists (select 1 from private.staff_password_state where user_id = uid and must_change) then
    raise exception 'change your password first' using errcode = '42501';
  end if;
  return uid;
end;
$$;
revoke all on function private.assert_superadmin() from public, anon;
grant execute on function private.assert_superadmin() to authenticated;

create or replace function public.admin_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  result jsonb;
begin
  perform private.assert_superadmin();
  select jsonb_build_object(
    'groups_total',      (select count(*) from public.groups),
    'groups_active',     (select count(*) from public.groups where status = 'active'),
    'members_total',     (select count(*) from public.group_members where status <> 'inactive'),
    'requests_pending',  (select count(*) from public.group_creation_requests where status in ('pending', 'needs_info')),
    'requests_total',    (select count(*) from public.group_creation_requests),
    'visitors_today',    (select count(distinct visitor_id) from private.site_visits where day = today),
    'visitors_7d',       (select count(distinct visitor_id) from private.site_visits where day > today - 7),
    'visitors_30d',      (select count(distinct visitor_id) from private.site_visits where day > today - 30),
    'page_views_30d',    (select count(*) from private.site_visits where day > today - 30),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date, 'visitors', coalesce(v.visitors, 0),
                                                   'views', coalesce(v.views, 0)) order by d.day), '[]')
      from generate_series(today - 13, today, interval '1 day') as d(day)
      left join (
        select day, count(distinct visitor_id) as visitors, count(*) as views
        from private.site_visits where day > today - 14 group by day
      ) v on v.day = d.day::date
    ),
    'top_pages', (
      select coalesce(jsonb_agg(jsonb_build_object('path', path, 'views', views) order by views desc), '[]')
      from (select path, count(*) as views from private.site_visits where day > today - 30
            group by path order by views desc limit 6) t
    ),
    'devices', (
      select coalesce(jsonb_agg(jsonb_build_object('device', device, 'visitors', visitors) order by visitors desc), '[]')
      from (select device, count(distinct visitor_id) as visitors from private.site_visits
            where day > today - 30 group by device) t
    ),
    'referrers', (
      select coalesce(jsonb_agg(jsonb_build_object('host', referrer_host, 'visitors', visitors) order by visitors desc), '[]')
      from (select referrer_host, count(distinct visitor_id) as visitors from private.site_visits
            where day > today - 30 and referrer_host is not null
            group by referrer_host order by visitors desc limit 5) t
    ),
    'recent_activity', (
      select coalesce(jsonb_agg(jsonb_build_object('at', occurred_at, 'action', action,
                                                   'entity_type', entity_type, 'after', after) order by occurred_at desc), '[]')
      from (select occurred_at, action, entity_type, after from audit.logs order by occurred_at desc limit 8) t
    )
  ) into result;
  return result;
end;
$$;

create or replace function public.admin_list_groups()
returns table (
  id uuid, code text, name text, status public.group_status, settlement_mode public.settlement_mode,
  created_at timestamptz, member_count bigint, moderator_name text, moderator_email text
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
           (select m.display_name from public.group_members m
             where m.group_id = g.id and m.role = 'moderator' order by m.created_at limit 1),
           (select m.contact_email from public.group_members m
             where m.group_id = g.id and m.role = 'moderator' order by m.created_at limit 1)
    from public.groups g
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
               'contact_email', m.contact_email, 'created_at', m.created_at)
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
  from public.groups g where g.id = target;
  if result is null then
    raise exception 'group not found' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

create or replace function private.new_group_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  candidate text;
begin
  loop
    bytes := extensions.gen_random_bytes(6);
    candidate := 'FS-';
    for i in 0..5 loop
      candidate := candidate || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.groups g where g.code = candidate);
  end loop;
  return candidate;
end;
$$;
revoke all on function private.new_group_code() from public, anon, authenticated;

create or replace function public.admin_create_group(
  group_name text,
  moderator_name text,
  moderator_email text,
  mode public.settlement_mode default 'peer_to_peer',
  from_request uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.assert_superadmin();
  new_group public.groups;
begin
  if length(btrim(coalesce(group_name, ''))) not between 2 and 60 then
    raise exception 'Group names are 2 to 60 characters.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(moderator_name, ''))) not between 1 and 40 then
    raise exception 'Enter the moderator''s name.' using errcode = '22023';
  end if;
  if coalesce(moderator_email, '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter the moderator''s email address.' using errcode = '22023';
  end if;
  if from_request is not null and not exists (
    select 1 from public.group_creation_requests where id = from_request and status in ('pending', 'needs_info', 'approved')
  ) then
    raise exception 'That request is not open.' using errcode = '22023';
  end if;

  insert into public.groups (code, name, settlement_mode, request_id, created_by)
  values (private.new_group_code(), btrim(group_name), mode, from_request, uid)
  returning * into new_group;

  insert into public.group_members (group_id, display_name, member_code, role, status, contact_email)
  values (new_group.id, btrim(moderator_name), 'MOD-01', 'moderator', 'invited', lower(btrim(moderator_email)));

  if from_request is not null then
    update public.group_creation_requests
       set status = 'fulfilled', reviewed_by = uid, reviewed_at = now()
     where id = from_request;
  end if;

  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (uid, 'superadmin', new_group.id, 'group_created', 'group', new_group.id,
          jsonb_build_object('name', new_group.name, 'code', new_group.code, 'moderator', btrim(moderator_name),
                             'from_request', from_request));

  return jsonb_build_object('id', new_group.id, 'code', new_group.code);
end;
$$;

create or replace function public.admin_set_group_status(target uuid, new_status public.group_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.assert_superadmin();
  previous public.group_status;
begin
  select status into previous from public.groups where id = target for update;
  if not found then
    raise exception 'group not found' using errcode = 'P0002';
  end if;
  update public.groups set status = new_status, updated_at = now() where id = target;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, before, after)
  values (uid, 'superadmin', target, 'group_status_changed', 'group', target,
          jsonb_build_object('status', previous), jsonb_build_object('status', new_status));
end;
$$;

create or replace function public.admin_set_group_note(target uuid, note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.assert_superadmin();
begin
  if not exists (select 1 from public.groups where id = target) then
    raise exception 'group not found' using errcode = 'P0002';
  end if;
  insert into private.group_admin_notes (group_id, note, updated_by, updated_at)
  values (target, coalesce(note, ''), uid, now())
  on conflict (group_id) do update set note = excluded.note, updated_by = uid, updated_at = now();
end;
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.admin_dashboard()',
    'public.admin_list_groups()',
    'public.admin_group_detail(uuid)',
    'public.admin_create_group(text, text, text, public.settlement_mode, uuid)',
    'public.admin_set_group_status(uuid, public.group_status)',
    'public.admin_set_group_note(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated', fn);
  end loop;
end $$;

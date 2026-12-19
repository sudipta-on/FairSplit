-- FairSplit: first slice of the platform schema (docs/ARCHITECTURE.md §3.2, §3.7, §9.1).
-- Superadmin role, group creation requests, the email outbox and the audit log.
-- Everything else in §3 lands with milestone M2.

create schema if not exists private;
create schema if not exists audit;
revoke all on schema private from public, anon, authenticated;
revoke all on schema audit from public, anon, authenticated;

create type public.request_status as enum ('pending', 'needs_info', 'approved', 'rejected', 'fulfilled');

-- ---------------------------------------------------------------------------------------------
-- Platform roles
-- ---------------------------------------------------------------------------------------------

create table public.platform_roles (
  user_id    uuid primary key references auth.users on delete cascade,
  role       text not null check (role = 'superadmin'),
  granted_by uuid references auth.users,
  granted_at timestamptz not null default now()
);
alter table public.platform_roles enable row level security;
-- No policies: nobody reads or writes this table through the API. Roles are granted by SQL only.

create or replace function private.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_roles where user_id = (select auth.uid()) and role = 'superadmin'
  );
$$;
revoke all on function private.is_superadmin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_superadmin() to authenticated;

-- Staff accounts created with a temporary password must change it before doing anything else.
-- The initial hash is kept so the server, not the browser, decides when it has really changed.
create table private.staff_password_state (
  user_id               uuid primary key references auth.users on delete cascade,
  initial_password_hash text not null,
  must_change           boolean not null default true,
  changed_at            timestamptz
);
revoke all on private.staff_password_state from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Audit log (append-only)
-- ---------------------------------------------------------------------------------------------

create table audit.logs (
  id            bigint generated always as identity primary key,
  occurred_at   timestamptz not null default now(),
  actor_user_id uuid,
  actor_role    text,
  group_id      uuid,
  action        text not null,
  entity_type   text not null,
  entity_id     uuid,
  before        jsonb,
  after         jsonb,
  reason        text,
  request_id    text
);
create index on audit.logs (occurred_at desc);
revoke all on audit.logs from public, anon, authenticated;

create or replace function audit.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit.logs is append-only';
end;
$$;
create trigger logs_append_only before update or delete on audit.logs
  for each row execute function audit.forbid_change();

-- ---------------------------------------------------------------------------------------------
-- Group creation requests (public form → Edge Function `request-group` → this table)
-- ---------------------------------------------------------------------------------------------

create table public.group_creation_requests (
  id               uuid primary key default gen_random_uuid(),
  full_name        text not null check (length(btrim(full_name)) between 2 and 80),
  email            text not null check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and length(email) <= 254),
  phone            text check (phone is null or phone ~ '^\+?[0-9 -]{7,16}$'),
  group_name       text not null check (length(btrim(group_name)) between 2 and 60),
  expected_members int not null check (expected_members between 2 and 50),
  purpose          text not null check (purpose in ('flat', 'hostel', 'trip', 'other')),
  message          text check (message is null or length(message) <= 1000),
  status           public.request_status not null default 'pending',
  admin_note       text,
  reviewed_by      uuid references auth.users,
  reviewed_at      timestamptz,
  ip_hash          text not null,                -- sha-256 of the client IP + salt; for throttling only
  created_at       timestamptz not null default now()
);
create index on public.group_creation_requests (created_at desc);
create index on public.group_creation_requests (ip_hash, created_at desc);
create index on public.group_creation_requests (reviewed_by);

alter table public.group_creation_requests enable row level security;
-- Inserts happen only in the Edge Function (service role). Superadmins read and review.
create policy "superadmins read requests" on public.group_creation_requests
  for select to authenticated using ((select private.is_superadmin()));

revoke all on public.group_creation_requests from anon, authenticated;
-- Every column except ip_hash, which is for throttling, not for people to look at.
grant select (id, full_name, email, phone, group_name, expected_members, purpose, message, status,
              admin_note, reviewed_by, reviewed_at, created_at)
  on public.group_creation_requests to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Email outbox (§9.1). Service role only.
-- ---------------------------------------------------------------------------------------------

create table public.email_outbox (
  id              uuid primary key default gen_random_uuid(),
  to_email        text not null,                 -- 'owner' = the Apps Script owner's own inbox
  template        text not null,
  data            jsonb not null,
  priority        smallint not null default 3,
  status          text not null default 'queued'
                  check (status in ('queued', 'sending', 'sent', 'failed', 'deferred')),
  attempts        int not null default 0,
  run_after       timestamptz not null default now(),
  last_error      text,
  idempotency_key text not null unique,
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index on public.email_outbox (status, priority, run_after);
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Staff RPCs
-- ---------------------------------------------------------------------------------------------

/** What the signed-in staff member may do, and whether they must change their password first. */
create or replace function public.my_staff_status()
returns table (is_superadmin boolean, must_change_password boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (select 1 from public.platform_roles r where r.user_id = (select auth.uid())),
    coalesce((select s.must_change from private.staff_password_state s
              where s.user_id = (select auth.uid())), false);
$$;
revoke all on function public.my_staff_status() from public, anon;
grant execute on function public.my_staff_status() to authenticated;

/**
 * Called after supabase.auth.updateUser({ password }). Clears the must-change flag only if the
 * stored password hash really differs from the temporary one.
 */
create or replace function public.complete_password_change()
returns boolean
language plpgsql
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
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id)
  values (uid, 'staff', 'password_changed', 'user', uid);
  return true;
end;
$$;
revoke all on function public.complete_password_change() from public, anon;
grant execute on function public.complete_password_change() to authenticated;

/** Superadmin review of a group request. Read-only on everything else. */
create or replace function public.review_group_request(
  request_id uuid,
  new_status public.request_status,
  note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  previous public.group_creation_requests;
begin
  if not (select private.is_superadmin()) then
    raise exception 'superadmin only' using errcode = '42501';
  end if;
  if exists (select 1 from private.staff_password_state where user_id = uid and must_change) then
    raise exception 'change your password first' using errcode = '42501';
  end if;
  select * into previous from public.group_creation_requests where id = request_id for update;
  if not found then
    raise exception 'request not found' using errcode = 'P0002';
  end if;
  update public.group_creation_requests
     set status = new_status, admin_note = note, reviewed_by = uid, reviewed_at = now()
   where id = request_id;
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id, before, after)
  values (uid, 'superadmin', 'group_request_reviewed', 'group_creation_request', request_id,
          jsonb_build_object('status', previous.status),
          jsonb_build_object('status', new_status, 'note', note));
end;
$$;
revoke all on function public.review_group_request(uuid, public.request_status, text) from public, anon;
grant execute on function public.review_group_request(uuid, public.request_status, text) to authenticated;

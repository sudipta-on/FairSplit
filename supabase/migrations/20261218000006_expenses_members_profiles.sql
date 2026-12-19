-- FairSplit: expenses, splits, member accounts, profiles and month archiving.
--
-- Model (deliberately simpler than the full ledger of docs/ARCHITECTURE.md §3.5, which arrives with
-- payments in M5):
--   expenses          current state of each expense (soft-deleted, never hard-deleted)
--   expense_payers    who paid, Σ = amount
--   expense_shares    who owes what, Σ = amount; computed HERE by the same largest-remainder rule as
--                     the TypeScript engine, so the browser only previews and never decides amounts
--   expense_versions  immutable snapshot of every create / edit / delete, with names at that time
--   group_months      months a moderator has closed (archived); closed months are read-only
-- Balance of a member = Σ paid − Σ share over expenses that aren't deleted.
--
-- Every table is reachable only through the security-definer functions below, which check the
-- caller's membership and role in that group on every call.

-- ---------------------------------------------------------------------------------------------
-- Profiles: one per person (name and a preset avatar)
-- ---------------------------------------------------------------------------------------------

create table public.profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  display_name text check (display_name is null or length(btrim(display_name)) between 1 and 40),
  avatar_id    text check (avatar_id is null or avatar_id ~ '^av(0[1-9]|1[0-6])$'),
  updated_at   timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;

-- One account can hold one membership per group.
create unique index group_members_one_account_per_group
  on public.group_members (group_id, user_id) where user_id is not null;

alter table public.groups
  add column default_payer_member_id uuid references public.group_members (id);

-- ---------------------------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------------------------

create table public.group_months (
  group_id  uuid not null references public.groups on delete cascade,
  month     date not null check (extract(day from month) = 1),
  closed_at timestamptz not null default now(),
  closed_by uuid not null references auth.users,
  primary key (group_id, month)
);

create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.groups on delete restrict,
  title         text not null check (length(btrim(title)) between 1 and 80),
  category      text not null check (category in
                  ('food', 'groceries', 'rent', 'utilities', 'travel', 'shopping', 'entertainment', 'other')),
  notes         text check (notes is null or length(notes) <= 500),
  amount_paise  bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  expense_date  date not null,
  month         date generated always as ((date_trunc('month', expense_date::timestamp))::date) stored,
  split_method  text not null check (split_method in ('equal', 'shares', 'percent', 'exact', 'exact_rest')),
  split_spec    jsonb not null,
  version       integer not null default 1,
  created_by    uuid not null references auth.users,
  updated_by    uuid references auth.users,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    uuid references auth.users,
  unique (id, group_id)
);
create index on public.expenses (group_id, month) where deleted_at is null;

create table public.expense_payers (
  expense_id   uuid not null,
  group_id     uuid not null,
  member_id    uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  primary key (expense_id, member_id),
  foreign key (expense_id, group_id) references public.expenses (id, group_id) on delete cascade,
  foreign key (member_id, group_id) references public.group_members (id, group_id)
);
create index on public.expense_payers (group_id, member_id);

create table public.expense_shares (
  expense_id   uuid not null,
  group_id     uuid not null,
  member_id    uuid not null,
  amount_paise bigint not null check (amount_paise >= 0),
  kind         text not null check (kind in ('fixed', 'weighted')),
  weight       numeric(14, 4),
  primary key (expense_id, member_id),
  foreign key (expense_id, group_id) references public.expenses (id, group_id) on delete cascade,
  foreign key (member_id, group_id) references public.group_members (id, group_id)
);
create index on public.expense_shares (group_id, member_id);

create table public.expense_versions (
  expense_id uuid not null,
  group_id   uuid not null,
  version    integer not null,
  action     text not null check (action in ('created', 'edited', 'deleted')),
  snapshot   jsonb not null,
  created_by uuid not null references auth.users,
  created_at timestamptz not null default now(),
  primary key (expense_id, version),
  foreign key (expense_id, group_id) references public.expenses (id, group_id)
);
create trigger expense_versions_append_only
  before update or delete on public.expense_versions
  for each row execute function audit.forbid_change();

alter table public.group_months enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payers enable row level security;
alter table public.expense_shares enable row level security;
alter table public.expense_versions enable row level security;
revoke all on public.group_months, public.expenses, public.expense_payers, public.expense_shares,
  public.expense_versions from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------------------------

/** The caller's membership in a group they may see, or an error. Moderators can be asked for. */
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
  select * into g from public.groups where id = target_group;
  select * into me from public.group_members
   where group_id = target_group and user_id = uid and status <> 'inactive';
  if g.id is null or me.id is null or g.status = 'archived' then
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

create or replace function private.month_is_closed(target_group uuid, day date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.group_months
                  where group_id = target_group and month = date_trunc('month', day::timestamp)::date);
$$;
revoke all on function private.month_is_closed(uuid, date) from public, anon, authenticated;

/** Σ paid − Σ share per member, over expenses that aren't deleted (optionally one month). */
create or replace function private.member_balances(target_group uuid, only_month date default null)
returns table (member_id uuid, paid bigint, share bigint)
language sql
stable
set search_path = ''
as $$
  select m.id,
         coalesce((select sum(p.amount_paise) from public.expense_payers p
                     join public.expenses e on e.id = p.expense_id
                    where p.member_id = m.id and e.deleted_at is null
                      and (only_month is null or e.month = only_month)), 0)::bigint,
         coalesce((select sum(s.amount_paise) from public.expense_shares s
                     join public.expenses e on e.id = s.expense_id
                    where s.member_id = m.id and e.deleted_at is null
                      and (only_month is null or e.month = only_month)), 0)::bigint
    from public.group_members m
   where m.group_id = target_group;
$$;
revoke all on function private.member_balances(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Who is signed in (adds member groups), and invited members become active with their password
-- ---------------------------------------------------------------------------------------------

drop function if exists public.my_staff_status();
create function public.my_staff_status()
returns table (is_superadmin boolean, must_change_password boolean, moderator_groups integer, member_groups integer)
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
        and m.status <> 'inactive' and g.status <> 'archived'),
    (select count(*)::integer from public.group_members m
       join public.groups g on g.id = m.group_id
      where m.user_id = (select auth.uid()) and m.role = 'member'
        and m.status <> 'inactive' and g.status <> 'archived');
$$;
revoke all on function public.my_staff_status() from public, anon;
grant execute on function public.my_staff_status() to authenticated;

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
   where user_id = uid and status = 'invited';
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id)
  values (uid, 'staff', 'password_changed', 'user', uid);
  return true;
end;
$$;
revoke all on function public.complete_password_change() from public, anon;
grant execute on function public.complete_password_change() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------------------------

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
revoke all on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

/** Name and avatar. The name also updates the caller's memberships; old expense versions keep theirs. */
create or replace function public.update_my_profile(new_name text, new_avatar text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  clean text := btrim(coalesce(new_name, ''));
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if length(clean) not between 1 and 40 then
    raise exception 'Names are 1 to 40 characters.' using errcode = '22023';
  end if;
  if new_avatar is not null and new_avatar !~ '^av(0[1-9]|1[0-6])$' then
    raise exception 'Choose one of the avatars shown.' using errcode = '22023';
  end if;
  insert into public.profiles (user_id, display_name, avatar_id, updated_at)
  values (uid, clean, new_avatar, now())
  on conflict (user_id) do update
    set display_name = excluded.display_name, avatar_id = excluded.avatar_id, updated_at = now();
  update public.group_members set display_name = clean, updated_at = now()
   where user_id = uid and display_name <> clean;
  insert into audit.logs (actor_user_id, actor_role, action, entity_type, entity_id, after)
  values (uid, 'user', 'profile_updated', 'user', uid,
          jsonb_build_object('display_name', clean, 'avatar_id', new_avatar));
end;
$$;
revoke all on function public.update_my_profile(text, text) from public, anon;
grant execute on function public.update_my_profile(text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Reading a group
-- ---------------------------------------------------------------------------------------------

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
     where m.user_id = uid and m.status <> 'inactive' and g.status <> 'archived');
end;
$$;
revoke all on function public.my_groups() from public, anon;
grant execute on function public.my_groups() to authenticated;

/** Everything one screen needs: the group, its members, one month's expenses and the balances. */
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
               'settlement_mode', g.settlement_mode, 'default_payer_member_id', g.default_payer_member_id),
    'me', jsonb_build_object('member_id', me.id, 'role', me.role),
    'month', first_day,
    'month_closed', (select jsonb_build_object('closed_at', c.closed_at) from public.group_months c
                      where c.group_id = target_group and c.month = first_day),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'display_name', m.display_name, 'member_code', m.member_code, 'role', m.role,
               'status', m.status, 'avatar_id', p.avatar_id, 'has_account', m.user_id is not null,
               -- Email addresses are for the moderator only.
               'contact_email', case when is_mod then m.contact_email end)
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

/** Every month that has expenses or was closed, newest first. */
create or replace function public.group_history(target_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, false, false);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'month', x.month, 'total', x.total::text, 'count', x.count,
             'closed_at', c.closed_at, 'my_share', x.my_share::text)
           order by x.month desc), '[]')
      from (
        select months.month,
               coalesce(sum(e.amount_paise), 0) as total,
               count(e.id) as count,
               coalesce((select sum(s.amount_paise) from public.expense_shares s
                           join public.expenses e2 on e2.id = s.expense_id
                          where e2.group_id = target_group and e2.month = months.month
                            and e2.deleted_at is null and s.member_id = me.id), 0) as my_share
          from (select distinct month from public.expenses where group_id = target_group and deleted_at is null
                union select month from public.group_months where group_id = target_group) months
          left join public.expenses e
            on e.group_id = target_group and e.month = months.month and e.deleted_at is null
         group by months.month) x
      left join public.group_months c on c.group_id = target_group and c.month = x.month);
end;
$$;
revoke all on function public.group_history(uuid) from public, anon;
grant execute on function public.group_history(uuid) to authenticated;

/** The saved versions of one expense, oldest first. */
create or replace function public.expense_history(target_expense uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  target_group uuid := (select group_id from public.expenses where id = target_expense);
  me public.group_members;
begin
  if target_group is null then
    raise exception 'Expense not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(target_group, false, false);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('version', v.version, 'action', v.action,
             'snapshot', v.snapshot, 'created_at', v.created_at,
             'by', (select m.display_name from public.group_members m
                     where m.group_id = target_group and m.user_id = v.created_by limit 1))
           order by v.version), '[]')
      from public.expense_versions v where v.expense_id = target_expense);
end;
$$;
revoke all on function public.expense_history(uuid) from public, anon;
grant execute on function public.expense_history(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Writing expenses (moderators)
-- ---------------------------------------------------------------------------------------------

/**
 * Splits `total` per the spec and writes the share lines. Same rule as the TypeScript engine
 * (supabase/functions/_shared/allocation): fixed amounts first; the rest divided by weight with the
 * largest-remainder method; leftover paise go to the largest remainders, then member order.
 *   spec = { "mode": "shares" | "percent", "fixed": { member_id: paise }, "weights": { member_id: "1.5" } }
 * Returns the method label.
 */
create or replace function private.write_shares(target_expense uuid, target_group uuid, total bigint, spec jsonb)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  pool_mode text := coalesce(spec->>'mode', 'shares');
  fixed jsonb := coalesce(spec->'fixed', '{}');
  weights jsonb := coalesce(spec->'weights', '{}');
  k text;
  v text;
  fixed_sum bigint := 0;
  remainder bigint;
  weight_sum numeric := 0;
  scale numeric;
  all_ones boolean := true;
  given bigint;
begin
  if jsonb_typeof(fixed) <> 'object' or jsonb_typeof(weights) <> 'object' or pool_mode not in ('shares', 'percent') then
    raise exception 'The split is not valid.' using errcode = '22023';
  end if;
  scale := case when pool_mode = 'percent' then 100 else 10000 end;

  for k, v in select key, value #>> '{}' from jsonb_each(fixed) loop
    if v is null or v !~ '^\d{1,12}$' then
      raise exception 'Exact amounts must be whole paise.' using errcode = '22023';
    end if;
    if weights ? k then
      raise exception 'A person can have an exact amount or a share, not both.' using errcode = '22023';
    end if;
    perform private.assert_participant(target_group, k);
    fixed_sum := fixed_sum + v::bigint;
    insert into public.expense_shares (expense_id, group_id, member_id, amount_paise, kind)
    values (target_expense, target_group, k::uuid, v::bigint, 'fixed');
  end loop;

  if fixed_sum > total then
    raise exception 'The exact amounts add up to more than the total.' using errcode = '22023';
  end if;
  remainder := total - fixed_sum;

  for k, v in select key, value #>> '{}' from jsonb_each(weights) loop
    if v is null or v !~ (case when pool_mode = 'percent' then '^\d{1,3}(\.\d{1,2})?$' else '^\d{1,7}(\.\d{1,4})?$' end)
       or v::numeric <= 0 then
      raise exception 'Each share must be a number above zero.' using errcode = '22023';
    end if;
    perform private.assert_participant(target_group, k);
    weight_sum := weight_sum + v::numeric;
    all_ones := all_ones and v::numeric = 1;
  end loop;

  if weight_sum = 0 then
    if remainder <> 0 then
      raise exception 'The exact amounts must add up to the total.' using errcode = '22023';
    end if;
  else
    if pool_mode = 'percent' and weight_sum <> 100 then
      raise exception 'Percentages must add up to 100.' using errcode = '22023';
    end if;
    -- Integer weights (w × scale), exact quotient and remainder, then hand out the leftover paise.
    with w as (
      select m.id as member_id, (j.value #>> '{}')::numeric as weight,
             ((j.value #>> '{}')::numeric * scale) as wi, m.created_at
        from jsonb_each(weights) j join public.group_members m on m.id = j.key::uuid
    ), q as (
      select w.*, div(remainder::numeric * wi, weight_sum * scale) as base,
             mod(remainder::numeric * wi, weight_sum * scale) as rest
        from w
    ), ranked as (
      select q.*, row_number() over (order by rest desc, created_at, member_id) as rn,
             remainder - sum(base) over () as leftover
        from q
    )
    insert into public.expense_shares (expense_id, group_id, member_id, amount_paise, kind, weight)
    select target_expense, target_group, member_id,
           (base + case when rn <= leftover then 1 else 0 end)::bigint, 'weighted', weight
      from ranked;
  end if;

  select sum(amount_paise) into given from public.expense_shares where expense_id = target_expense;
  if given is distinct from total then
    raise exception 'The split does not add up to the total.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.expense_shares where expense_id = target_expense) then
    raise exception 'Choose at least one person to split with.' using errcode = '22023';
  end if;

  return case
    when fixed = '{}'::jsonb then
      case when pool_mode = 'percent' then 'percent' when all_ones then 'equal' else 'shares' end
    when weight_sum = 0 then 'exact'
    else 'exact_rest'
  end;
end;
$$;
revoke all on function private.write_shares(uuid, uuid, bigint, jsonb) from public, anon, authenticated;

/** The member must belong to the group and not be deactivated. */
create or replace function private.assert_participant(target_group uuid, member text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if member !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or not exists (
    select 1 from public.group_members where id = member::uuid and group_id = target_group and status <> 'inactive'
  ) then
    raise exception 'Someone in this expense is not an active member of the group.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.assert_participant(uuid, text) from public, anon, authenticated;

create or replace function private.expense_snapshot(target_expense uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'title', e.title, 'category', e.category, 'notes', e.notes, 'amount_paise', e.amount_paise::text,
    'expense_date', e.expense_date, 'split_method', e.split_method, 'split_spec', e.split_spec,
    'payers', (select coalesce(jsonb_agg(jsonb_build_object('member_id', p.member_id, 'name', m.display_name,
                 'amount_paise', p.amount_paise::text)), '[]')
                 from public.expense_payers p join public.group_members m on m.id = p.member_id
                where p.expense_id = e.id),
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('member_id', s.member_id, 'name', m.display_name,
                 'amount_paise', s.amount_paise::text, 'kind', s.kind, 'weight', s.weight::text)), '[]')
                 from public.expense_shares s join public.group_members m on m.id = s.member_id
                where s.expense_id = e.id))
  from public.expenses e where e.id = target_expense;
$$;
revoke all on function private.expense_snapshot(uuid) from public, anon, authenticated;

/**
 * Creates (target_expense null) or edits an expense. Edits must name the version they started
 * from, so two moderators can't overwrite each other silently.
 *   payers = [{ "member_id": uuid, "amount_paise": "12345" }, …], Σ = amount
 */
create or replace function public.save_expense(
  target_group uuid,
  target_expense uuid,
  expected_version integer,
  title text,
  category text,
  notes text,
  amount_paise bigint,
  expense_date date,
  split jsonb,
  payers jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  uid uuid := (select auth.uid());
  existing public.expenses;
  expense_id uuid;
  new_version integer;
  method text;
  payer record;
  paid_sum bigint := 0;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if length(btrim(coalesce(title, ''))) not between 1 and 80 then
    raise exception 'Give the expense a name (up to 80 characters).' using errcode = '22023';
  end if;
  if amount_paise is null or amount_paise <= 0 or amount_paise > 100000000 then
    raise exception 'Enter an amount between ₹0.01 and ₹10,00,000.' using errcode = '22023';
  end if;
  if expense_date is null or expense_date < date '2020-01-01' or expense_date > today + 31 then
    raise exception 'Choose a date no more than a month ahead.' using errcode = '22023';
  end if;
  if private.month_is_closed(target_group, expense_date) then
    raise exception 'That month is closed. Reopen it from History to add or change expenses.' using errcode = '22023';
  end if;
  if jsonb_typeof(payers) <> 'array' or jsonb_array_length(payers) = 0 then
    raise exception 'Choose who paid.' using errcode = '22023';
  end if;

  if target_expense is null then
    insert into public.expenses (group_id, title, category, notes, amount_paise, expense_date,
                                 split_method, split_spec, created_by)
    values (target_group, btrim(title), category, nullif(btrim(coalesce(notes, '')), ''), amount_paise,
            expense_date, 'equal', split, uid)
    returning id into expense_id;
    new_version := 1;
  else
    select * into existing from public.expenses
     where id = target_expense and group_id = target_group and deleted_at is null for update;
    if not found then
      raise exception 'That expense no longer exists.' using errcode = 'P0002';
    end if;
    if existing.version <> coalesce(expected_version, -1) then
      raise exception 'Someone else changed this expense. Close it and open it again.' using errcode = '40001';
    end if;
    if private.month_is_closed(target_group, existing.expense_date) then
      raise exception 'That month is closed. Reopen it from History to change its expenses.' using errcode = '22023';
    end if;
    expense_id := existing.id;
    new_version := existing.version + 1;
    delete from public.expense_payers where expense_payers.expense_id = existing.id;
    delete from public.expense_shares where expense_shares.expense_id = existing.id;
    update public.expenses
       set title = btrim(save_expense.title), category = save_expense.category,
           notes = nullif(btrim(coalesce(save_expense.notes, '')), ''),
           amount_paise = save_expense.amount_paise, expense_date = save_expense.expense_date,
           split_spec = split, version = new_version, updated_by = uid, updated_at = now()
     where id = existing.id;
  end if;

  for payer in select value->>'member_id' as member, value->>'amount_paise' as amount
                 from jsonb_array_elements(payers) loop
    if payer.amount is null or payer.amount !~ '^\d{1,12}$' or payer.amount::bigint <= 0 then
      raise exception 'Each amount paid must be above zero.' using errcode = '22023';
    end if;
    perform private.assert_participant(target_group, payer.member);
    insert into public.expense_payers (expense_id, group_id, member_id, amount_paise)
    values (expense_id, target_group, payer.member::uuid, payer.amount::bigint);
    paid_sum := paid_sum + payer.amount::bigint;
  end loop;
  if paid_sum <> amount_paise then
    raise exception 'The amounts paid must add up to the total.' using errcode = '22023';
  end if;

  method := private.write_shares(expense_id, target_group, amount_paise, split);
  update public.expenses set split_method = method where id = expense_id;

  insert into public.expense_versions (expense_id, group_id, version, action, snapshot, created_by)
  values (expense_id, target_group, new_version,
          case when new_version = 1 then 'created' else 'edited' end,
          private.expense_snapshot(expense_id), uid);
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (uid, 'moderator', target_group,
          case when new_version = 1 then 'expense_created' else 'expense_edited' end,
          'expense', expense_id, jsonb_build_object('title', btrim(title), 'amount_paise', amount_paise));

  return jsonb_build_object('id', expense_id, 'version', new_version);
end;
$$;
revoke all on function public.save_expense(uuid, uuid, integer, text, text, text, bigint, date, jsonb, jsonb) from public, anon;
grant execute on function public.save_expense(uuid, uuid, integer, text, text, text, bigint, date, jsonb, jsonb) to authenticated;

create or replace function public.delete_expense(target_expense uuid, expected_version integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  existing public.expenses;
  me public.group_members;
  uid uuid := (select auth.uid());
begin
  select * into existing from public.expenses where id = target_expense and deleted_at is null for update;
  if not found then
    raise exception 'That expense no longer exists.' using errcode = 'P0002';
  end if;
  me := private.require_member(existing.group_id, true, true);
  if existing.version <> coalesce(expected_version, -1) then
    raise exception 'Someone else changed this expense. Close it and open it again.' using errcode = '40001';
  end if;
  if private.month_is_closed(existing.group_id, existing.expense_date) then
    raise exception 'That month is closed. Reopen it from History to delete its expenses.' using errcode = '22023';
  end if;
  update public.expenses
     set deleted_at = now(), deleted_by = uid, version = existing.version + 1
   where id = existing.id;
  insert into public.expense_versions (expense_id, group_id, version, action, snapshot, created_by)
  values (existing.id, existing.group_id, existing.version + 1, 'deleted', private.expense_snapshot(existing.id), uid);
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, before)
  values (uid, 'moderator', existing.group_id, 'expense_deleted', 'expense', existing.id,
          jsonb_build_object('title', existing.title, 'amount_paise', existing.amount_paise));
end;
$$;
revoke all on function public.delete_expense(uuid, integer) from public, anon;
grant execute on function public.delete_expense(uuid, integer) to authenticated;

/** Closes (archives) or reopens a month. Closed months are read-only. */
create or replace function public.set_month_closed(target_group uuid, target_month date, closed boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  first_day date := date_trunc('month', target_month::timestamp)::date;
begin
  if closed then
    insert into public.group_months (group_id, month, closed_by)
    values (target_group, first_day, (select auth.uid())) on conflict do nothing;
  else
    delete from public.group_months where group_id = target_group and group_months.month = first_day;
  end if;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, after)
  values ((select auth.uid()), 'moderator', target_group,
          case when closed then 'month_closed' else 'month_reopened' end, 'group',
          jsonb_build_object('month', first_day));
end;
$$;
revoke all on function public.set_month_closed(uuid, date, boolean) from public, anon;
grant execute on function public.set_month_closed(uuid, date, boolean) to authenticated;

create or replace function public.set_default_payer(target_group uuid, payer uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
begin
  if payer is not null then
    perform private.assert_participant(target_group, payer::text);
  end if;
  update public.groups set default_payer_member_id = payer, updated_at = now() where id = target_group;
end;
$$;
revoke all on function public.set_default_payer(uuid, uuid) from public, anon;
grant execute on function public.set_default_payer(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Members (moderators)
-- ---------------------------------------------------------------------------------------------

/** Adds a member. With an email, the group-actions Edge Function then creates their sign-in. */
create or replace function public.moderator_add_member(target_group uuid, member_name text, member_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  clean_name text := btrim(coalesce(member_name, ''));
  clean_email text := nullif(lower(btrim(coalesce(member_email, ''))), '');
  next_number integer;
  created public.group_members;
begin
  if length(clean_name) not between 1 and 40 then
    raise exception 'Enter a name of up to 40 characters.' using errcode = '22023';
  end if;
  if clean_email is not null and clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter a valid email address, or leave it empty.' using errcode = '22023';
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
  insert into public.group_members (group_id, display_name, member_code, role, status, contact_email)
  values (target_group, clean_name, 'M-' || lpad(next_number::text, 2, '0'), 'member',
          case when clean_email is null then 'active' else 'invited' end::public.member_status, clean_email)
  returning * into created;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values ((select auth.uid()), 'moderator', target_group, 'member_added', 'group_member', created.id,
          jsonb_build_object('name', clean_name, 'with_email', clean_email is not null));
  return jsonb_build_object('id', created.id, 'invite', clean_email is not null);
end;
$$;
revoke all on function public.moderator_add_member(uuid, text, text) from public, anon;
grant execute on function public.moderator_add_member(uuid, text, text) to authenticated;

/**
 * Renames a member, adds an email to someone without a sign-in, or (de)activates them.
 * Deactivating needs a zero balance, so nobody leaves owing or being owed.
 */
create or replace function public.moderator_update_member(
  target_member uuid, new_name text, new_email text, active boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  me public.group_members;
  clean_name text := btrim(coalesce(new_name, ''));
  clean_email text := nullif(lower(btrim(coalesce(new_email, ''))), '');
  balance bigint;
  invite boolean := false;
begin
  select * into m from public.group_members where id = target_member for update;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(m.group_id, true, true);
  if length(clean_name) not between 1 and 40 then
    raise exception 'Enter a name of up to 40 characters.' using errcode = '22023';
  end if;
  if m.role = 'moderator' and not active then
    raise exception 'The moderator can''t be deactivated here. Ask the administrator.' using errcode = '22023';
  end if;
  if not active and m.status <> 'inactive' then
    select paid - share into balance from private.member_balances(m.group_id) where member_id = m.id;
    if coalesce(balance, 0) <> 0 then
      raise exception 'Settle this member''s balance before deactivating them.' using errcode = '22023';
    end if;
  end if;
  if clean_email is distinct from lower(m.contact_email) then
    if m.user_id is not null then
      raise exception 'This member already signs in, so their email can''t be changed here.' using errcode = '22023';
    end if;
    if clean_email is not null and clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      raise exception 'Enter a valid email address, or leave it empty.' using errcode = '22023';
    end if;
    if clean_email is not null and exists (select 1 from public.group_members where group_id = m.group_id
         and id <> m.id and lower(contact_email) = clean_email) then
      raise exception 'Someone in this group already uses that email.' using errcode = '23505';
    end if;
    invite := clean_email is not null;
  end if;
  update public.group_members
     set display_name = clean_name,
         contact_email = case when m.user_id is null then clean_email else contact_email end,
         status = case
           when not active then 'inactive'
           when m.user_id is not null then case when m.status = 'inactive' then 'active' else m.status::text end
           when clean_email is null then 'active'
           else 'invited'
         end::public.member_status,
         updated_at = now()
   where id = m.id;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values ((select auth.uid()), 'moderator', m.group_id, 'member_updated', 'group_member', m.id,
          jsonb_build_object('name', clean_name, 'active', active));
  return jsonb_build_object('invite', invite);
end;
$$;
revoke all on function public.moderator_update_member(uuid, text, text, boolean) from public, anon;
grant execute on function public.moderator_update_member(uuid, text, text, boolean) to authenticated;

/** For the Edge Function: checks the caller moderates this member's group and returns who to invite. */
create or replace function public.moderator_invite_target(target_member uuid)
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
  if m.role <> 'member' or m.contact_email is null or m.status = 'inactive' then
    raise exception 'Add an email address for this member first.' using errcode = '22023';
  end if;
  return jsonb_build_object('member_id', m.id, 'email', m.contact_email, 'name', m.display_name);
end;
$$;
revoke all on function public.moderator_invite_target(uuid) from public, anon;
grant execute on function public.moderator_invite_target(uuid) to authenticated;

/** Service role: links a member row to an account and queues their invite email. */
create or replace function public.service_link_member(target_member uuid, member_user uuid, new_account boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  g public.groups;
  wants_password boolean;
begin
  select * into m from public.group_members where id = target_member for update;
  if not found or m.role <> 'member' or m.contact_email is null then
    raise exception 'member not invitable' using errcode = 'P0002';
  end if;
  select * into g from public.groups where id = m.group_id;
  if exists (select 1 from public.group_members where group_id = m.group_id and user_id = member_user and id <> m.id) then
    raise exception 'That account is already in this group.' using errcode = '23505';
  end if;
  if new_account then
    insert into private.staff_password_state (user_id, initial_password_hash, must_change)
    select id, coalesce(encrypted_password, ''), true from auth.users where id = member_user
    on conflict (user_id) do nothing;
  end if;
  wants_password := not exists (select 1 from public.platform_roles where user_id = member_user)
    and exists (select 1 from private.staff_password_state where user_id = member_user and must_change);
  update public.group_members
     set user_id = member_user,
         status = case when wants_password then 'invited'::public.member_status else 'active'::public.member_status end,
         updated_at = now()
   where id = m.id;
  perform private.enqueue_email(
    m.contact_email, 'member_invite',
    jsonb_build_object('memberId', m.id, 'groupName', g.name, 'groupCode', g.code,
                       'memberName', m.display_name, 'userId', member_user, 'includePassword', wants_password,
                       'moderatorName', (select display_name from public.group_members
                                          where group_id = g.id and role = 'moderator' order by created_at limit 1)),
    'member_invite:' || m.id || ':' || extract(epoch from clock_timestamp())::bigint,
    1::smallint);
  insert into audit.logs (actor_role, group_id, action, entity_type, entity_id, after)
  values ('system', g.id, 'member_invited', 'group_member', m.id, jsonb_build_object('new_account', new_account));
end;
$$;
revoke all on function public.service_link_member(uuid, uuid, boolean) from public, anon, authenticated;

-- Only the newest unsent invite per person goes out (each one sets a new temporary password).
create or replace function private.supersede_old_invites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.template = 'moderator_invite' then
    update public.email_outbox
       set attempts = 5, status = 'failed', last_error = 'superseded by a newer invite'
     where template = 'moderator_invite' and id <> new.id and status <> 'sent'
       and data->>'groupId' = new.data->>'groupId';
  elsif new.template = 'member_invite' then
    update public.email_outbox
       set attempts = 5, status = 'failed', last_error = 'superseded by a newer invite'
     where template = 'member_invite' and id <> new.id and status <> 'sent'
       and data->>'memberId' = new.data->>'memberId';
  end if;
  return new;
end;
$$;

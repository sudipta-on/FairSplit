-- Google Sheets backup and restore (docs/ARCHITECTURE.md, "Sheet backup").
--
-- A moderator links one Google Sheet to their group. The sheet-sync Edge Function writes the group's
-- data into it (on demand, and every Sunday and Wednesday from the Apps Script trigger) and can read it
-- back to restore. The Apps Script runs as the relay owner's Google account, so no Google keys are kept
-- anywhere; the moderator shares the sheet with that account.
--
-- Restore goes through restore_group_backup, which runs as the moderator, checks every row, takes a
-- safety copy first and keeps the expense history (a new version for each changed expense). It never
-- touches roles, sign-ins, contacts, the collector or the UPI ID.

-- ---------------------------------------------------------------------------------------------------
-- Tables (private: reached only through the functions below)

create table private.group_sheet_links (
  group_id uuid primary key references public.groups(id) on delete cascade,
  sheet_id text not null unique check (sheet_id ~ '^[A-Za-z0-9_-]{25,100}$'),
  linked_by uuid not null references auth.users(id),
  linked_at timestamptz not null default now(),
  last_backup_at timestamptz,
  last_backup_ok boolean,
  last_backup_message text check (char_length(last_backup_message) <= 300),
  last_backup_kind text check (last_backup_kind in ('manual', 'scheduled')),
  last_restore_at timestamptz,
  last_restore_by uuid references auth.users(id),
  last_restore_summary jsonb
);

create table private.group_restore_snapshots (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  taken_at timestamptz not null default now(),
  taken_by uuid references auth.users(id),
  data jsonb not null
);
create index group_restore_snapshots_group_idx on private.group_restore_snapshots (group_id, taken_at desc);

create table private.sheet_sync_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  groups_total integer not null default 0,
  groups_ok integer not null default 0,
  groups_failed integer not null default 0
);

revoke all on private.group_sheet_links, private.group_restore_snapshots, private.sheet_sync_runs
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Helpers

/** The spreadsheet ID from a docs.google.com/spreadsheets/d/<id>/… link, or a bare ID. */
create or replace function private.parse_sheet_id(raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(substring(btrim(coalesce(raw, '')) from '/spreadsheets/d/([A-Za-z0-9_-]{25,100})'),
                  substring(btrim(coalesce(raw, '')) from '^([A-Za-z0-9_-]{25,100})$'));
$$;

/** A ratio as people write it: 1, 1.5, 33.33 (never 1.0000). */
create or replace function private.ratio_text(value numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when value is null then null
    when value = trunc(value) then trunc(value)::text
    else rtrim(value::text, '0')
  end;
$$;

/** Like assert_participant, but restore may also name members who have since left. */
create or replace function private.assert_participant(target_group uuid, member text, any_status boolean)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if member is null
     or member !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (
       select 1 from public.group_members
        where id = member::uuid and group_id = target_group and (any_status or status <> 'inactive')) then
    raise exception 'Someone in this expense is not a member of the group.' using errcode = '22023';
  end if;
end;
$$;

-- write_shares gains an any_status flag for restore; the 4-argument form keeps its behaviour.
create or replace function private.write_shares(target_expense uuid, target_group uuid, total bigint, spec jsonb,
                                                any_status boolean)
returns text
language plpgsql
set search_path = ''
as $function$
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
    perform private.assert_participant(target_group, k, any_status);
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
    perform private.assert_participant(target_group, k, any_status);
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
$function$;

create or replace function private.write_shares(target_expense uuid, target_group uuid, total bigint, spec jsonb)
returns text
language sql
set search_path = ''
as $$
  select private.write_shares(target_expense, target_group, total, spec, false);
$$;

/** What an expense says, independent of row order: restore uses it to skip unchanged expenses. */
create or replace function private.expense_fingerprint(target_expense uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    't', e.title, 'c', e.category, 'n', e.notes, 'a', e.amount_paise, 'd', e.expense_date,
    'm', e.split_method, 'mode', coalesce(e.split_spec->>'mode', 'shares'),
    'p', (select jsonb_agg(jsonb_build_array(p.member_id, p.amount_paise) order by p.member_id)
            from public.expense_payers p where p.expense_id = e.id),
    's', (select jsonb_agg(jsonb_build_array(s.member_id, s.amount_paise, s.kind, s.weight) order by s.member_id)
            from public.expense_shares s where s.expense_id = e.id))
  from public.expenses e where e.id = target_expense;
$$;

/**
 * Everything a backup holds, as plain JSON (paise as text). Settings, contacts, sign-ins and the
 * collector's UPI ID are left out on purpose.
 */
create or replace function private.group_export(target_group uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'format', 1,
    'exported_at', now(),
    'group', jsonb_build_object('id', g.id, 'code', g.code, 'name', g.name),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', m.id, 'name', m.display_name, 'code', m.member_code, 'role', m.role,
               'status', m.status, 'default_share', private.ratio_text(m.default_share))
             order by m.created_at, m.id), '[]')
        from public.group_members m where m.group_id = g.id),
    'expenses', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'expense_date', e.expense_date, 'title', e.title, 'category', e.category,
               'notes', e.notes, 'amount_paise', e.amount_paise::text, 'split_method', e.split_method,
               'mode', coalesce(e.split_spec->>'mode', 'shares'),
               'payers', (
                 select coalesce(jsonb_agg(jsonb_build_object('member_id', p.member_id,
                                                              'amount_paise', p.amount_paise::text)
                                 order by m.created_at, p.member_id), '[]')
                   from public.expense_payers p join public.group_members m on m.id = p.member_id
                  where p.expense_id = e.id),
               'shares', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'member_id', s.member_id, 'amount_paise', s.amount_paise::text,
                          'kind', case when s.kind = 'fixed' then 'fixed' else 'ratio' end,
                          'ratio', private.ratio_text(s.weight))
                        order by m.created_at, s.member_id), '[]')
                   from public.expense_shares s join public.group_members m on m.id = s.member_id
                  where s.expense_id = e.id))
             order by e.expense_date, e.created_at, e.id), '[]')
        from public.expenses e where e.group_id = g.id and e.deleted_at is null),
    'payments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', s.id, 'paid_on', s.paid_on, 'month', to_char(s.month, 'YYYY-MM'),
               'from_member_id', s.from_member_id, 'to_member_id', s.to_member_id,
               'amount_paise', s.amount_paise::text, 'method', s.method, 'reference', s.reference,
               'note', s.note, 'voided', s.voided_at is not null, 'void_reason', s.void_reason)
             order by s.paid_on, s.created_at, s.id), '[]')
        from public.settlements s where s.group_id = g.id),
    'closed_months', (
      select coalesce(jsonb_agg(to_char(gm.month, 'YYYY-MM') order by gm.month), '[]')
        from public.group_months gm where gm.group_id = g.id))
  from public.groups g where g.id = target_group;
$$;

revoke all on function private.parse_sheet_id(text), private.ratio_text(numeric),
  private.assert_participant(uuid, text, boolean),
  private.write_shares(uuid, uuid, bigint, jsonb, boolean), private.expense_fingerprint(uuid),
  private.group_export(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Moderator functions

/** The group's sheet link and what the last backup, restore and automatic run did. */
create or replace function public.group_sheet_status(target_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, false);
  link private.group_sheet_links;
begin
  select * into link from private.group_sheet_links where group_id = target_group;
  return jsonb_build_object(
    'linked', link.group_id is not null,
    'sheet_id', link.sheet_id,
    'linked_at', link.linked_at,
    'last_backup_at', link.last_backup_at,
    'last_backup_ok', link.last_backup_ok,
    'last_backup_message', link.last_backup_message,
    'last_backup_kind', link.last_backup_kind,
    'last_restore_at', link.last_restore_at,
    'last_restore_by', (select m.display_name from public.group_members m
                         where m.group_id = target_group and m.user_id = link.last_restore_by limit 1),
    'last_restore_summary', link.last_restore_summary,
    'last_auto_run_at', (select max(ran_at) from private.sheet_sync_runs));
end;
$$;

/** Links (or changes) the group's sheet. The Edge Function checks the sheet can be opened first. */
create or replace function public.set_group_sheet(target_group uuid, sheet text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  uid uuid := (select auth.uid());
  parsed text := private.parse_sheet_id(sheet);
begin
  if parsed is null then
    raise exception 'Paste the link of a Google Sheet (it looks like docs.google.com/spreadsheets/d/…).'
      using errcode = '22023';
  end if;
  if exists (select 1 from private.group_sheet_links where sheet_id = parsed and group_id <> target_group) then
    raise exception 'That sheet is already linked to another group. Use a new sheet for each group.'
      using errcode = '22023';
  end if;
  insert into private.group_sheet_links (group_id, sheet_id, linked_by)
  values (target_group, parsed, uid)
  on conflict (group_id) do update
    set sheet_id = excluded.sheet_id, linked_by = excluded.linked_by, linked_at = now(),
        last_backup_at = null, last_backup_ok = null, last_backup_message = null, last_backup_kind = null
    where private.group_sheet_links.sheet_id <> excluded.sheet_id;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (uid, 'moderator', target_group, 'sheet_linked', 'group', target_group, jsonb_build_object('sheet_id', parsed));
  return parsed;
end;
$$;

create or replace function public.clear_group_sheet(target_group uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
begin
  delete from private.group_sheet_links where group_id = target_group;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id)
  values ((select auth.uid()), 'moderator', target_group, 'sheet_unlinked', 'group', target_group);
end;
$$;

/** The data for "Back up now", with the linked sheet. Read-only, so it works for suspended groups too. */
create or replace function public.group_backup_data(target_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, false);
  sheet text;
begin
  select sheet_id into sheet from private.group_sheet_links where group_id = target_group;
  if sheet is null then
    raise exception 'Link a Google Sheet first.' using errcode = '22023';
  end if;
  return jsonb_build_object('sheet_id', sheet, 'backup', private.group_export(target_group));
end;
$$;

/**
 * Replaces the group's expenses, payments and closed months with a backup (read from its sheet).
 * Checks everything first; any problem stops the whole restore and changes nothing.
 */
create or replace function public.restore_group_backup(target_group uuid, backup jsonb, confirm_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  uid uuid := (select auth.uid());
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  today date := (now() at time zone 'Asia/Kolkata')::date;
  g public.groups;
  item jsonb;
  sub jsonb;
  label text;
  eid uuid;
  sid uuid;
  existing public.expenses;
  old_payment public.settlements;
  is_new boolean;
  before_fp jsonb;
  amount bigint;
  paid_sum bigint;
  fixed jsonb;
  weights jsonb;
  pool text;
  new_method text;
  day date;
  pay_month date;
  from_id uuid;
  to_id uuid;
  voided boolean;
  share_text text;
  new_name text;
  new_code text;
  sheet_expenses uuid[] := '{}';
  sheet_payments uuid[] := '{}';
  sheet_months date[] := '{}';
  members_added integer := 0;
  expenses_added integer := 0;
  expenses_changed integer := 0;
  expenses_removed integer := 0;
  payments_added integer := 0;
  payments_changed integer := 0;
  payments_voided integer := 0;
  months_opened integer := 0;
  months_closed integer := 0;
  summary jsonb;
begin
  select * into g from public.groups where id = target_group;
  if upper(btrim(coalesce(confirm_code, ''))) <> upper(g.code) then
    raise exception 'Type the group code exactly to confirm the restore.' using errcode = '22023';
  end if;
  if jsonb_typeof(backup) <> 'object' or backup->>'format' is distinct from '1' then
    raise exception 'This sheet is not a FairSplit backup.' using errcode = '22023';
  end if;
  if backup #>> '{group,id}' is distinct from target_group::text then
    raise exception 'This sheet is a backup of a different group.' using errcode = '22023';
  end if;
  if jsonb_typeof(backup->'members') is distinct from 'array'
     or jsonb_typeof(backup->'expenses') is distinct from 'array'
     or jsonb_typeof(backup->'payments') is distinct from 'array'
     or jsonb_typeof(backup->'closed_months') is distinct from 'array' then
    raise exception 'The backup is missing a tab. Back up again, then restore.' using errcode = '22023';
  end if;

  -- A safety copy of how things are now (the last five are kept).
  insert into private.group_restore_snapshots (group_id, taken_by, data)
  values (target_group, uid, private.group_export(target_group));
  delete from private.group_restore_snapshots
   where group_id = target_group
     and id not in (select id from private.group_restore_snapshots
                     where group_id = target_group order by taken_at desc, id desc limit 5);

  -- Members: add the ones that are missing; for the others only the default share is taken.
  for item in select value from jsonb_array_elements(backup->'members') loop
    if coalesce(item->>'id', '') !~ uuid_re then
      raise exception 'A row in Members has no valid Member ID.' using errcode = '22023';
    end if;
    share_text := btrim(coalesce(item->>'default_share', ''));
    if share_text <> '' and (share_text !~ '^\d{1,3}(\.\d{1,2})?$' or share_text::numeric <= 0
                             or share_text::numeric > 100) then
      raise exception 'Default share for % must be a number from 0.01 to 100.', coalesce(item->>'name', 'a member')
        using errcode = '22023';
    end if;
    if exists (select 1 from public.group_members where id = (item->>'id')::uuid) then
      if not exists (select 1 from public.group_members
                      where id = (item->>'id')::uuid and group_id = target_group) then
        raise exception 'A member in the sheet belongs to another group.' using errcode = '22023';
      end if;
      if share_text <> '' then
        update public.group_members set default_share = share_text::numeric, updated_at = now()
         where id = (item->>'id')::uuid and default_share <> share_text::numeric;
      end if;
    else
      new_name := btrim(coalesce(item->>'name', ''));
      new_code := upper(btrim(coalesce(item->>'code', '')));
      if length(new_name) not between 1 and 40 then
        raise exception 'Each new member needs a name (up to 40 characters).' using errcode = '22023';
      end if;
      if new_code !~ '^[A-Z0-9-]{3,16}$' then
        raise exception 'Member code for % must be 3–16 letters, digits or dashes.', new_name using errcode = '22023';
      end if;
      if exists (select 1 from public.group_members where group_id = target_group and member_code = new_code) then
        raise exception 'Member code % is already used in this group.', new_code using errcode = '22023';
      end if;
      insert into public.group_members (id, group_id, display_name, member_code, role, status, default_share)
      values ((item->>'id')::uuid, target_group, new_name, new_code, 'member', 'active',
              coalesce(nullif(share_text, '')::numeric, 1));
      members_added := members_added + 1;
    end if;
  end loop;

  -- Expenses: add or update each one in the sheet; remove the ones the sheet no longer has.
  for item in select value from jsonb_array_elements(backup->'expenses') loop
    label := coalesce(nullif(btrim(item->>'title'), ''), 'An expense');
    if coalesce(item->>'id', '') !~ uuid_re then
      raise exception '"%" has no valid Expense ID.', label using errcode = '22023';
    end if;
    eid := (item->>'id')::uuid;
    if eid = any (sheet_expenses) then
      raise exception '"%" appears twice in Expenses.', label using errcode = '22023';
    end if;
    sheet_expenses := sheet_expenses || eid;

    if length(btrim(coalesce(item->>'title', ''))) not between 1 and 80 then
      raise exception 'Every expense needs a name (up to 80 characters).' using errcode = '22023';
    end if;
    if coalesce(item->>'category', '') not in ('food', 'groceries', 'rent', 'utilities', 'travel', 'shopping',
                                               'entertainment', 'other') then
      raise exception '"%" has an unknown category.', label using errcode = '22023';
    end if;
    if length(coalesce(item->>'notes', '')) > 500 then
      raise exception 'Notes for "%" are longer than 500 characters.', label using errcode = '22023';
    end if;
    if coalesce(item->>'amount_paise', '') !~ '^\d{1,12}$' or (item->>'amount_paise')::bigint not between 1 and 100000000 then
      raise exception 'The amount of "%" must be between ₹0.01 and ₹10,00,000.', label using errcode = '22023';
    end if;
    amount := (item->>'amount_paise')::bigint;
    if coalesce(item->>'expense_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'The date of "%" must look like 2026-12-31.', label using errcode = '22023';
    end if;
    begin
      day := (item->>'expense_date')::date;
    exception when others then
      raise exception 'The date of "%" is not a real date.', label using errcode = '22023';
    end;
    if day < date '2020-01-01' or day > today + 31 then
      raise exception 'The date of "%" must be from 2020 to a month from now.', label using errcode = '22023';
    end if;
    pool := coalesce(nullif(item->>'mode', ''), 'shares');
    if pool not in ('shares', 'percent') then
      raise exception '"%" has an unknown split mode.', label using errcode = '22023';
    end if;
    if jsonb_typeof(item->'payers') is distinct from 'array' or jsonb_array_length(item->'payers') = 0 then
      raise exception '"%" has nobody under Paid by.', label using errcode = '22023';
    end if;
    if jsonb_typeof(item->'shares') is distinct from 'array' or jsonb_array_length(item->'shares') = 0 then
      raise exception '"%" has nobody under Shares.', label using errcode = '22023';
    end if;

    select * into existing from public.expenses where id = eid for update;
    is_new := not found;
    if not is_new and existing.group_id <> target_group then
      raise exception '"%" belongs to another group.', label using errcode = '22023';
    end if;

    if is_new then
      insert into public.expenses (id, group_id, title, category, notes, amount_paise, expense_date,
                                   split_method, split_spec, created_by)
      values (eid, target_group, btrim(item->>'title'), item->>'category', nullif(btrim(coalesce(item->>'notes', '')), ''),
              amount, day, 'equal', '{}', uid);
    else
      before_fp := case when existing.deleted_at is null then private.expense_fingerprint(eid) end;
      delete from public.expense_payers where expense_id = eid;
      delete from public.expense_shares where expense_id = eid;
      update public.expenses
         set title = btrim(item->>'title'), category = item->>'category',
             notes = nullif(btrim(coalesce(item->>'notes', '')), ''), amount_paise = amount, expense_date = day
       where id = eid;
    end if;

    paid_sum := 0;
    for sub in select value from jsonb_array_elements(item->'payers') loop
      begin
        perform private.assert_participant(target_group, sub->>'member_id', true);
      exception when sqlstate '22023' then
        raise exception 'Someone under Paid by for "%" is not a member of the group.', label using errcode = '22023';
      end;
      if coalesce(sub->>'amount_paise', '') !~ '^\d{1,12}$' or (sub->>'amount_paise')::bigint <= 0 then
        raise exception 'Each amount under Paid by for "%" must be above zero.', label using errcode = '22023';
      end if;
      if exists (select 1 from public.expense_payers
                  where expense_id = eid and member_id = (sub->>'member_id')::uuid) then
        raise exception '"%" lists the same person twice under Paid by.', label using errcode = '22023';
      end if;
      insert into public.expense_payers (expense_id, group_id, member_id, amount_paise)
      values (eid, target_group, (sub->>'member_id')::uuid, (sub->>'amount_paise')::bigint);
      paid_sum := paid_sum + (sub->>'amount_paise')::bigint;
    end loop;
    if paid_sum <> amount then
      raise exception 'Paid by for "%" adds up to a different amount than the expense.', label using errcode = '22023';
    end if;

    -- The split is rebuilt from the Shares rows (fixed amounts and ratios) and recalculated exactly as
    -- the app does it, so the shares always add up to the total.
    fixed := '{}';
    weights := '{}';
    for sub in select value from jsonb_array_elements(item->'shares') loop
      if coalesce(sub->>'member_id', '') !~ uuid_re then
        raise exception 'A row in Shares for "%" has no valid Member ID.', label using errcode = '22023';
      end if;
      if fixed ? (sub->>'member_id') or weights ? (sub->>'member_id') then
        raise exception '"%" lists the same person twice under Shares.', label using errcode = '22023';
      end if;
      if sub->>'kind' = 'fixed' then
        fixed := fixed || jsonb_build_object(sub->>'member_id', sub->>'amount_paise');
      elsif sub->>'kind' = 'ratio' then
        weights := weights || jsonb_build_object(sub->>'member_id', sub->>'ratio');
      else
        raise exception 'Each share of "%" must be Fixed or Ratio.', label using errcode = '22023';
      end if;
    end loop;
    begin
      new_method := private.write_shares(eid, target_group, amount,
                                     jsonb_build_object('mode', pool, 'fixed', fixed, 'weights', weights), true);
    exception when sqlstate '22023' then
      raise exception '"%": %', label, sqlerrm using errcode = '22023';
    end;
    update public.expenses
       set split_method = new_method, split_spec = jsonb_build_object('mode', pool, 'fixed', fixed, 'weights', weights)
     where id = eid;

    if is_new then
      insert into public.expense_versions (expense_id, group_id, version, action, snapshot, created_by)
      values (eid, target_group, 1, 'created', private.expense_snapshot(eid), uid);
      expenses_added := expenses_added + 1;
    elsif existing.deleted_at is not null or before_fp is distinct from private.expense_fingerprint(eid) then
      update public.expenses
         set version = existing.version + 1, updated_by = uid, updated_at = now(), deleted_at = null, deleted_by = null
       where id = eid;
      insert into public.expense_versions (expense_id, group_id, version, action, snapshot, created_by)
      values (eid, target_group, existing.version + 1, 'edited', private.expense_snapshot(eid), uid);
      expenses_changed := expenses_changed + 1;
    end if;
  end loop;

  for existing in
    select * from public.expenses
     where group_id = target_group and deleted_at is null and not (id = any (sheet_expenses))
     for update
  loop
    update public.expenses set deleted_at = now(), deleted_by = uid, version = existing.version + 1
     where id = existing.id;
    insert into public.expense_versions (expense_id, group_id, version, action, snapshot, created_by)
    values (existing.id, target_group, existing.version + 1, 'deleted', private.expense_snapshot(existing.id), uid);
    expenses_removed := expenses_removed + 1;
  end loop;

  -- Payments: add or update each one; void the ones the sheet no longer has (never deleted).
  for item in select value from jsonb_array_elements(backup->'payments') loop
    if coalesce(item->>'id', '') !~ uuid_re then
      raise exception 'A row in Payments has no valid Payment ID.' using errcode = '22023';
    end if;
    sid := (item->>'id')::uuid;
    if sid = any (sheet_payments) then
      raise exception 'A payment appears twice in Payments.' using errcode = '22023';
    end if;
    sheet_payments := sheet_payments || sid;
    begin
      perform private.assert_participant(target_group, item->>'from_member_id', true);
      perform private.assert_participant(target_group, item->>'to_member_id', true);
    exception when sqlstate '22023' then
      raise exception 'A payment names someone who is not a member of the group.' using errcode = '22023';
    end;
    from_id := (item->>'from_member_id')::uuid;
    to_id := (item->>'to_member_id')::uuid;
    if from_id = to_id then
      raise exception 'A payment goes from a person to themselves.' using errcode = '22023';
    end if;
    if coalesce(item->>'amount_paise', '') !~ '^\d{1,12}$' or (item->>'amount_paise')::bigint not between 1 and 100000000 then
      raise exception 'Each payment must be between ₹0.01 and ₹10,00,000.' using errcode = '22023';
    end if;
    if coalesce(item->>'paid_on', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(item->>'month', '') !~ '^\d{4}-\d{2}$' then
      raise exception 'Each payment needs a date like 2026-12-31 and a month like 2026-12.' using errcode = '22023';
    end if;
    begin
      day := (item->>'paid_on')::date;
      pay_month := ((item->>'month') || '-01')::date;
    exception when others then
      raise exception 'A payment has a date that is not real.' using errcode = '22023';
    end;
    if coalesce(item->>'method', '') not in ('upi', 'cash', 'bank', 'other') then
      raise exception 'Each payment method must be upi, cash, bank or other.' using errcode = '22023';
    end if;
    if length(coalesce(item->>'reference', '')) > 60 or length(coalesce(item->>'note', '')) > 200
       or length(coalesce(item->>'void_reason', '')) > 200 then
      raise exception 'A payment reference is over 60 characters, or a note over 200.' using errcode = '22023';
    end if;
    voided := coalesce(item->>'voided', 'false') = 'true';

    select * into old_payment from public.settlements where id = sid for update;
    if not found then
      insert into public.settlements (id, group_id, from_member_id, to_member_id, amount_paise, month, paid_on,
                                      method, reference, note, recorded_by, voided_at, voided_by, void_reason)
      values (sid, target_group, from_id, to_id, (item->>'amount_paise')::bigint, pay_month, day, item->>'method',
              nullif(btrim(coalesce(item->>'reference', '')), ''), nullif(btrim(coalesce(item->>'note', '')), ''), uid,
              case when voided then now() end, case when voided then uid end,
              case when voided then nullif(btrim(coalesce(item->>'void_reason', '')), '') end);
      payments_added := payments_added + 1;
    else
      if old_payment.group_id <> target_group then
        raise exception 'A payment in the sheet belongs to another group.' using errcode = '22023';
      end if;
      update public.settlements
         set from_member_id = from_id, to_member_id = to_id, amount_paise = (item->>'amount_paise')::bigint,
             month = pay_month, paid_on = day, method = item->>'method',
             reference = nullif(btrim(coalesce(item->>'reference', '')), ''),
             note = nullif(btrim(coalesce(item->>'note', '')), ''),
             voided_at = case when not voided then null else coalesce(old_payment.voided_at, now()) end,
             voided_by = case when not voided then null else coalesce(old_payment.voided_by, uid) end,
             void_reason = case when voided then nullif(btrim(coalesce(item->>'void_reason', '')), '') end
       where id = sid
         and (from_member_id, to_member_id, amount_paise, month, paid_on, method,
              coalesce(reference, ''), coalesce(note, ''), voided_at is not null, coalesce(void_reason, ''))
             is distinct from
             (from_id, to_id, (item->>'amount_paise')::bigint, pay_month, day, item->>'method',
              btrim(coalesce(item->>'reference', '')), btrim(coalesce(item->>'note', '')), voided,
              case when voided then btrim(coalesce(item->>'void_reason', '')) else '' end);
      if found then
        payments_changed := payments_changed + 1;
      end if;
    end if;
  end loop;

  update public.settlements
     set voided_at = now(), voided_by = uid, void_reason = 'Not in the restored sheet backup'
   where group_id = target_group and voided_at is null and not (id = any (sheet_payments));
  get diagnostics payments_voided = row_count;

  -- Closed months: the sheet's list becomes the group's list.
  for item in select value from jsonb_array_elements(backup->'closed_months') loop
    if coalesce(item #>> '{}', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
      raise exception 'Closed months must look like 2026-11.' using errcode = '22023';
    end if;
    sheet_months := sheet_months || ((item #>> '{}') || '-01')::date;
  end loop;
  delete from public.group_months where group_id = target_group and not (month = any (sheet_months));
  get diagnostics months_opened = row_count;
  insert into public.group_months (group_id, month, closed_by)
  select distinct target_group, m, uid from unnest(sheet_months) m
  on conflict do nothing;
  get diagnostics months_closed = row_count;

  summary := jsonb_build_object(
    'members_added', members_added,
    'expenses_added', expenses_added, 'expenses_changed', expenses_changed, 'expenses_removed', expenses_removed,
    'payments_added', payments_added, 'payments_changed', payments_changed, 'payments_voided', payments_voided,
    'months_closed', months_closed, 'months_opened', months_opened,
    'expenses', jsonb_array_length(backup->'expenses'), 'payments', jsonb_array_length(backup->'payments'));

  update private.group_sheet_links
     set last_restore_at = now(), last_restore_by = uid, last_restore_summary = summary
   where group_id = target_group;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (uid, 'moderator', target_group, 'group_restored', 'group', target_group, summary);
  return summary;
end;
$$;

revoke all on function public.group_sheet_status(uuid), public.set_group_sheet(uuid, text),
  public.clear_group_sheet(uuid), public.group_backup_data(uuid), public.restore_group_backup(uuid, jsonb, text)
  from public, anon;
grant execute on function public.group_sheet_status(uuid), public.set_group_sheet(uuid, text),
  public.clear_group_sheet(uuid), public.group_backup_data(uuid), public.restore_group_backup(uuid, jsonb, text)
  to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Service functions (the scheduled backup; service role only)

/** Linked groups to back up, the longest-waiting first. */
create or replace function public.service_sheet_targets(max_groups integer)
returns table (group_id uuid, sheet_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.group_id, l.sheet_id
    from private.group_sheet_links l join public.groups g on g.id = l.group_id
   where g.deleted_at is null and g.status <> 'archived'
   order by l.last_backup_at nulls first
   limit greatest(1, least(coalesce(max_groups, 25), 100));
$$;

create or replace function public.service_group_export(target_group uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.group_export(target_group);
$$;

/** Records how a backup went. Only for the sheet it was written to, in case the link changed meanwhile. */
create or replace function public.service_record_sheet_backup(target_group uuid, sheet text, ok boolean,
                                                              message text, kind text)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.group_sheet_links
     set last_backup_at = now(), last_backup_ok = ok, last_backup_message = left(message, 300),
         last_backup_kind = case when kind = 'scheduled' then 'scheduled' else 'manual' end
   where group_id = target_group and sheet_id = sheet;
$$;

create or replace function public.service_record_sync_run(total integer, succeeded integer, failed integer)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.sheet_sync_runs (groups_total, groups_ok, groups_failed) values (total, succeeded, failed);
  delete from private.sheet_sync_runs where ran_at < now() - interval '90 days';
$$;

revoke all on function public.service_sheet_targets(integer), public.service_group_export(uuid),
  public.service_record_sheet_backup(uuid, text, boolean, text, text),
  public.service_record_sync_run(integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.service_sheet_targets(integer), public.service_group_export(uuid),
  public.service_record_sheet_backup(uuid, text, boolean, text, text),
  public.service_record_sync_run(integer, integer, integer)
  to service_role;

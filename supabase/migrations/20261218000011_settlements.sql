-- Recorded payments between members ("settle bill"), the monthly ledger and the payments page.
-- A payment is only ever recorded by a moderator, by hand: opening a UPI app or scanning a code
-- never records anything. Payments can be voided (with a reason), never edited or deleted.

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_member_id uuid not null references public.group_members (id),
  to_member_id uuid not null references public.group_members (id),
  amount_paise bigint not null check (amount_paise > 0 and amount_paise <= 100000000),
  month date not null check (extract(day from month) = 1),
  paid_on date not null,
  method text not null check (method in ('upi', 'cash', 'bank', 'other')),
  reference text check (char_length(reference) <= 60),
  note text check (char_length(note) <= 200),
  recorded_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references auth.users (id),
  void_reason text check (char_length(void_reason) <= 200),
  check (from_member_id <> to_member_id),
  check ((voided_at is null) = (voided_by is null))
);
create index settlements_group_month on public.settlements (group_id, month);
create index settlements_from on public.settlements (from_member_id) where voided_at is null;
create index settlements_to on public.settlements (to_member_id) where voided_at is null;
create index settlements_recorded_by on public.settlements (recorded_by);
create index settlements_voided_by on public.settlements (voided_by);
alter table public.settlements enable row level security;
revoke all on public.settlements from public, anon, authenticated;

-- Balances now include recorded payments. `before_month` limits to earlier months (the opening balance).
drop function if exists private.member_balances(uuid, date);
create function private.member_balances(target_group uuid, only_month date default null, before_month date default null)
returns table (member_id uuid, paid bigint, share bigint, sent bigint, received bigint)
language sql
stable
set search_path = ''
as $$
  select m.id,
         coalesce((select sum(p.amount_paise) from public.expense_payers p
                     join public.expenses e on e.id = p.expense_id
                    where p.member_id = m.id and e.deleted_at is null
                      and (only_month is null or e.month = only_month)
                      and (before_month is null or e.month < before_month)), 0)::bigint,
         coalesce((select sum(s.amount_paise) from public.expense_shares s
                     join public.expenses e on e.id = s.expense_id
                    where s.member_id = m.id and e.deleted_at is null
                      and (only_month is null or e.month = only_month)
                      and (before_month is null or e.month < before_month)), 0)::bigint,
         coalesce((select sum(x.amount_paise) from public.settlements x
                    where x.from_member_id = m.id and x.voided_at is null
                      and (only_month is null or x.month = only_month)
                      and (before_month is null or x.month < before_month)), 0)::bigint,
         coalesce((select sum(x.amount_paise) from public.settlements x
                    where x.to_member_id = m.id and x.voided_at is null
                      and (only_month is null or x.month = only_month)
                      and (before_month is null or x.month < before_month)), 0)::bigint
    from public.group_members m
   where m.group_id = target_group;
$$;
revoke all on function private.member_balances(uuid, date, date) from public, anon, authenticated;

-- Callers that computed paid − share now include payments too.
do $$
declare
  fn text;
  body text;
begin
  foreach fn in array array['public.my_groups()',
                            'public.moderator_update_member(uuid, text, text, boolean, text, numeric)'] loop
    body := pg_get_functiondef(fn::regprocedure);
    body := replace(body, '(b.paid - b.share)::text', '(b.paid - b.share + b.sent - b.received)::text');
    body := replace(body, 'select paid - share into balance', 'select paid - share + sent - received into balance');
    execute body;
  end loop;
end;
$$;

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
               'share', b.share::text, 'sent', b.sent::text, 'received', b.received::text,
               'opening', (o.paid - o.share + o.sent - o.received)::text)), '[]')
        from private.member_balances(target_group, first_day) b
        join private.member_balances(target_group, null, first_day) o on o.member_id = b.member_id),
    'balances', (
      select coalesce(jsonb_agg(jsonb_build_object('member_id', b.member_id,
               'balance', (b.paid - b.share + b.sent - b.received)::text)), '[]')
        from private.member_balances(target_group) b),
    -- Moderators see every recorded payment of the month; members only their own.
    'settlements', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'from_member_id', x.from_member_id, 'to_member_id', x.to_member_id,
               'amount_paise', x.amount_paise::text, 'paid_on', x.paid_on, 'method', x.method,
               'reference', x.reference, 'note', x.note, 'created_at', x.created_at,
               'voided_at', x.voided_at, 'void_reason', x.void_reason)
             order by x.paid_on desc, x.created_at desc), '[]')
        from public.settlements x
       where x.group_id = target_group and x.month = first_day
         and (is_mod or me.id in (x.from_member_id, x.to_member_id))));
end;
$$;
revoke all on function public.group_dashboard(uuid, date) from public, anon;
grant execute on function public.group_dashboard(uuid, date) to authenticated;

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
  prev_settled bigint;
  cur_sent bigint;
  cur_received bigint;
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
  -- Recorded payments: paying someone raises your balance, receiving money lowers it.
  select coalesce(sum(case when x.from_member_id = m.id then x.amount_paise else -x.amount_paise end), 0)
    into prev_settled from public.settlements x
   where x.voided_at is null and x.month < first_day and m.id in (x.from_member_id, x.to_member_id);
  select coalesce(sum(x.amount_paise) filter (where x.from_member_id = m.id), 0),
         coalesce(sum(x.amount_paise) filter (where x.to_member_id = m.id), 0)
    into cur_sent, cur_received from public.settlements x
   where x.voided_at is null and x.month = first_day and m.id in (x.from_member_id, x.to_member_id);
  closing := (prev_paid - prev_share + prev_settled) + (cur_paid - cur_share) + (cur_sent - cur_received);

  return jsonb_build_object(
    'group', jsonb_build_object('name', g.name, 'code', g.code),
    'member', jsonb_build_object('id', m.id, 'name', m.display_name, 'code', m.member_code),
    'month', first_day,
    'previous_balance', (prev_paid - prev_share + prev_settled)::text,
    'month_credits', cur_sent::text,
    'month_received', cur_received::text,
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
    'payments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'date', x.paid_on, 'amount', x.amount_paise::text, 'method', x.method,
               'direction', case when x.from_member_id = m.id then 'sent' else 'received' end,
               'other', (select o.display_name from public.group_members o
                          where o.id = case when x.from_member_id = m.id then x.to_member_id else x.from_member_id end))
             order by x.paid_on, x.created_at), '[]')
        from public.settlements x
       where x.voided_at is null and x.month = first_day and m.id in (x.from_member_id, x.to_member_id)),
    'generated_at', now());
end;
$$;
revoke all on function private.bill_data(uuid, date) from public, anon, authenticated;

/** Records that one member paid another (usually the collector). Moderators only, by hand. */
create or replace function public.record_settlement(
  target_group uuid, from_member uuid, to_member uuid, amount_paise bigint, target_month date,
  paid_on date, method text, reference text, note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  first_day date := date_trunc('month', target_month)::date;
  new_id uuid;
begin
  if from_member is null or to_member is null or from_member = to_member then
    raise exception 'Choose who paid and who received it (two different people).' using errcode = '22023';
  end if;
  if (select count(*) from public.group_members x
       where x.group_id = target_group and x.id in (from_member, to_member)) <> 2 then
    raise exception 'Both people must be in this group.' using errcode = '22023';
  end if;
  if amount_paise is null or amount_paise <= 0 or amount_paise > 100000000 then
    raise exception 'Enter an amount between ₹0.01 and ₹10,00,000.' using errcode = '22023';
  end if;
  if method is null or method not in ('upi', 'cash', 'bank', 'other') then
    raise exception 'Choose how it was paid.' using errcode = '22023';
  end if;
  if paid_on is null or paid_on > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'The payment date can''t be in the future.' using errcode = '22023';
  end if;
  if first_day is null or first_day > date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date + interval '1 month' then
    raise exception 'Choose the month this payment settles.' using errcode = '22023';
  end if;
  if private.month_is_closed(target_group, first_day) then
    raise exception 'That month is closed. Reopen it from History, or record the payment in the current month.'
      using errcode = '22023';
  end if;
  insert into public.settlements (group_id, from_member_id, to_member_id, amount_paise, month, paid_on,
                                  method, reference, note, recorded_by)
  values (target_group, from_member, to_member, amount_paise, first_day, paid_on, method,
          nullif(btrim(coalesce(reference, '')), ''), nullif(btrim(coalesce(note, '')), ''), me.user_id)
  returning id into new_id;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values (me.user_id, 'moderator', target_group, 'payment_recorded', 'settlement', new_id,
          jsonb_build_object('from', from_member, 'to', to_member, 'amount_paise', amount_paise,
                             'month', first_day, 'method', method));
  return new_id;
end;
$$;
revoke all on function public.record_settlement(uuid, uuid, uuid, bigint, date, date, text, text, text) from public, anon;
grant execute on function public.record_settlement(uuid, uuid, uuid, bigint, date, date, text, text, text) to authenticated;

/** Cancels a recorded payment (kept for the record). Moderators only, with a reason. */
create or replace function public.void_settlement(target_settlement uuid, reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x public.settlements;
  me public.group_members;
begin
  select * into x from public.settlements where id = target_settlement;
  if not found then
    raise exception 'Payment not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(x.group_id, true, true);
  if x.voided_at is not null then
    raise exception 'This payment was already cancelled.' using errcode = '22023';
  end if;
  if private.month_is_closed(x.group_id, x.month) then
    raise exception 'That month is closed. Reopen it from History first.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(reason, ''))) < 3 then
    raise exception 'Say why the payment is being cancelled.' using errcode = '22023';
  end if;
  update public.settlements
     set voided_at = now(), voided_by = me.user_id, void_reason = left(btrim(reason), 200)
   where id = x.id;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, reason, before)
  values (me.user_id, 'moderator', x.group_id, 'payment_voided', 'settlement', x.id, left(btrim(reason), 200),
          jsonb_build_object('amount_paise', x.amount_paise, 'from', x.from_member_id, 'to', x.to_member_id));
end;
$$;
revoke all on function public.void_settlement(uuid, text) from public, anon;
grant execute on function public.void_settlement(uuid, text) to authenticated;

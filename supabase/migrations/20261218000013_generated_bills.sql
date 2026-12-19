-- Generated bills, "bill ready" alerts, alerts kept for 7 days once read, and email changes that
-- survive a page reload.
--
-- Bills: members no longer see a live bill. A moderator generates the month's bills; each
-- member's statement is stored as it was then (expenses, shares, carried-over balance). Payments
-- recorded afterwards are still applied when the bill is read, so a paid bill stops asking for
-- money. Members see the latest bill generated for the month they ask about or the latest one
-- before it; with none, they are told it hasn't been generated yet. Share links show generated
-- bills only. Moderators still see the live draft.

-- ───────────────────────────── tables ─────────────────────────────

create table public.bill_runs (
  group_id     uuid not null references public.groups on delete cascade,
  month        date not null check (month = date_trunc('month', month)::date),
  generated_at timestamptz not null default now(),
  generated_by uuid references auth.users on delete set null,
  times        integer not null default 1,
  primary key (group_id, month)
);
create index bill_runs_generated_by on public.bill_runs (generated_by);
alter table public.bill_runs enable row level security;
revoke all on public.bill_runs from public, anon, authenticated;

create table public.published_bills (
  member_id    uuid not null references public.group_members (id) on delete cascade,
  month        date not null check (month = date_trunc('month', month)::date),
  group_id     uuid not null references public.groups on delete cascade,
  data         jsonb not null,
  -- Payments for earlier months recorded up to generation; later ones are added when read.
  prev_settled bigint not null default 0,
  generated_at timestamptz not null default now(),
  primary key (member_id, month)
);
create index published_bills_group_month on public.published_bills (group_id, month);
alter table public.published_bills enable row level security;
revoke all on public.published_bills from public, anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('reimbursement_request', 'reimbursement_update', 'payment_recorded', 'bill_ready'));

-- ───────────────────────────── helpers ─────────────────────────────

/** Net recorded payments for months before `first_day`: paying raises a balance, receiving lowers it. */
create or replace function private.settled_before(target_member uuid, first_day date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(case when x.from_member_id = target_member then x.amount_paise else -x.amount_paise end), 0)::bigint
    from public.settlements x
   where x.voided_at is null and x.month < first_day
     and target_member in (x.from_member_id, x.to_member_id);
$$;
revoke all on function private.settled_before(uuid, date) from public, anon, authenticated;

/**
 * A generated bill as it reads now: the stored statement, with the month's payments, any later
 * payments for earlier months and the collector's current UPI details applied.
 */
create or replace function private.published_bill_data(p public.published_bills)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  d jsonb := p.data;
  g public.groups;
  collector public.group_members;
  previous bigint;
  sent bigint;
  received bigint;
  closing bigint;
begin
  select * into g from public.groups where id = p.group_id;
  select * into collector from public.group_members where id = g.collector_member_id;
  previous := (d ->> 'previous_balance')::bigint + (private.settled_before(p.member_id, p.month) - p.prev_settled);
  select coalesce(sum(x.amount_paise) filter (where x.from_member_id = p.member_id), 0),
         coalesce(sum(x.amount_paise) filter (where x.to_member_id = p.member_id), 0)
    into sent, received from public.settlements x
   where x.voided_at is null and x.month = p.month and p.member_id in (x.from_member_id, x.to_member_id);
  closing := previous + (d ->> 'month_paid')::bigint - (d ->> 'month_share')::bigint + sent - received;
  return d || jsonb_build_object(
    'previous_balance', previous::text,
    'month_credits', sent::text,
    'month_received', received::text,
    'closing_balance', closing::text,
    'due', greatest(-closing, 0)::text,
    'month_closed', exists (select 1 from public.group_months c where c.group_id = p.group_id and c.month = p.month),
    'collector', case when collector.id is null then null else jsonb_build_object(
                   'member_id', collector.id, 'name', collector.display_name,
                   'upi', g.collector_upi,
                   'payee_name', coalesce(g.collector_payee_name, collector.display_name)) end,
    'payments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'date', x.paid_on, 'amount', x.amount_paise::text, 'method', x.method,
               'direction', case when x.from_member_id = p.member_id then 'sent' else 'received' end,
               'other', (select o.display_name from public.group_members o
                          where o.id = case when x.from_member_id = p.member_id then x.to_member_id else x.from_member_id end))
             order by x.paid_on, x.created_at), '[]')
        from public.settlements x
       where x.voided_at is null and x.month = p.month and p.member_id in (x.from_member_id, x.to_member_id)),
    'generated_at', p.generated_at,
    'published', true);
end;
$$;
revoke all on function private.published_bill_data(public.published_bills) from public, anon, authenticated;

-- ───────────────────────────── generating ─────────────────────────────

/** Generates (or re-generates) the month's bills for every member, and tells each one. */
create or replace function public.generate_bills(target_group uuid, target_month date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me public.group_members;
  first_day date := date_trunc('month', target_month)::date;
  run public.bill_runs;
  m public.group_members;
  bill jsonb;
  due bigint;
  closing bigint;
  label text := to_char(date_trunc('month', target_month), 'FMMonth YYYY');
  people integer := 0;
begin
  me := private.require_member(target_group, true, true);
  if first_day > date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date then
    raise exception 'Bills can''t be generated for a month that hasn''t started.' using errcode = '22023';
  end if;

  insert into public.bill_runs as r (group_id, month, generated_by)
  values (target_group, first_day, (select auth.uid()))
  on conflict (group_id, month) do update
    set generated_at = now(), generated_by = excluded.generated_by, times = r.times + 1
  returning * into run;

  for m in
    select * from public.group_members x
     where x.group_id = target_group
       and (x.status <> 'inactive'
         or exists (select 1 from public.expense_shares s join public.expenses e on e.id = s.expense_id
                     where s.member_id = x.id and e.month = first_day and e.deleted_at is null))
     order by x.created_at
  loop
    bill := private.bill_data(m.id, first_day);
    insert into public.published_bills as b (member_id, month, group_id, data, prev_settled, generated_at)
    values (m.id, first_day, target_group, bill, private.settled_before(m.id, first_day), run.generated_at)
    on conflict (member_id, month) do update
      set data = excluded.data, prev_settled = excluded.prev_settled, generated_at = excluded.generated_at;
    people := people + 1;

    due := (bill ->> 'due')::bigint;
    closing := (bill ->> 'closing_balance')::bigint;
    if m.user_id is not null and m.user_id <> (select auth.uid()) and m.status <> 'inactive' then
      perform private.notify(m.user_id, target_group, 'bill_ready',
        case when run.times > 1 then 'Updated bill for ' else 'Your bill for ' end || label || ' is ready',
        case when due > 0 then 'Amount due: ₹' || to_char(due / 100.0, 'FM99,99,99,990.00') || '. Open it to pay with UPI.'
             when closing > 0 then 'The group owes you ₹' || to_char(closing / 100.0, 'FM99,99,99,990.00') || '.'
             else 'Nothing to pay this month.' end,
        jsonb_build_object('month', first_day, 'member_id', m.id));
    end if;
  end loop;

  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, after)
  values ((select auth.uid()), 'moderator', target_group, 'bills_generated', 'group', target_group,
          jsonb_build_object('month', first_day, 'members', people, 'times', run.times));

  return jsonb_build_object('members', people, 'generated_at', run.generated_at, 'times', run.times);
end;
$$;
revoke all on function public.generate_bills(uuid, date) from public, anon;
grant execute on function public.generate_bills(uuid, date) to authenticated;

/**
 * For moderators: when the month's bills were generated, and whether expenses or members changed
 * since (so the bills may need generating again). Null fields when never generated.
 */
create or replace function public.bill_run_status(target_group uuid, target_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  first_day date := date_trunc('month', target_month)::date;
  run public.bill_runs;
begin
  perform private.require_member(target_group, true, false);
  select * into run from public.bill_runs where group_id = target_group and month = first_day;
  if run.group_id is null then
    return jsonb_build_object('generated_at', null, 'times', 0, 'changed', false, 'by', null);
  end if;
  return jsonb_build_object(
    'generated_at', run.generated_at,
    'times', run.times,
    'by', (select coalesce(p.display_name, m.display_name) from public.group_members m
             left join public.profiles p on p.user_id = m.user_id
            where m.group_id = target_group and m.user_id = run.generated_by limit 1),
    'changed', exists (
        select 1 from public.expenses e
         where e.group_id = target_group and e.month <= first_day
           and greatest(e.created_at, e.updated_at, coalesce(e.deleted_at, e.created_at)) > run.generated_at)
      or exists (select 1 from public.group_members m
                  where m.group_id = target_group and m.created_at > run.generated_at));
end;
$$;
revoke all on function public.bill_run_status(uuid, date) from public, anon;
grant execute on function public.bill_run_status(uuid, date) to authenticated;

-- ───────────────────────────── reading ─────────────────────────────

/**
 * The generated bill a member sees for `target_month`: that month's, or the latest one before it.
 * {status: current|previous|none, bill}. Moderators may read anyone's in their group.
 */
create or replace function public.published_bill(target_member uuid, target_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.group_members;
  me public.group_members;
  first_day date := date_trunc('month', target_month)::date;
  p public.published_bills;
begin
  select * into m from public.group_members where id = target_member;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  me := private.require_member(m.group_id, false, false);
  if me.role <> 'moderator' and me.id <> m.id then
    raise exception 'You can only see your own bill.' using errcode = '42501';
  end if;
  select * into p from public.published_bills
   where member_id = m.id and month <= first_day order by month desc limit 1;
  if p.member_id is null then
    return jsonb_build_object('status', 'none', 'bill', null);
  end if;
  return jsonb_build_object('status', case when p.month = first_day then 'current' else 'previous' end,
                            'bill', private.published_bill_data(p));
end;
$$;
revoke all on function public.published_bill(uuid, date) from public, anon;
grant execute on function public.published_bill(uuid, date) to authenticated;

/** The live draft bill: moderators only now. Members read generated bills (published_bill). */
create or replace function public.member_bill(target_member uuid, target_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.group_members;
begin
  select * into m from public.group_members where id = target_member;
  if not found then
    raise exception 'Member not found.' using errcode = 'P0002';
  end if;
  perform private.require_member(m.group_id, true, false);
  return private.bill_data(m.id, date_trunc('month', target_month)::date) || jsonb_build_object('published', false);
end;
$$;

/** Share links are for generated bills only. */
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
  if not exists (select 1 from public.published_bills where member_id = m.id and month = first_day) then
    raise exception 'Generate this month''s bills before sharing a link.' using errcode = '22023';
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

/** The generated bill behind a share link, for anyone holding it. Null when invalid or expired. */
create or replace function public.public_bill(link_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  link public.bill_links;
  p public.published_bills;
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
  select * into p from public.published_bills where member_id = link.member_id and month = link.month;
  if p.member_id is null then
    return null;
  end if;
  return private.published_bill_data(p) || jsonb_build_object('expires_at', link.expires_at);
end;
$$;

-- ───────────────────────────── alerts: unread stay, read ones for 7 days ─────────────────────────────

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
             order by n.read_at is not null, n.created_at desc), '[]')
        from (select * from public.notifications x
               where x.user_id = uid
                 and (x.read_at is null or x.read_at > now() - interval '7 days')
               order by x.read_at is not null, x.created_at desc limit 100) n
        left join public.groups g on g.id = n.group_id
       where n.group_id is null or g.deleted_at is null));
end;
$$;

-- ───────────────────────────── email changes: pick up where you left off ─────────────────────────────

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
  pending private.email_changes;
begin
  if uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into p from public.profiles where user_id = uid;
  select u.email into email from auth.users u where u.id = uid;
  select * into pending from private.email_changes
   where user_id = uid and done_at is null and expires_at > now() and attempts < 5
   order by created_at desc limit 1;
  return jsonb_build_object(
    'email', case when email like '%@member.fairsplit.internal' then null else email end,
    'username', p.username,
    'has_pin', exists (select 1 from private.pins where user_id = uid),
    'is_staff_admin', exists (select 1 from public.platform_roles where user_id = uid),
    'phone', p.phone,
    'share_contact', coalesce(p.share_contact, false),
    'pending_email', case when pending.id is null then null
                          else jsonb_build_object('email', pending.email, 'expires_at', pending.expires_at) end,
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

/** The address of the pending email change, for "Send a new code". Null when there is none. */
create or replace function public.service_pending_email(target_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.email from private.email_changes c
   where c.user_id = target_user and c.done_at is null and c.expires_at > now() - interval '1 hour'
   order by c.created_at desc limit 1;
$$;
revoke all on function public.service_pending_email(uuid) from public, anon, authenticated;
grant execute on function public.service_pending_email(uuid) to service_role;

/** "Use a different email": drops the pending change. */
create or replace function public.cancel_email_change()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.email_changes set expires_at = now()
   where user_id = (select auth.uid()) and done_at is null and expires_at > now();
$$;
revoke all on function public.cancel_email_change() from public, anon;
grant execute on function public.cancel_email_change() to authenticated;

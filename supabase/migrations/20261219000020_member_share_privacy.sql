-- Members see only their own part of the money: for each expense, their own share row (plus how
-- many people it is split between) and, overall, only their own balance. Other people's shares,
-- payments, balances and the split settings (weights and fixed amounts) go to moderators only. Builds on 20261219000018 (own payer rows only).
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
               'split_method', e.split_method,
               'split_spec', case when is_mod then e.split_spec end, 'version', e.version,
               'created_at', e.created_at, 'updated_at', e.updated_at,
               'payers', (select coalesce(jsonb_agg(jsonb_build_object(
                            'member_id', p.member_id, 'amount_paise', p.amount_paise::text)), '[]')
                            from public.expense_payers p where p.expense_id = e.id
                             and (is_mod or p.member_id = me.id)),
               'shares', (select coalesce(jsonb_agg(jsonb_build_object(
                            'member_id', s.member_id, 'amount_paise', s.amount_paise::text,
                            'kind', s.kind, 'weight', s.weight::text)), '[]')
                            from public.expense_shares s where s.expense_id = e.id
                             and (is_mod or s.member_id = me.id)),
               'share_count', (select count(*) from public.expense_shares s where s.expense_id = e.id))
             order by e.expense_date desc, e.created_at desc), '[]')
        from public.expenses e
       where e.group_id = target_group and e.month = first_day and e.deleted_at is null),
    'month_activity', (
      select coalesce(jsonb_agg(jsonb_build_object('member_id', b.member_id, 'paid', b.paid::text,
               'share', b.share::text, 'sent', b.sent::text, 'received', b.received::text,
               'opening', (o.paid - o.share + o.sent - o.received)::text)), '[]')
        from private.member_balances(target_group, first_day) b
        join private.member_balances(target_group, null, first_day) o on o.member_id = b.member_id
       where is_mod or b.member_id = me.id),
    'balances', (
      select coalesce(jsonb_agg(jsonb_build_object('member_id', b.member_id,
               'balance', (b.paid - b.share + b.sent - b.received)::text)), '[]')
        from private.member_balances(target_group) b
       where is_mod or b.member_id = me.id),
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

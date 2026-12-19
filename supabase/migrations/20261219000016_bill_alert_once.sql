-- FairSplit: one bill alert per member until they read it.
--
-- Generating a month's bills again used to add another "Updated bill" alert each time. Now an
-- unread bill alert for the same month is updated in place (new wording, moved to the top), and a
-- new alert is added only for people who already read the previous one.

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
  note_title text;
  note_body text;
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
      note_title := case when run.times > 1 then 'Updated bill for ' else 'Your bill for ' end || label || ' is ready';
      note_body := case when due > 0 then 'Amount due: ₹' || to_char(due / 100.0, 'FM99,99,99,990.00') || '. Open it to pay with UPI.'
                        when closing > 0 then 'The group owes you ₹' || to_char(closing / 100.0, 'FM99,99,99,990.00') || '.'
                        else 'Nothing to pay this month.' end;
      -- One alert per bill until it is read: an unread alert for this month is brought up to date
      -- (and to the top); someone who already read the last one gets a new alert.
      update public.notifications n
         set title = note_title, body = note_body, created_at = now(),
             data = jsonb_build_object('month', first_day, 'member_id', m.id)
       where n.user_id = m.user_id and n.group_id = target_group and n.kind = 'bill_ready'
         and n.read_at is null and n.data ->> 'month' = first_day::text;
      if not found then
        perform private.notify(m.user_id, target_group, 'bill_ready', note_title, note_body,
          jsonb_build_object('month', first_day, 'member_id', m.id));
      end if;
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

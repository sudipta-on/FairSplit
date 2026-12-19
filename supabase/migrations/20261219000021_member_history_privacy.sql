-- Members see only their own part of an expense's change history too. Each saved version holds the
-- whole expense (payers with names, everyone's shares and the split settings). Moderators still
-- get it all; a member gets the title, amount, date, category, notes and split method, plus only
-- their own payer and share lines.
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
             'snapshot', case
               when me.role = 'moderator' then v.snapshot
               else (v.snapshot - 'split_spec' - 'payers' - 'shares')
                 || jsonb_build_object(
                      'payers', (select coalesce(jsonb_agg(p), '[]') from jsonb_array_elements(
                                   coalesce(v.snapshot->'payers', '[]')) p
                                  where p->>'member_id' = me.id::text),
                      'shares', (select coalesce(jsonb_agg(s), '[]') from jsonb_array_elements(
                                   coalesce(v.snapshot->'shares', '[]')) s
                                  where s->>'member_id' = me.id::text))
             end,
             'created_at', v.created_at,
             'by', (select m.display_name from public.group_members m
                     where m.group_id = target_group and m.user_id = v.created_by limit 1))
           order by v.version), '[]')
      from public.expense_versions v where v.expense_id = target_expense);
end;
$$;
revoke all on function public.expense_history(uuid) from public, anon;
grant execute on function public.expense_history(uuid) to authenticated;

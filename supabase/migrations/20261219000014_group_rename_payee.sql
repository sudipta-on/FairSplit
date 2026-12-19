-- FairSplit: moderators rename their group; the UPI payee name is no longer typed in.
--
--   groups.collector_payee_name   always "<group name> FairSplit" (kept in step by a trigger), so bills
--                                 and their QR codes show the group, not a hand-typed name
--   rename_group                  moderators rename the group they run (audited)

/** Keeps the payee name in step with the group name on every insert and update. */
create or replace function private.groups_payee_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- 50 + 10 characters stays inside the column's 60-character check.
  new.collector_payee_name := left(btrim(new.name), 50) || ' FairSplit';
  return new;
end;
$$;
revoke all on function private.groups_payee_name() from public, anon, authenticated;

drop trigger if exists groups_payee_name on public.groups;
create trigger groups_payee_name
  before insert or update on public.groups
  for each row execute function private.groups_payee_name();

-- Existing groups pick up the new name (the trigger fills it in).
update public.groups set updated_at = updated_at;

/** Renames a group. Moderators of that group only, while it is active. */
create or replace function public.rename_group(target_group uuid, new_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me public.group_members := private.require_member(target_group, true, true);
  clean text := regexp_replace(btrim(coalesce(new_name, '')), '\s+', ' ', 'g');
  old_name text;
begin
  if char_length(clean) < 2 or char_length(clean) > 60 then
    raise exception 'A group name is 2 to 60 characters.' using errcode = '22023';
  end if;
  select name into old_name from public.groups where id = target_group;
  if old_name = clean then
    return clean;
  end if;
  update public.groups set name = clean, updated_at = now() where id = target_group;
  insert into audit.logs (actor_user_id, actor_role, group_id, action, entity_type, entity_id, before, after)
  values (me.user_id, 'moderator', target_group, 'group_renamed', 'group', target_group,
          jsonb_build_object('name', old_name), jsonb_build_object('name', clean));
  return clean;
end;
$$;
revoke all on function public.rename_group(uuid, text) from public, anon;
grant execute on function public.rename_group(uuid, text) to authenticated;

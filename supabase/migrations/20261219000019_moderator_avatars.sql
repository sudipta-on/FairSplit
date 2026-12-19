-- FairSplit: a moderator-only avatar pack.
--
--   pk-<name>   images from src/assets/avatars/              anyone can choose them
--   pm-<name>   images from src/assets/avatars/moderators/   only moderators (and the superadmin)
--
-- Only moderators are offered the pm- images, and the server refuses to save one for anyone
-- else. Whoever stops being a moderator everywhere goes back to initials. Others still see a
-- moderator's chosen avatar beside their name, like any avatar.

create or replace function private.can_use_moderator_avatars(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_user is not null and (
    exists (select 1 from public.platform_roles r where r.user_id = target_user and r.role = 'superadmin')
    or exists (select 1 from public.group_members m
                where m.user_id = target_user and m.role = 'moderator' and m.status <> 'inactive'));
$$;
revoke all on function private.can_use_moderator_avatars(uuid) from public, anon, authenticated;

alter table public.profiles drop constraint if exists profiles_avatar_id_check;
alter table public.profiles add constraint profiles_avatar_id_check check (
  avatar_id is null
  or avatar_id ~ '^(av(0[1-9]|1[0-6])|st(0[1-9]|1[0-9]|20)|p[km]-[a-z0-9][a-z0-9-]{0,38})$');

create or replace function public.update_my_profile(new_name text, new_avatar text)
returns void
language plpgsql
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
  if new_avatar is not null
     and new_avatar !~ '^(av(0[1-9]|1[0-6])|st(0[1-9]|1[0-9]|20)|p[km]-[a-z0-9][a-z0-9-]{0,38})$' then
    raise exception 'Choose one of the avatars shown.' using errcode = '22023';
  end if;
  if new_avatar like 'pm-%' and not private.can_use_moderator_avatars(uid) then
    raise exception 'That avatar is only for moderators.' using errcode = '42501';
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

-- Losing the moderator role (role change, deactivation, removal) clears a moderator-only avatar.
create or replace function private.drop_moderator_avatar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id is not null and not private.can_use_moderator_avatars(old.user_id) then
    update public.profiles set avatar_id = null, updated_at = now()
     where user_id = old.user_id and avatar_id like 'pm-%';
  end if;
  return null;
end;
$$;
revoke all on function private.drop_moderator_avatar() from public, anon, authenticated;

drop trigger if exists group_members_drop_moderator_avatar on public.group_members;
create trigger group_members_drop_moderator_avatar
  after update of role, status, user_id or delete on public.group_members
  for each row execute function private.drop_moderator_avatar();

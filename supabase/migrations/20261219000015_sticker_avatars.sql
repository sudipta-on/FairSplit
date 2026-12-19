-- FairSplit: more avatars.
--
--   av01…av16        the original illustrated people
--   st01…st20        sticker characters drawn by the app
--   pk-<name>        image stickers bundled with the app from src/assets/avatars/ (lower-case file
--                    name without its extension); an unknown one shows initials
--
-- Only the id is stored: people can't upload images, so nothing user-supplied is ever served.

alter table public.profiles drop constraint if exists profiles_avatar_id_check;
alter table public.profiles add constraint profiles_avatar_id_check check (
  avatar_id is null or avatar_id ~ '^(av(0[1-9]|1[0-6])|st(0[1-9]|1[0-9]|20)|pk-[a-z0-9][a-z0-9-]{0,38})$');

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
     and new_avatar !~ '^(av(0[1-9]|1[0-6])|st(0[1-9]|1[0-9]|20)|pk-[a-z0-9][a-z0-9-]{0,38})$' then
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

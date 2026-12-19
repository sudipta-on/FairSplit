-- Each moderator invite sets a fresh temporary password when it is sent, so only the newest unsent
-- invite for a group should ever go out. Older unsent ones are marked superseded.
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
     where template = 'moderator_invite'
       and id <> new.id
       and status <> 'sent'
       and data->>'groupId' = new.data->>'groupId';
  end if;
  return new;
end;
$$;
revoke all on function private.supersede_old_invites() from public, anon, authenticated;

create trigger email_outbox_supersede_invites
  after insert on public.email_outbox
  for each row execute function private.supersede_old_invites();

-- Clean up what is queued now: keep the newest unsent invite per group and let it retry at once.
with ranked as (
  select id, row_number() over (partition by data->>'groupId' order by created_at desc) as rn
  from public.email_outbox
  where template = 'moderator_invite' and status <> 'sent'
)
update public.email_outbox o
   set attempts = case when r.rn = 1 then 0 else 5 end,
       status = case when r.rn = 1 then 'queued' else 'failed' end,
       last_error = case when r.rn = 1 then null else 'superseded by a newer invite' end,
       run_after = now()
  from ranked r
 where o.id = r.id;

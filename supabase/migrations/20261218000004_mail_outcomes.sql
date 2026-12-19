-- Mail worker outcomes: some failures shouldn't use up retries, and some should stop at once.
--   retry      normal failure: back off and try again (up to 5 attempts)
--   not_ready  the relay isn't set up yet: wait a minute, attempt not counted
--   give_up    nothing to send any more (e.g. the request was deleted): stop retrying
create or replace function public.service_finish_email(
  email_id uuid,
  delivered boolean,
  failure text default null,
  outcome text default 'retry'
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.email_outbox
     set status = case when delivered then 'sent'
                       when outcome = 'not_ready' then 'deferred'
                       else 'failed' end,
         sent_at = case when delivered then now() else null end,
         last_error = case when delivered then null else left(failure, 300) end,
         attempts = case when outcome = 'not_ready' then greatest(attempts - 1, 0)
                         when outcome = 'give_up' then 5
                         else attempts end,
         run_after = case when delivered then run_after
                          when outcome = 'not_ready' then now() + interval '1 minute'
                          else now() + make_interval(mins => attempts * attempts) end
   where id = email_id;
$$;
drop function if exists public.service_finish_email(uuid, boolean, text);
revoke all on function public.service_finish_email(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.service_finish_email(uuid, boolean, text, text) to service_role;

-- Mail that failed only because the relay wasn't configured gets its attempts back.
update public.email_outbox
   set status = 'queued', attempts = 0, run_after = now(), last_error = null
 where status in ('failed', 'deferred') and last_error = 'not_configured';
-- Mail about a request that no longer exists is dropped.
update public.email_outbox o
   set attempts = 5, last_error = 'request_missing (request was deleted)'
 where o.template = 'group_request' and o.status <> 'sent'
   and not exists (select 1 from public.group_creation_requests r where r.id = (o.data->>'requestId')::uuid);

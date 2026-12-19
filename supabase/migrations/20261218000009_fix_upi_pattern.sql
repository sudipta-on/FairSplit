-- Postgres regular expressions allow at most 255 repetitions, so the UPI pattern's {2,256} failed
-- at run time. (Migration 8 now has {2,200}; this brings a database that ran the old one in line.)
alter table public.groups drop constraint if exists groups_collector_upi_check;
alter table public.groups add constraint groups_collector_upi_check
  check (collector_upi is null or collector_upi ~ '^[a-zA-Z0-9.\-_]{2,200}@[a-zA-Z]{2,64}$');

do $$
declare
  body text;
begin
  select pg_get_functiondef('public.set_collector_settings(uuid, uuid, text, text)'::regprocedure) into body;
  execute replace(body, '{2,256}@', '{2,200}@');
end;
$$;

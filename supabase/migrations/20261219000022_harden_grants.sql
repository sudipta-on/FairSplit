-- Security hardening: least privilege for the API roles.
--
-- 1. public.platform_roles decides who is the superadmin. Supabase's default privileges gave
--    anon and authenticated full rights on it. Row level security (enabled, with no policies)
--    already blocks every row, but the grants are one mistaken policy away from letting anyone
--    make themselves an admin. Only security-definer functions (owned by postgres) read it.
revoke all on table public.platform_roles from anon, authenticated;

-- 2. New tables, sequences and functions in public no longer get anon rights by default. Every
--    function this project exposes already grants EXECUTE explicitly, so nothing existing changes;
--    a future function meant for visitors must say `grant execute ... to anon` on purpose.
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon, public;

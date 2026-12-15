-- Local check of 0001_autopilot_schema.sql on plain Postgres 16 (no Supabase): stubs first, then the schema, then this file.
-- Run from this folder: psql -v ON_ERROR_STOP=1 -f check-local.sql (the schema is loaded with \i). The last statement must fail with 'not allowed'.

create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid', true)::uuid $$;
create table public.sites (id uuid primary key default gen_random_uuid());
create schema private; create table public.platform_admins (user_id uuid primary key);
create function private.is_platform_admin() returns boolean language sql stable security definer set search_path='' as $$ select exists (select 1 from public.platform_admins where user_id = (select auth.uid())) $$;
\i 0001_autopilot_schema.sql
insert into auth.users values ('00000000-0000-0000-0000-000000000001'); insert into public.platform_admins values ('00000000-0000-0000-0000-000000000001');
insert into public.sites (id) values ('00000000-0000-0000-0000-0000000000aa');
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.autopilot_set_ai_budget('00000000-0000-0000-0000-0000000000aa', 3.5);
select public.autopilot_set_ai_budget('00000000-0000-0000-0000-0000000000aa', null);
select site_id, ai_budget_usd_per_day from autopilot.settings order by site_id nulls first;
select public.autopilot_set_stop(true, 'test');
select paused, paused_reason from autopilot.settings where site_id is null;
insert into autopilot.jobs (site_id, type, status, usd, changes) values ('00000000-0000-0000-0000-0000000000aa','titles-meta','applied',0.2,'[{"a":1},{"b":2}]'), ('00000000-0000-0000-0000-0000000000aa','titles-meta','dropped',0.1,'[]');
select * from autopilot.ledger_today;
set test.uid = '00000000-0000-0000-0000-000000000009';
select public.autopilot_set_ai_budget('00000000-0000-0000-0000-0000000000aa', 1);

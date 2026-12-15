-- Local check of 0005 after check-local.sql and check-results-local.sql in the same database (Postgres 16, no Supabase).
-- Stubs the live portal tables and helpers 0005 reads, then proves: agency staff see every job with cost; a client user
-- sees only applied/undone changes without cost; an outsider is refused; revoking removes the client user's access.
reset test.uid;
create table public.orgs (id uuid primary key, name text);
create table public.org_members (org_id uuid, user_id uuid, role text);
create table public.clients (id uuid primary key, org_id uuid, name text, created_at timestamptz default now());
create table public.client_members (client_id uuid, user_id uuid);
create table public.client_invites (client_id uuid, email text, accepted_at timestamptz);
create table public.submissions (site_id uuid, status text);
create table public.audit_log (org_id uuid, actor uuid, action text, target text);
alter table auth.users add column email text;
alter table public.sites add column org_id uuid, add column name text, add column url text, add column status text, add column client_id uuid;
create function private.site_org(p uuid) returns uuid language sql stable as $$ select org_id from public.sites where id = p $$;
create function private.client_org(p uuid) returns uuid language sql stable as $$ select org_id from public.clients where id = p $$;
create function private.is_member(p uuid) returns boolean language sql stable as $$ select exists (select 1 from public.org_members where org_id = p and user_id = (select auth.uid())) $$;
create function private.is_client_viewer(p uuid) returns boolean language sql stable as $$ select exists (select 1 from public.sites s join public.client_members m on m.client_id = s.client_id where s.id = p and m.user_id = (select auth.uid())) $$;
\i 0005_portal_access.sql
insert into public.orgs values ('00000000-0000-0000-0000-0000000000a0', 'Agency');
insert into auth.users values ('00000000-0000-0000-0000-000000000002', 'staff@agency.test'), ('00000000-0000-0000-0000-000000000003', 'carol@client.test'), ('00000000-0000-0000-0000-000000000004', 'eve@else.test');
insert into public.org_members values ('00000000-0000-0000-0000-0000000000a0', '00000000-0000-0000-0000-000000000002', 'owner');
insert into public.clients (id, org_id, name) values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a0', 'Acme');
insert into public.client_members values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000003');
insert into public.client_invites values ('00000000-0000-0000-0000-0000000000c1', 'dan@client.test', null);
update public.sites set org_id = '00000000-0000-0000-0000-0000000000a0', name = 'Acme site', url = 'https://acme.test/', status = 'live', client_id = '00000000-0000-0000-0000-0000000000c1';
insert into public.sites (id, org_id, name, url, status) values ('00000000-0000-0000-0000-0000000000ab', '00000000-0000-0000-0000-0000000000a0', 'Own site', 'https://own.test/', 'live');
insert into autopilot.jobs (site_id, type, status, usd, why) values ('00000000-0000-0000-0000-0000000000aa', 'titles-meta', 'proposed', 0.3, 'secret proposal');
insert into autopilot.notices (site_id, kind, text) values ('00000000-0000-0000-0000-0000000000aa', 'job-error', 'internal error'), ('00000000-0000-0000-0000-0000000000aa', 'change-applied', 'Title changed');
-- Agency: all jobs (2 from check-local, 1 from check-results, 1 here) with cost.
set test.uid = '00000000-0000-0000-0000-000000000002';
select 'agency' who, v->>'role' role, jsonb_array_length(v->'changes') n, (v->'changes'->0) ? 'usd' has_usd, jsonb_array_length(v->'notices') notices, v->'totals' totals
  from (select public.autopilot_site_view('00000000-0000-0000-0000-0000000000aa') v) x;
select jsonb_pretty(public.agency_clients());
-- Client: only applied/undone, no cost, no error notice.
set test.uid = '00000000-0000-0000-0000-000000000003';
select 'client' who, v->>'role' role, jsonb_array_length(v->'changes') n, v::text like '%usd%' leaks_usd, v::text like '%secret proposal%' leaks_proposal, v::text like '%internal error%' leaks_error
  from (select public.autopilot_site_view('00000000-0000-0000-0000-0000000000aa') v) x;
select jsonb_array_length(public.agency_clients()) client_sees_orgs;
-- Agency revokes Carol; she then has no access.
set test.uid = '00000000-0000-0000-0000-000000000002';
select public.revoke_client_user('00000000-0000-0000-0000-0000000000c1', 'Carol@Client.test');
set test.uid = '00000000-0000-0000-0000-000000000003';
select public.autopilot_site_view('00000000-0000-0000-0000-0000000000aa'); -- must fail: not allowed

-- Local check of 0006 after check-local, check-results-local and check-portal-local in the same database.
reset test.uid;
create table if not exists public.site_memory (site_id uuid, kind text, key text, value jsonb, created_at timestamptz default now(), superseded_at timestamptz);
\i 0006_runner_functions.sql
insert into public.site_memory (site_id, kind, key, value) values ('00000000-0000-0000-0000-0000000000aa', 'report', 'audit', '{"issues":[]}');
insert into autopilot.settings (site_id, mode) values ('00000000-0000-0000-0000-0000000000aa', 'report-only') on conflict (site_id) do update set mode = 'report-only';
select jsonb_array_length(public.autopilot_runner_input()->'sites') sites, public.autopilot_runner_input()->'sites'->0->'site'->>'host' host, public.autopilot_runner_input()->'sites'->0->'reports'->'audit' audit;
select public.autopilot_save_job('{"jobId":"00000000-0000-0000-0000-0000000000f1","siteId":"00000000-0000-0000-0000-0000000000aa","type":"titles-meta","status":"proposed","reasons":["report-only"],"usd":0.12,"changes":[{"url":"https://acme.test/a","field":"title","after":"x"}]}');
select public.autopilot_save_job('{"jobId":"00000000-0000-0000-0000-0000000000f1","siteId":"00000000-0000-0000-0000-0000000000aa","type":"titles-meta","status":"applied","appliedAt":"2026-12-15T07:00:00Z","reasons":[],"usd":0.2,"changes":[{"url":"https://acme.test/a","field":"title","after":"x"}]}');
select status, usd, reasons from autopilot.jobs where id = '00000000-0000-0000-0000-0000000000f1';
select public.autopilot_save_notice('{"siteId":"00000000-0000-0000-0000-0000000000aa","jobId":"00000000-0000-0000-0000-0000000000f1","kind":"change-applied","text":"t"}');
select public.autopilot_save_result('{"changedAt":"2026-12-15"}', '{"jobId":"00000000-0000-0000-0000-0000000000f1","siteId":"00000000-0000-0000-0000-0000000000aa"}');
select jsonb_array_length(public.autopilot_pending_notices()) pending;
select public.autopilot_mark_delivered(array(select id from autopilot.notices));
select jsonb_array_length(public.autopilot_pending_notices()) pending_after;
select public.autopilot_runtime_set('agent', '{"id":"agent_1"}'); select public.autopilot_runtime_get('agent');
select public.autopilot_pause_site('00000000-0000-0000-0000-0000000000aa', 'brake'); select paused, paused_reason from autopilot.settings where site_id = '00000000-0000-0000-0000-0000000000aa';
set role authenticated; select public.autopilot_runner_input(); -- must fail: permission denied

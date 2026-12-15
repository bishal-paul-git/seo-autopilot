-- Local check of 0007 after check-local, check-results-local, check-portal-local and check-runner-local (same database).
-- Proves: an agency owner sets controls; auto is refused without the edge route; a client user cannot manage; Apply,
-- Dismiss, Undo record requests the runner reads; the edge undo removes a job's overrides and restores what it replaced;
-- weekly input lists agency and client recipients; the client view shows before/after only for applied changes.
\set ON_ERROR_STOP off
reset test.uid;
alter table public.audit_log add column if not exists site_id uuid, add column if not exists data jsonb;
alter table public.sites add column if not exists org_id uuid;
\i 0002_edge_overrides.sql
\i 0003_edge_writer_functions.sql
\i 0007_controls_and_actions.sql
\set ON_ERROR_STOP off
-- Agency owner (user 2) of the site's organisation.
set test.uid = '00000000-0000-0000-0000-000000000002';
select public.autopilot_set_site_controls('00000000-0000-0000-0000-0000000000aa', 'report-only', false, 'Owner@Agency.test', true) as set_ok;
select public.autopilot_set_site_controls('00000000-0000-0000-0000-0000000000aa', 'auto'); -- must fail: no edge route
select public.autopilot_set_site_controls('00000000-0000-0000-0000-0000000000aa', null, null, 'not-an-email'); -- must fail
reset test.uid;
update autopilot.settings set edge_enabled = true where site_id = '00000000-0000-0000-0000-0000000000aa';
set test.uid = '00000000-0000-0000-0000-000000000002';
select public.autopilot_set_site_controls('00000000-0000-0000-0000-0000000000aa', 'auto') as auto_ok;
select public.autopilot_set_site_controls('00000000-0000-0000-0000-0000000000aa', 'report-only', null, '') as notify_cleared;
select public.autopilot_set_ai_budget('00000000-0000-0000-0000-0000000000aa', 5); -- must fail: platform admins only
-- A proposal to apply and one to dismiss.
reset test.uid;
insert into autopilot.jobs (id, site_id, type, status, why, changes) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000aa', 'titles-meta', 'proposed', 'better title', '[{"url":"https://acme.test/p","field":"title","before":"Old","after":"New"}]'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000aa', 'titles-meta', 'proposed', 'meh', '[{"url":"https://acme.test/q","field":"title","before":"A","after":"B"}]');
set test.uid = '00000000-0000-0000-0000-000000000002';
select public.autopilot_request_action('00000000-0000-0000-0000-0000000000e1', 'apply') apply_ok;
select public.autopilot_request_action('00000000-0000-0000-0000-0000000000e2', 'dismiss') dismiss_ok;
select public.autopilot_request_action('00000000-0000-0000-0000-0000000000e2', 'apply'); -- must fail: dismissed
select public.autopilot_request_action('00000000-0000-0000-0000-0000000000e1', 'undo'); -- must fail: not applied
select (select count(*) from jsonb_array_elements(v->'changes') c where c->>'requested' = 'apply') requested, v->'totals'->>'proposed' open_proposals, v->>'canManage' can_manage, v->'settings' settings
  from (select public.autopilot_site_view('00000000-0000-0000-0000-0000000000aa') v) x;
-- Client user 3 was revoked in check-portal-local; add user 5 as a client of the site.
reset test.uid;
insert into auth.users values ('00000000-0000-0000-0000-000000000005', 'cleo@client.test');
insert into public.client_members values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000005');
set test.uid = '00000000-0000-0000-0000-000000000005';
select public.autopilot_request_action('00000000-0000-0000-0000-0000000000e1', 'apply'); -- must fail: clients cannot manage
select public.autopilot_set_site_controls('00000000-0000-0000-0000-0000000000aa', 'off'); -- must fail
select v->>'canManage' client_can_manage, v::text like '%better title%' sees_proposal, v::text like '%Owner@%' sees_notify
  from (select public.autopilot_site_view('00000000-0000-0000-0000-0000000000aa') v) x;
-- Runner side.
reset test.uid;
select jsonb_array_length(q) queued, q->0->>'action' action, q->0->'site'->>'edgeEnabled' edge from (select public.autopilot_action_queue() q) x;
select public.autopilot_clear_request('00000000-0000-0000-0000-0000000000e1', 'applied by test');
select jsonb_array_length(public.autopilot_action_queue()) queued_after_clear;
update autopilot.jobs set status = 'applied', applied_at = now() where id = '00000000-0000-0000-0000-0000000000e1';
select public.autopilot_request_undo('00000000-0000-0000-0000-0000000000e1', 'watch: worse than the rest of the site');
select requested, request_reason, watch_verdict from autopilot.jobs where id = '00000000-0000-0000-0000-0000000000e1';
-- Edge undo: job e1 replaced an older override; undo removes e1's and restores the older one.
insert into autopilot.edge_overrides (id, site_id, job_id, page_key, url, field, before, after, removed_at, removed_reason) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000aa', null, 'acme.test/p', 'https://acme.test/p', 'title', 'Orig', 'Older', now(), 'replaced by job 00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000aa', '00000000-0000-0000-0000-0000000000e1', 'acme.test/p', 'https://acme.test/p', 'title', 'Older', 'New', null, null);
select public.autopilot_edge_undo_job('00000000-0000-0000-0000-0000000000e1', 'undone') removed;
select id, removed_at is null active from autopilot.edge_overrides where page_key = 'acme.test/p' order by id;
select jsonb_array_length(w) sites, w->0->'agency' agency, w->0->'clients' clients, jsonb_array_length(w->0->'records') records
  from (select public.autopilot_weekly_input(current_date - 7, current_date) w) x;
select public.autopilot_report_sent(current_date - 7, current_date - 1, 'Staff@Agency.test', '{}', 's');
select public.autopilot_report_sent(current_date - 7, current_date - 1, 'staff@agency.test', '{}', 's');
select public.autopilot_reports_sent(current_date - 7) sent;
select jsonb_array_length(public.autopilot_open_results()) open_result_sites;

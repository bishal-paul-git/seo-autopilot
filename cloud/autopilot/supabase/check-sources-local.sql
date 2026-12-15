-- Local check of 0008 after check-local, check-results-local, check-portal-local, check-runner-local and
-- check-controls-local (same database). Proves: the runner stores site data and reads it back with the extra live
-- reports; agency staff see Bing queries and crawler error paths, a client user sees crawler totals only; anyone else
-- and the runner functions from a signed-in user are refused.
\set ON_ERROR_STOP off
reset test.uid;
\i 0008_site_data.sql
insert into public.site_memory (site_id, kind, key, value) values ('00000000-0000-0000-0000-0000000000aa', 'report', 'analytics', '{"pages":[{"path":"/p","users":3}]}');
select public.autopilot_save_site_data('00000000-0000-0000-0000-0000000000aa', 'crawlers', '{"from":"2026-12-08","to":"2026-12-14","totals":{"search":5},"crawlers":[{"bot":"Google","hits":5}],"errorPaths":[{"status":404,"path":"/gone"}]}');
select public.autopilot_save_site_data('00000000-0000-0000-0000-0000000000aa', 'bing', '{"totals":{"clicks":1},"queries":[{"query":"secret query"}]}');
select public.autopilot_save_site_data('00000000-0000-0000-0000-0000000000aa', 'bing', '{"totals":{"clicks":2},"queries":[{"query":"secret query"}]}');
select public.autopilot_save_site_data('00000000-0000-0000-0000-0000000000aa', 'other', '{}'); -- must fail: unknown source
select x->'reports'->'analytics'->'pages'->0->>'users' analytics_users, x->'siteData'->'bing'->'totals'->>'clicks' bing_clicks, x->'siteData'->'crawlers' ? 'fetchedAt' has_fetched_at, x->'reports' ? 'audit' has_audit
  from jsonb_array_elements(public.autopilot_runner_input()->'sites') x where x->'site'->>'id' = '00000000-0000-0000-0000-0000000000aa';
set test.uid = '00000000-0000-0000-0000-000000000002';
select v::text like '%secret query%' agency_sees_queries, v::text like '%/gone%' agency_sees_errors from public.autopilot_site_sources('00000000-0000-0000-0000-0000000000aa') v;
set test.uid = '00000000-0000-0000-0000-000000000005';
select v::text like '%secret query%' client_sees_queries, v::text like '%/gone%' client_sees_errors, v->'crawlers'->'totals'->>'search' client_search from public.autopilot_site_sources('00000000-0000-0000-0000-0000000000aa') v;
set test.uid = '00000000-0000-0000-0000-000000000004';
select public.autopilot_site_sources('00000000-0000-0000-0000-0000000000aa'); -- must fail: not allowed
reset test.uid;
set role authenticated; select public.autopilot_save_site_data('00000000-0000-0000-0000-0000000000aa', 'bing', '{}'); -- must fail: permission denied
reset role;

-- Local check of 0009 after check-sources-local (same database): the weekly input carries site data without Bing's
-- query list, and a signed-in user still cannot call it.
\set ON_ERROR_STOP off
reset test.uid;
\i 0009_weekly_sources.sql
select w->'siteData'->'bing'->'totals'->>'clicks' bing_clicks, w->'siteData'->'bing' ? 'queries' has_queries,
  w->'siteData'->'crawlers'->'errorPaths'->0->>'path' error_path, w->'siteData'->'crawlers' ? 'fetchedAt' has_fetched_at
  from jsonb_array_elements(public.autopilot_weekly_input(current_date - 7, current_date)) w where w->'site'->>'id' = '00000000-0000-0000-0000-0000000000aa';
set role authenticated; select public.autopilot_weekly_input(current_date - 7, current_date); -- must fail: permission denied
reset role;

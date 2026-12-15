-- Local check of 0010 after check-weekly-sources-local (same database): the runner can save a crawler-alert notice and
-- it is listed as pending; an unknown kind is still refused.
\set ON_ERROR_STOP off
reset test.uid;
\i 0010_crawler_alert_notice.sql
select public.autopilot_save_notice('{"siteId":"00000000-0000-0000-0000-0000000000aa","kind":"crawler-alert","text":"Meta AI was refused on 616 of 993 fetches"}');
select count(*) crawler_alerts_pending from jsonb_array_elements(public.autopilot_pending_notices()) n where n->>'kind' = 'crawler-alert';
select public.autopilot_save_notice('{"siteId":"00000000-0000-0000-0000-0000000000aa","kind":"made-up","text":"x"}'); -- must fail: check constraint

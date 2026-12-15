-- D99: a new notice kind, crawler-alert: a search engine or AI assistant was refused on a fifth or more of its fetches
-- (or Google/Bing got server errors, or Google stopped fetching). Written by the runner's weekly sources step through
-- autopilot_save_notice; emailed the same day like the other urgent notices.
alter table autopilot.notices drop constraint notices_kind_check;
alter table autopilot.notices add constraint notices_kind_check
  check (kind in ('change-applied', 'change-undone', 'job-error', 'site-paused', 'stop-switch', 'crawler-alert'));

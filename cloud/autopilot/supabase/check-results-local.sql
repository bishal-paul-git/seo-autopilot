-- Local check of 0004 after check-local.sql (stubs + 0001) in the same database.
\i 0004_results.sql
insert into autopilot.jobs (id, site_id, type, status, changes, applied_at) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000aa', 'titles-meta', 'applied', '[]', now());
insert into autopilot.results (job_id, site_id, entry, changed_on) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000aa', '{"pages":["https://example.com/a"]}', current_date);
update autopilot.results set label = 'win', status = 'closed';
select label, status from autopilot.results;
insert into autopilot.reports (period_from, period_to, recipient, subject) values ('2026-12-07', '2026-12-13', 'o@example.com', 'x');
-- The same week to the same address again must fail.
insert into autopilot.reports (period_from, period_to, recipient, subject) values ('2026-12-07', '2026-12-13', 'o@example.com', 'x');

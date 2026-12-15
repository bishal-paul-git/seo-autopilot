-- Local check of 0002 after check-local.sql's stubs and 0001 (run check-local.sql first in the same database, or see README).
\i 0002_edge_overrides.sql
update autopilot.settings set paused = false where site_id is null; -- check-local.sql leaves the stop switch on
insert into autopilot.settings (site_id, mode) values ('00000000-0000-0000-0000-0000000000aa', 'off') on conflict (site_id) do nothing;
insert into autopilot.edge_overrides (site_id, page_key, url, field, before, after)
  values ('00000000-0000-0000-0000-0000000000aa', 'example.com/a', 'https://example.com/a', 'title', 'Old', 'New');
-- Edge off for the site: nothing served.
select count(*) as served_while_off from public.autopilot_edge_overrides('example.com/a');
update autopilot.settings set edge_enabled = true where site_id = '00000000-0000-0000-0000-0000000000aa';
select * from public.autopilot_edge_overrides('example.com/a');
-- Stop switch: nothing served.
update autopilot.settings set paused = true where site_id is null;
select count(*) as served_while_stopped from public.autopilot_edge_overrides('example.com/a');
update autopilot.settings set paused = false where site_id is null;
-- Undo.
update autopilot.edge_overrides set removed_at = now() where page_key = 'example.com/a';
select count(*) as served_after_undo from public.autopilot_edge_overrides('example.com/a');
-- A second active title for the same page must fail.
insert into autopilot.edge_overrides (site_id, page_key, url, field, after) values ('00000000-0000-0000-0000-0000000000aa', 'example.com/b', 'https://example.com/b', 'title', 'x');
insert into autopilot.edge_overrides (site_id, page_key, url, field, after) values ('00000000-0000-0000-0000-0000000000aa', 'example.com/b', 'https://example.com/b', 'title', 'y');

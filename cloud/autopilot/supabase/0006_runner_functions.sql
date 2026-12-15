-- The scheduled runner's door into the database (D92). The autopilot schema stays unexposed to the REST API; the runner
-- Worker (service role key) calls only these functions. Nothing here is callable by anon or signed-in users.
--   autopilot_runner_input()            sites to run: live websites with a settings row whose mode is not off, each with
--                                       its settings, today's ledger, the last 7 days' page changes and the stored
--                                       search_console and audit reports; plus the global record.
--   autopilot_save_job(record)          one job record (runner.mjs runJob shape), insert or update by id.
--   autopilot_save_notice(notice)       one notice.
--   autopilot_save_result(entry, rec)   the results entry of an applied change.
--   autopilot_pause_site(site, reason)  pauses one site (failure brake).
--   autopilot_pending_notices()         undelivered notices with the site's name.
--   autopilot_mark_delivered(ids)       after a successful send.
--   autopilot_runtime_get/set(key)      small key/value store for the runner (agent and environment ids).

create table if not exists autopilot.runtime (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
alter table autopilot.runtime enable row level security;
grant select, insert, update on autopilot.runtime to service_role;

create or replace function public.autopilot_runner_input()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'global', (select to_jsonb(g) from autopilot.settings g where g.site_id is null),
    'sites', coalesce((select jsonb_agg(jsonb_build_object(
      'site', jsonb_build_object('id', s.id, 'name', s.name, 'url', s.url, 'host', regexp_replace(lower(split_part(split_part(s.url, '://', 2), '/', 1)), '^www\.', '')),
      'settings', to_jsonb(st),
      'ledger', jsonb_build_object(
        'jobsStarted', coalesce(l.jobs_started, 0), 'aiUsd', coalesce(l.ai_usd, 0), 'changes', coalesce(l.changes, 0), 'failures', coalesce(l.failures, 0),
        'types', coalesce((select jsonb_agg(j.type) from autopilot.jobs j where j.site_id = s.id and j.started_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'), '[]'::jsonb),
        'pageChanges', coalesce((select jsonb_agg(jsonb_build_object('url', c->>'url', 'at', j.applied_at)) from autopilot.jobs j, jsonb_array_elements(j.changes) c
          where j.site_id = s.id and j.status = 'applied' and j.applied_at > now() - interval '7 days' and c ? 'url'), '[]'::jsonb)),
      'reports', jsonb_build_object(
        'search_console', (select m.value from public.site_memory m where m.site_id = s.id and m.kind = 'report' and m.key = 'search_console' and m.superseded_at is null order by m.created_at desc limit 1),
        'audit', (select m.value from public.site_memory m where m.site_id = s.id and m.kind = 'report' and m.key = 'audit' and m.superseded_at is null order by m.created_at desc limit 1)))
      order by s.name)
      from public.sites s join autopilot.settings st on st.site_id = s.id
      left join autopilot.ledger_today l on l.site_id = s.id
      where s.status = 'live' and coalesce(st.mode, 'off') <> 'off'), '[]'::jsonb));
$$;

create or replace function public.autopilot_save_job(p jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into autopilot.jobs (id, site_id, type, status, evidence, changes, before, why, expected_effect, undo, reasons, usd, session_id, started_at, ended_at, applied_at, watch_until)
  values ((p->>'jobId')::uuid, (p->>'siteId')::uuid, p->>'type', p->>'status', coalesce(p->'evidence', '[]'), coalesce(p->'changes', '[]'), p->'before',
    p->>'why', p->>'expectedEffect', p->>'undo', coalesce(array(select jsonb_array_elements_text(coalesce(p->'reasons', '[]'))), '{}'),
    coalesce((p->>'usd')::numeric, 0), p->>'sessionId', coalesce((p->>'startedAt')::timestamptz, now()), (p->>'endedAt')::timestamptz,
    (p->>'appliedAt')::timestamptz, (p->>'watchUntil')::timestamptz)
  on conflict (id) do update set status = excluded.status, evidence = excluded.evidence, changes = excluded.changes, before = excluded.before,
    why = excluded.why, expected_effect = excluded.expected_effect, undo = excluded.undo, reasons = excluded.reasons, usd = excluded.usd,
    session_id = excluded.session_id, ended_at = excluded.ended_at, applied_at = excluded.applied_at, watch_until = excluded.watch_until;
$$;

create or replace function public.autopilot_save_notice(p jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into autopilot.notices (site_id, job_id, kind, text)
  values ((p->>'siteId')::uuid, (select j.id from autopilot.jobs j where j.id = (p->>'jobId')::uuid), p->>'kind', left(coalesce(p->>'text', ''), 4000));
$$;

create or replace function public.autopilot_save_result(p_entry jsonb, p_record jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into autopilot.results (job_id, site_id, entry, changed_on)
  values ((p_record->>'jobId')::uuid, (p_record->>'siteId')::uuid, p_entry, (p_entry->>'changedAt')::date)
  on conflict (job_id) do nothing;
$$;

create or replace function public.autopilot_pause_site(p_site uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update autopilot.settings set paused = true, paused_reason = left(p_reason, 500), updated_at = now() where site_id = p_site;
$$;

create or replace function public.autopilot_pending_notices()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'siteId', n.site_id, 'kind', n.kind, 'text', n.text, 'created_at', n.created_at,
    'siteName', (select s.name from public.sites s where s.id = n.site_id)) order by n.created_at), '[]'::jsonb)
  from autopilot.notices n where n.delivered_at is null and n.created_at > now() - interval '7 days';
$$;

create or replace function public.autopilot_mark_delivered(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update autopilot.notices set delivered_at = now() where id = any (p_ids) and delivered_at is null;
$$;

create or replace function public.autopilot_runtime_get(p_key text)
returns jsonb language sql stable security definer set search_path = '' as $$ select value from autopilot.runtime where key = p_key $$;
create or replace function public.autopilot_runtime_set(p_key text, p_value jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into autopilot.runtime (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value, updated_at = now();
$$;

revoke all on function public.autopilot_runner_input(), public.autopilot_save_job(jsonb), public.autopilot_save_notice(jsonb),
  public.autopilot_save_result(jsonb, jsonb), public.autopilot_pause_site(uuid, text), public.autopilot_pending_notices(),
  public.autopilot_mark_delivered(uuid[]), public.autopilot_runtime_get(text), public.autopilot_runtime_set(text, jsonb) from public, anon, authenticated;
grant execute on function public.autopilot_runner_input(), public.autopilot_save_job(jsonb), public.autopilot_save_notice(jsonb),
  public.autopilot_save_result(jsonb, jsonb), public.autopilot_pause_site(uuid, text), public.autopilot_pending_notices(),
  public.autopilot_mark_delivered(uuid[]), public.autopilot_runtime_get(text), public.autopilot_runtime_set(text, jsonb) to service_role;

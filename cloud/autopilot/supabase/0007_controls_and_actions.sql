-- D93 (owner decisions 2026-12-15): portal controls, Apply / Dismiss / Undo, weekly email to agency and clients,
-- results measurement and the watch. Needs 0001-0006.
--
-- Who may do what (owner's choice):
--   agency owners and admins of the site's organisation (and platform admins): mode (off / report-only / auto), pause,
--     the notice address, the weekly email switch, and Apply, Dismiss or Undo on a change;
--   platform admins only: the daily AI amount (autopilot_set_ai_budget, 0001).
-- A person's click only records a request; the runner (service role) does the work on its next tick and writes the
-- outcome. Nothing here edits a website.

alter table autopilot.jobs
  add column if not exists requested text check (requested is null or requested in ('apply', 'undo')),
  add column if not exists requested_by uuid references auth.users (id) on delete set null,
  add column if not exists requested_at timestamptz,
  add column if not exists request_reason text,
  add column if not exists dismissed_at timestamptz,
  add column if not exists dismissed_by uuid references auth.users (id) on delete set null;
create index if not exists jobs_requested on autopilot.jobs (requested_at) where requested is not null;

-- The weekly email for a site (agency staff and the site's client users). On unless switched off.
alter table autopilot.settings add column if not exists weekly_email boolean;

create or replace function private.can_manage_site(p_site uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or exists (select 1 from public.org_members m
    where m.org_id = private.site_org(p_site) and m.user_id = (select auth.uid()) and m.role in ('owner', 'admin'));
$$;

-- Portal: mode, pause, notice address ('' clears it), weekly email. Null leaves a value as it is.
create or replace function public.autopilot_set_site_controls(p_site uuid, p_mode text default null, p_paused boolean default null,
  p_notify text default null, p_weekly boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_edge boolean; v_email text := nullif(lower(trim(p_notify)), ''); r autopilot.settings;
begin
  if not private.can_manage_site(p_site) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_mode is not null and p_mode not in ('off', 'report-only', 'auto') then raise exception 'mode must be off, report-only or auto'; end if;
  select coalesce(s.edge_enabled, false) into v_edge from autopilot.settings s where s.site_id = p_site;
  if p_mode = 'auto' and not coalesce(v_edge, false) then
    raise exception 'auto needs the Cloudflare edge route for this website (Connect through Cloudflare first)';
  end if;
  if p_notify is not null and v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'notice address is not an email address'; end if;
  insert into autopilot.settings (site_id, mode, paused, paused_reason, notify, weekly_email, updated_by)
  values (p_site, p_mode, coalesce(p_paused, false), case when p_paused then 'paused in the portal' end,
    case when v_email is not null then jsonb_build_object('channel', 'email', 'to', v_email) end, p_weekly, (select auth.uid()))
  on conflict (site_id) do update set
    mode = coalesce(p_mode, autopilot.settings.mode),
    paused = coalesce(p_paused, autopilot.settings.paused),
    paused_reason = case when p_paused is null then autopilot.settings.paused_reason when p_paused then 'paused in the portal' end,
    notify = case when p_notify is null then autopilot.settings.notify when v_email is null then null else jsonb_build_object('channel', 'email', 'to', v_email) end,
    weekly_email = coalesce(p_weekly, autopilot.settings.weekly_email),
    updated_at = now(), updated_by = (select auth.uid())
  returning * into r;
  insert into public.audit_log (org_id, site_id, actor, action, target, data)
  values (private.site_org(p_site), p_site, (select auth.uid()), 'autopilot.controls', p_site::text,
    jsonb_strip_nulls(jsonb_build_object('mode', p_mode, 'paused', p_paused, 'notify', case when p_notify is not null then coalesce(v_email, '') end, 'weekly', p_weekly)));
  return jsonb_build_object('mode', r.mode, 'paused', r.paused, 'notify', r.notify->>'to', 'weekly', coalesce(r.weekly_email, true), 'edgeEnabled', r.edge_enabled);
end $$;

-- Portal: Apply or Dismiss a proposed change, Undo an applied one. Records the request; the runner acts on it.
create or replace function public.autopilot_request_action(p_job uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j autopilot.jobs;
begin
  select * into j from autopilot.jobs where id = p_job;
  if j.id is null or not private.can_manage_site(j.site_id) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_action = 'apply' then
    if j.status <> 'proposed' or j.dismissed_at is not null then raise exception 'only a proposed change can be applied'; end if;
    if j.started_at < now() - interval '14 days' then raise exception 'this proposal is older than 14 days; the page may have changed. Let a new job propose it again'; end if;
    update autopilot.jobs set requested = 'apply', requested_by = (select auth.uid()), requested_at = now(), request_reason = null where id = p_job;
  elsif p_action = 'undo' then
    if j.status <> 'applied' then raise exception 'only an applied change can be undone'; end if;
    update autopilot.jobs set requested = 'undo', requested_by = (select auth.uid()), requested_at = now(), request_reason = 'undone in the portal' where id = p_job;
  elsif p_action = 'dismiss' then
    if j.status <> 'proposed' then raise exception 'only a proposed change can be dismissed'; end if;
    update autopilot.jobs set dismissed_at = now(), dismissed_by = (select auth.uid()), requested = null, requested_at = null where id = p_job;
  elsif p_action = 'cancel' then
    update autopilot.jobs set requested = null, requested_by = null, requested_at = null, request_reason = null where id = p_job;
  else raise exception 'action must be apply, undo, dismiss or cancel';
  end if;
  insert into public.audit_log (org_id, site_id, actor, action, target)
  values (private.site_org(j.site_id), j.site_id, (select auth.uid()), 'autopilot.' || p_action, p_job::text);
  return jsonb_build_object('job', p_job, 'action', p_action);
end $$;

-- The portal's view of a site, now with each change's before/after, requests, and what this person may do.
create or replace function public.autopilot_site_view(p_site uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_agency boolean := private.is_member(private.site_org(p_site)) or private.is_platform_admin();
  v_client boolean := private.is_client_viewer(p_site);
  v_manage boolean := private.can_manage_site(p_site);
begin
  if not v_agency and not v_client then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'role', case when v_agency then 'agency' else 'client' end,
    'canManage', v_manage, 'canSetBudget', private.is_platform_admin(),
    'settings', (select jsonb_strip_nulls(jsonb_build_object('mode', coalesce(s.mode, g.mode, 'report-only'), 'paused', coalesce(s.paused, false) or coalesce(g.paused, false),
        'stopSwitch', coalesce(g.paused, false),
        'aiBudgetUsdPerDay', case when v_agency then s.ai_budget_usd_per_day end,
        'notify', case when v_agency then s.notify->>'to' end, 'weekly', coalesce(s.weekly_email, true),
        'edgeEnabled', coalesce(s.edge_enabled, false)))
      from autopilot.settings g left join autopilot.settings s on s.site_id = p_site where g.site_id is null),
    'changes', coalesce((select jsonb_agg(x.j order by x.t desc) from (
        select coalesce(j.applied_at, j.started_at) t, jsonb_strip_nulls(jsonb_build_object(
          'id', j.id, 'type', j.type, 'status', j.status, 'why', j.why, 'expectedEffect', j.expected_effect,
          'pages', (select coalesce(jsonb_agg(distinct c->>'url'), '[]'::jsonb) from jsonb_array_elements(j.changes) c where c ? 'url'),
          'changes', jsonb_array_length(j.changes),
          'detail', (select coalesce(jsonb_agg(jsonb_build_object('url', c->>'url', 'field', c->>'field', 'before', left(c->>'before', 400), 'after', left(c->>'after', 400))), '[]'::jsonb)
                     from jsonb_array_elements(j.changes) c),
          'startedAt', j.started_at, 'appliedAt', j.applied_at,
          'watchUntil', j.watch_until, 'verdict', j.watch_verdict, 'result', r.label,
          'requested', case when v_agency then j.requested end, 'requestedAt', case when v_agency then j.requested_at end,
          'dismissed', case when v_agency and j.dismissed_at is not null then true end,
          'usd', case when v_agency then j.usd end, 'reasons', case when v_agency then to_jsonb(j.reasons) end,
          'undo', case when v_agency then j.undo end)) j
        from autopilot.jobs j left join autopilot.results r on r.job_id = j.id
        where j.site_id = p_site and (v_agency or j.status in ('applied', 'undone'))
        order by coalesce(j.applied_at, j.started_at) desc limit 100) x), '[]'::jsonb),
    'notices', coalesce((select jsonb_agg(jsonb_build_object('kind', n.kind, 'text', n.text, 'at', n.created_at) order by n.created_at desc) from (
        select * from autopilot.notices n where n.site_id = p_site
          and (v_agency or n.kind in ('change-applied', 'change-undone', 'site-paused'))
        order by n.created_at desc limit 50) n), '[]'::jsonb),
    'totals', (select jsonb_strip_nulls(jsonb_build_object(
        'applied', count(*) filter (where j.status = 'applied'), 'undone', count(*) filter (where j.status = 'undone'),
        'wins', count(*) filter (where r.label = 'win'), 'losses', count(*) filter (where r.label = 'loss'),
        'proposed', case when v_agency then count(*) filter (where j.status = 'proposed' and j.dismissed_at is null) end,
        'usd30d', case when v_agency then coalesce(sum(j.usd) filter (where j.started_at > now() - interval '30 days'), 0) end))
      from autopilot.jobs j left join autopilot.results r on r.job_id = j.id where j.site_id = p_site));
end;
$$;

-- Runner (service role only) ------------------------------------------------------------------------------------------

-- Requests waiting for the runner, oldest first, with what it needs to act.
create or replace function public.autopilot_action_queue(p_limit int default 5)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'requestedAt'), '[]'::jsonb) from (
    select jsonb_build_object('jobId', j.id, 'action', j.requested, 'reason', j.request_reason, 'requestedAt', j.requested_at,
      'type', j.type, 'status', j.status, 'changes', j.changes, 'why', j.why, 'before', j.before, 'appliedAt', j.applied_at,
      'site', jsonb_build_object('id', s.id, 'name', s.name, 'url', s.url, 'host', regexp_replace(lower(split_part(split_part(s.url, '://', 2), '/', 1)), '^www\.', ''),
        'edgeEnabled', coalesce(st.edge_enabled, false)),
      'settings', to_jsonb(st), 'stopSwitch', coalesce((select g.paused from autopilot.settings g where g.site_id is null), false)) x
    from autopilot.jobs j join public.sites s on s.id = j.site_id left join autopilot.settings st on st.site_id = j.site_id
    where j.requested is not null order by j.requested_at limit greatest(1, least(p_limit, 20))) q;
$$;

create or replace function public.autopilot_clear_request(p_job uuid, p_reason text default null)
returns void language sql security definer set search_path = '' as $$
  update autopilot.jobs set requested = null, requested_at = null,
    reasons = case when p_reason is null then reasons else reasons || p_reason end where id = p_job;
$$;

-- The outcome of a request: status, reason and, for an apply, the before state and dates. Clears the request. Unlike
-- autopilot_save_job it keeps the job's evidence, cost and session.
create or replace function public.autopilot_mark_job(p_job uuid, p_status text, p_reason text default null, p_before jsonb default null,
  p_applied_at timestamptz default null, p_watch_until timestamptz default null)
returns void language sql security definer set search_path = '' as $$
  update autopilot.jobs set status = p_status, reasons = case when p_reason is null then reasons else reasons || p_reason end,
    before = coalesce(p_before, before), applied_at = coalesce(p_applied_at, applied_at), watch_until = coalesce(p_watch_until, watch_until),
    ended_at = now(), requested = null, requested_at = null
  where id = p_job;
$$;

-- The watch asks for an undo of a change that did worse than the rest of the site.
create or replace function public.autopilot_request_undo(p_job uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update autopilot.jobs set requested = 'undo', requested_at = now(), request_reason = p_reason, watch_verdict = 'undo'
  where id = p_job and status = 'applied' and requested is null;
$$;

-- Undo a job's edge overrides: remove the active ones it wrote and bring back the ones it replaced.
create or replace function public.autopilot_edge_undo_job(p_job uuid, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update autopilot.edge_overrides set removed_at = now(), removed_reason = p_reason where job_id = p_job and removed_at is null;
  get diagnostics n = row_count;
  update autopilot.edge_overrides o set removed_at = null, removed_reason = null
  where o.removed_reason = 'replaced by job ' || p_job::text
    and not exists (select 1 from autopilot.edge_overrides a where a.page_key = o.page_key and a.field = o.field and a.removed_at is null and o.field <> 'jsonld');
  return n;
end $$;

-- Open results with what measuring them needs (property and the site's daily totals from the live system's reports).
create or replace function public.autopilot_open_results()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('siteId', s.id, 'siteName', s.name,
    'property', (select m.value->>'property' from public.site_memory m where m.site_id = s.id and m.kind = 'report' and m.key = 'search_console' and m.superseded_at is null order by m.created_at desc limit 1),
    'siteDaily', (select m.value->'daily' from public.site_memory m where m.site_id = s.id and m.kind = 'report' and m.key = 'history' and m.superseded_at is null order by m.created_at desc limit 1),
    'entries', (select jsonb_agg(r.entry) from autopilot.results r where r.site_id = s.id and r.status = 'open'),
    'undone', (select coalesce(jsonb_agg(r.job_id), '[]'::jsonb) from autopilot.results r join autopilot.jobs j on j.id = r.job_id
               where r.site_id = s.id and r.status = 'open' and j.status = 'undone'))), '[]'::jsonb)
  from public.sites s where exists (select 1 from autopilot.results r where r.site_id = s.id and r.status = 'open');
$$;

create or replace function public.autopilot_update_result(p_job uuid, p_entry jsonb)
returns void language sql security definer set search_path = '' as $$
  update autopilot.results set entry = p_entry,
    label = coalesce(nullif(p_entry->>'label', ''), label),
    status = case when p_entry->>'status' = 'closed' then 'closed' else 'open' end, updated_at = now()
  where job_id = p_job;
$$;

-- Weekly email input: every live site with autopilot settings and the weekly email on, its records and results for the
-- period, and who gets it: agency staff of the site's organisation, and the site's client users.
create or replace function public.autopilot_weekly_input(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'site', jsonb_build_object('id', s.id, 'name', s.name, 'url', s.url),
    'settings', to_jsonb(st),
    'records', coalesce((select jsonb_agg(jsonb_build_object('jobId', j.id, 'type', j.type, 'status', j.status, 'startedAt', j.started_at, 'appliedAt', j.applied_at,
        'changes', j.changes, 'why', j.why, 'reasons', to_jsonb(j.reasons), 'usd', j.usd))
      from autopilot.jobs j where j.site_id = s.id and j.started_at >= p_from and j.started_at < p_to + 1 and j.dismissed_at is null), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(r.entry || jsonb_build_object('label', r.label, 'status', r.status, 'updatedAt', r.updated_at))
      from autopilot.results r where r.site_id = s.id), '[]'::jsonb),
    'agency', coalesce((select jsonb_agg(distinct lower(u.email)) from public.org_members m join auth.users u on u.id = m.user_id
      where m.org_id = s.org_id and u.email is not null), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(distinct lower(u.email)) from public.client_members cm join auth.users u on u.id = cm.user_id
      where cm.client_id = s.client_id and u.email is not null), '[]'::jsonb)) order by s.name), '[]'::jsonb)
  from public.sites s join autopilot.settings st on st.site_id = s.id
  where s.status = 'live' and coalesce(st.weekly_email, true) and coalesce(st.mode, 'off') <> 'off';
$$;

create or replace function public.autopilot_reports_sent(p_from date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(r.recipient), '[]'::jsonb) from autopilot.reports r where r.period_from = p_from;
$$;

create or replace function public.autopilot_report_sent(p_from date, p_to date, p_recipient text, p_sites uuid[], p_subject text)
returns void language sql security definer set search_path = '' as $$
  insert into autopilot.reports (period_from, period_to, recipient, site_ids, subject) values (p_from, p_to, lower(p_recipient), coalesce(p_sites, '{}'), left(p_subject, 300))
  on conflict (period_from, recipient) do nothing;
$$;

-- Runner input gains each site's edge switch, so auto mode can use the write route.
create or replace function public.autopilot_runner_input()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'global', (select to_jsonb(g) from autopilot.settings g where g.site_id is null),
    'sites', coalesce((select jsonb_agg(jsonb_build_object(
      'site', jsonb_build_object('id', s.id, 'name', s.name, 'url', s.url, 'host', regexp_replace(lower(split_part(split_part(s.url, '://', 2), '/', 1)), '^www\.', ''),
        'edgeEnabled', coalesce(st.edge_enabled, false)),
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

do $$ declare f text; begin
  foreach f in array array['public.autopilot_action_queue(int)', 'public.autopilot_clear_request(uuid,text)', 'public.autopilot_mark_job(uuid,text,text,jsonb,timestamptz,timestamptz)', 'public.autopilot_request_undo(uuid,text)',
      'public.autopilot_edge_undo_job(uuid,text)', 'public.autopilot_open_results()', 'public.autopilot_update_result(uuid,jsonb)',
      'public.autopilot_weekly_input(date,date)', 'public.autopilot_reports_sent(date)', 'public.autopilot_report_sent(date,date,text,uuid[],text)',
      'public.autopilot_runner_input()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['public.autopilot_set_site_controls(uuid,text,boolean,text,boolean)', 'public.autopilot_request_action(uuid,text)', 'public.autopilot_site_view(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke all on function private.can_manage_site(uuid) from public, anon';
end $$;

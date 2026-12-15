-- 0008 (D96): free data sources for the new system. Needs 0001-0007.
--   autopilot.site_data                one row per website and source (crawlers, bing), replaced weekly by the runner.
--   autopilot_save_site_data()         runner (service role): store one source's latest answer.
--   autopilot_runner_input()           now also passes the live system's GA4, URL inspection, speed and priorities reports
--                                      and the site data, so the agent's search tool and the sources step see them.
--   autopilot_site_sources(site)       portal: what search engines and AI assistants did on the site last week. Agency
--                                      staff and the site's client users; Bing queries and error paths for agency staff.

create table if not exists autopilot.site_data (
  site_id uuid not null,
  source text not null check (source in ('crawlers', 'bing')),
  value jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (site_id, source)
);
alter table autopilot.site_data enable row level security;
grant select, insert, update on autopilot.site_data to service_role;

create or replace function public.autopilot_save_site_data(p_site uuid, p_source text, p_value jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into autopilot.site_data (site_id, source, value, fetched_at) values (p_site, p_source, p_value, now())
  on conflict (site_id, source) do update set value = excluded.value, fetched_at = excluded.fetched_at;
$$;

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
      'reports', (select coalesce(jsonb_object_agg(k.key, (select m.value from public.site_memory m where m.site_id = s.id and m.kind = 'report' and m.key = k.key
          and m.superseded_at is null order by m.created_at desc limit 1)), '{}'::jsonb)
        from unnest(array['search_console', 'audit', 'analytics', 'inspect', 'speed', 'priorities']) k(key)),
      'siteData', coalesce((select jsonb_object_agg(d.source, d.value || jsonb_build_object('fetchedAt', d.fetched_at)) from autopilot.site_data d where d.site_id = s.id), '{}'::jsonb))
      order by s.name)
      from public.sites s join autopilot.settings st on st.site_id = s.id
      left join autopilot.ledger_today l on l.site_id = s.id
      where s.status = 'live' and coalesce(st.mode, 'off') <> 'off'), '[]'::jsonb));
$$;

create or replace function public.autopilot_site_sources(p_site uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_agency boolean := private.is_member(private.site_org(p_site)) or private.is_platform_admin();
  v_client boolean := private.is_client_viewer(p_site);
  c jsonb; b jsonb; c_at timestamptz; b_at timestamptz;
begin
  if not v_agency and not v_client then raise exception 'not allowed'; end if;
  select d.value, d.fetched_at into c, c_at from autopilot.site_data d where d.site_id = p_site and d.source = 'crawlers';
  select d.value, d.fetched_at into b, b_at from autopilot.site_data d where d.site_id = p_site and d.source = 'bing';
  return jsonb_strip_nulls(jsonb_build_object(
    'crawlers', case when c is not null then jsonb_build_object('fetchedAt', c_at, 'from', c->'from', 'to', c->'to', 'totals', c->'totals',
      'crawlers', c->'crawlers', 'notSeen', c->'notSeen', 'missing', c->'missing', 'note', c->'note',
      'errorPaths', case when v_agency then c->'errorPaths' end, 'error', case when v_agency then c->'error' end) end,
    'bing', case when b is not null then jsonb_build_object('fetchedAt', b_at, 'from', b->'from', 'to', b->'to', 'totals', b->'totals', 'crawl', b->'crawl',
      'missing', b->'missing', 'queries', case when v_agency then (select jsonb_agg(q) from (select q from jsonb_array_elements(b->'queries') q limit 15) x) end,
      'error', case when v_agency then b->'error' end) end));
end;
$$;

do $$ declare f text; begin
  foreach f in array array['public.autopilot_save_site_data(uuid,text,jsonb)', 'public.autopilot_runner_input()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  execute 'revoke all on function public.autopilot_site_sources(uuid) from public, anon';
  execute 'grant execute on function public.autopilot_site_sources(uuid) to authenticated';
end $$;

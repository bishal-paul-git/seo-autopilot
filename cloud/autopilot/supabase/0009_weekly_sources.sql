-- D98: the weekly email also reports the free sources (D96). autopilot_weekly_input gains each site's stored crawler
-- visits and Bing totals (not Bing's query or page lists: the email shows totals only). Same signature and grants.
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
      where cm.client_id = s.client_id and u.email is not null), '[]'::jsonb),
    'siteData', coalesce((select jsonb_object_agg(d.source, jsonb_strip_nulls(case d.source
        when 'crawlers' then jsonb_build_object('fetchedAt', d.fetched_at, 'from', d.value->'from', 'to', d.value->'to', 'totals', d.value->'totals',
          'crawlers', d.value->'crawlers', 'errorPaths', d.value->'errorPaths', 'notSeen', d.value->'notSeen', 'missing', d.value->'missing', 'error', d.value->'error')
        else jsonb_build_object('fetchedAt', d.fetched_at, 'from', d.value->'from', 'to', d.value->'to', 'totals', d.value->'totals', 'crawl', d.value->'crawl',
          'missing', d.value->'missing', 'error', d.value->'error') end))
      from autopilot.site_data d where d.site_id = s.id), '{}'::jsonb)) order by s.name), '[]'::jsonb)
  from public.sites s join autopilot.settings st on st.site_id = s.id
  where s.status = 'live' and coalesce(st.weekly_email, true) and coalesce(st.mode, 'off') <> 'off';
$$;

revoke all on function public.autopilot_weekly_input(date, date) from public, anon, authenticated;
grant execute on function public.autopilot_weekly_input(date, date) to service_role;

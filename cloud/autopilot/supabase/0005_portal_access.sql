-- Topic 6, drafted (D91): who sees the new system in the portal. NOT APPLIED: needs 0004 first, and the owner's go.
-- Reuses the live portal's access model (no new roles): agency staff are org_members of the site's organisation,
-- client users are client_members of the client the site is assigned to (public.sites.client_id).
--   autopilot_site_view(site)   agency staff: every job with cost, reasons and undo; settings; notices.
--                               client users: only changes that reached the website (applied or undone), their result,
--                               and the notices about them. Never cost, AI budget, errors or proposals.
--   agency_clients(org)         agency staff: each client with its websites, people, pending invites and open requests,
--                               plus the websites not assigned to a client. One call for the Clients page.
--   revoke_client_user(c, e)    agency staff: removes a person's access (membership and invite) to one client.
-- Nothing here writes to the autopilot tables; the job runner (service role) stays their only writer.

create or replace function public.autopilot_site_view(p_site uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_agency boolean := private.is_member(private.site_org(p_site)) or private.is_platform_admin();
  v_client boolean := private.is_client_viewer(p_site);
begin
  if not v_agency and not v_client then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'role', case when v_agency then 'agency' else 'client' end,
    'settings', (select jsonb_build_object('mode', coalesce(s.mode, g.mode, 'report-only'), 'paused', coalesce(s.paused, false) or coalesce(g.paused, false),
        'aiBudgetUsdPerDay', case when v_agency then s.ai_budget_usd_per_day end)
      from autopilot.settings g left join autopilot.settings s on s.site_id = p_site where g.site_id is null),
    'changes', coalesce((select jsonb_agg(x.j order by x.t desc) from (
        select coalesce(j.applied_at, j.started_at) t, jsonb_strip_nulls(jsonb_build_object(
          'id', j.id, 'type', j.type, 'status', j.status, 'why', j.why, 'expectedEffect', j.expected_effect,
          'pages', (select coalesce(jsonb_agg(distinct c->>'url'), '[]'::jsonb) from jsonb_array_elements(j.changes) c where c ? 'url'),
          'changes', jsonb_array_length(j.changes), 'startedAt', j.started_at, 'appliedAt', j.applied_at,
          'watchUntil', j.watch_until, 'verdict', j.watch_verdict, 'result', r.label,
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
        'proposed', case when v_agency then count(*) filter (where j.status = 'proposed') end,
        'usd30d', case when v_agency then coalesce(sum(j.usd) filter (where j.started_at > now() - interval '30 days'), 0) end))
      from autopilot.jobs j left join autopilot.results r on r.job_id = j.id where j.site_id = p_site));
end;
$$;

create or replace function public.agency_clients(p_org uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'org', jsonb_build_object('id', o.id, 'name', o.name, 'role', m.role),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'createdAt', c.created_at,
        'sites', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'url', s.url, 'status', s.status) order by s.name) from public.sites s where s.client_id = c.id), '[]'::jsonb),
        'members', coalesce((select jsonb_agg(u.email order by u.email) from public.client_members cm join auth.users u on u.id = cm.user_id where cm.client_id = c.id), '[]'::jsonb),
        'invites', coalesce((select jsonb_agg(i.email order by i.email) from public.client_invites i where i.client_id = c.id and i.accepted_at is null), '[]'::jsonb),
        'openRequests', (select count(*) from public.submissions sb join public.sites s on s.id = sb.site_id where s.client_id = c.id and sb.status not in ('accepted', 'rejected')))
      order by c.name) from public.clients c where c.org_id = o.id), '[]'::jsonb),
    'unassigned', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'url', s.url, 'status', s.status) order by s.name)
      from public.sites s where s.org_id = o.id and s.client_id is null), '[]'::jsonb)) order by o.name), '[]'::jsonb)
  from public.orgs o join public.org_members m on m.org_id = o.id and m.user_id = (select auth.uid())
  where p_org is null or o.id = p_org;
$$;

create or replace function public.revoke_client_user(p_client uuid, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.client_org(p_client); v_email text := lower(trim(p_email)); n_m int; n_i int;
begin
  if v_org is null or not private.is_member(v_org) then raise exception 'not allowed'; end if;
  delete from public.client_members cm using auth.users u where cm.client_id = p_client and u.id = cm.user_id and lower(u.email) = v_email;
  get diagnostics n_m = row_count;
  delete from public.client_invites i where i.client_id = p_client and lower(i.email) = v_email;
  get diagnostics n_i = row_count;
  insert into public.audit_log (org_id, actor, action, target) values (v_org, (select auth.uid()), 'client.revoke_user', p_client::text || ':' || v_email);
  return jsonb_build_object('members', n_m, 'invites', n_i);
end;
$$;

revoke all on function public.autopilot_site_view(uuid), public.agency_clients(uuid), public.revoke_client_user(uuid, text) from public, anon, authenticated;
grant execute on function public.autopilot_site_view(uuid), public.agency_clients(uuid), public.revoke_client_user(uuid, text) to authenticated;

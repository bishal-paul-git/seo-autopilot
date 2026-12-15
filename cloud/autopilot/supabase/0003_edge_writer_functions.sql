-- Topic 4 (D83): server-side write functions for autopilot.edge_overrides, so the job runner needs no Data API access
-- to the `autopilot` schema (the schema stays unexposed). Service role only. Used by makeRestStore() in
-- cloud/autopilot/src/edge-applier.mjs. Applied 2026-12-15 with 0001 and 0002 (owner go).

create or replace function public.autopilot_edge_active(p_key text, p_field text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from autopilot.edge_overrides where page_key = p_key and field = p_field and removed_at is null limit 1;
$$;

create or replace function public.autopilot_edge_insert(p_site uuid, p_job uuid, p_key text, p_url text, p_field text, p_before text, p_after text)
returns uuid language sql security definer set search_path = '' as $$
  insert into autopilot.edge_overrides (site_id, job_id, page_key, url, field, before, after)
  values (p_site, p_job, p_key, p_url, p_field, p_before, p_after) returning id;
$$;

create or replace function public.autopilot_edge_remove(p_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  update autopilot.edge_overrides set removed_at = now(), removed_reason = p_reason where id = p_id and removed_at is null;
$$;

create or replace function public.autopilot_edge_restore(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update autopilot.edge_overrides set removed_at = null, removed_reason = null where id = p_id;
$$;

do $$ declare f text; begin
  foreach f in array array['public.autopilot_edge_active(text,text)', 'public.autopilot_edge_insert(uuid,uuid,text,text,text,text,text)',
                           'public.autopilot_edge_remove(uuid,text)', 'public.autopilot_edge_restore(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

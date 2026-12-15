-- The agent-based system's own tables (D75: own schema, no change to live tables, functions or the Worker).
-- NOT APPLIED. Applying it to the production project is an owner-approved step. It only reads public.sites (by
-- foreign key) and private.is_platform_admin(); it alters nothing that exists.
--
-- Settings mirror src/autopilot/settings.mjs (DEFAULTS). The daily AI amount has no preset: null means not set
-- (owner, 2026-12-14). Every table has RLS on with no policies: only the service role (the job runner) and the
-- security-definer functions below reach them, until topic 6 decides what users and agencies see.

create schema if not exists autopilot;
revoke all on schema autopilot from public, anon, authenticated;
grant usage on schema autopilot to service_role;

-- One row with site_id null = the global record (stop switch and defaults); one row per site overrides it.
create table autopilot.settings (
  id uuid primary key default gen_random_uuid(),
  site_id uuid unique references public.sites (id) on delete cascade,
  mode text check (mode in ('off', 'report-only', 'auto')),
  ai_budget_usd_per_day numeric(10,2) check (ai_budget_usd_per_day is null or ai_budget_usd_per_day between 0.01 and 10000),
  per_job_usd numeric(6,2) check (per_job_usd is null or per_job_usd between 0.01 and 100),
  per_job_minutes int check (per_job_minutes is null or per_job_minutes between 1 and 240),
  jobs_per_day int check (jobs_per_day is null or jobs_per_day between 0 and 1000),
  changes_per_day int check (changes_per_day is null or changes_per_day between 0 and 1000),
  per_page_per_week int check (per_page_per_week is null or per_page_per_week between 0 and 1000),
  notice_jobs_per_day int check (notice_jobs_per_day is null or notice_jobs_per_day between 0 and 1000),
  failures_to_pause int check (failures_to_pause is null or failures_to_pause between 0 and 1000),
  watch_days int check (watch_days is null or watch_days between 0 and 1000),
  disabled_jobs text[] not null default '{}',
  notify jsonb check (notify is null or (notify->>'channel' = 'email' and notify->>'to' ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  paused boolean not null default false,
  paused_reason text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create unique index settings_one_global on autopilot.settings ((site_id is null)) where site_id is null;
insert into autopilot.settings (site_id) values (null); -- global record: everything at the code defaults, stop switch off

-- One row per job (topic 2, step 7). before holds the exact page state used for undo (topic 3, rule 7).
create table autopilot.jobs (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  type text not null,
  status text not null check (status in ('started', 'proposed', 'no-change', 'dropped', 'stopped', 'applied', 'undone', 'error')),
  evidence jsonb not null default '[]',
  changes jsonb not null default '[]',
  before jsonb,
  why text, expected_effect text, undo text,
  reasons text[] not null default '{}',
  usd numeric(10,4) not null default 0 check (usd >= 0),
  session_id text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  applied_at timestamptz,
  watch_until timestamptz,
  watch_verdict text check (watch_verdict is null or watch_verdict in ('watch', 'keep', 'undo'))
);
create index jobs_site_day on autopilot.jobs (site_id, started_at desc);

-- What happened and needs telling (undo, pause, Auto + notice changes). Delivered by email (D81, src/autopilot/notices.mjs);
-- delivered_at is set only after the send succeeds.
create table autopilot.notices (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references public.sites (id) on delete cascade,
  job_id uuid references autopilot.jobs (id) on delete set null,
  kind text not null check (kind in ('change-applied', 'change-undone', 'job-error', 'site-paused', 'stop-switch')),
  text text not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

alter table autopilot.settings enable row level security;
alter table autopilot.jobs enable row level security;
alter table autopilot.notices enable row level security;
grant select, insert, update on all tables in schema autopilot to service_role;

-- Today's ledger per site (UTC day), the input of src/autopilot/limits.mjs.
create view autopilot.ledger_today with (security_invoker = true) as
  select site_id,
         count(*)::int as jobs_started,
         coalesce(sum(usd), 0)::numeric(10,4) as ai_usd,
         coalesce(sum(jsonb_array_length(changes)) filter (where status = 'applied'), 0)::int as changes,
         count(*) filter (where status in ('dropped', 'stopped', 'undone', 'error'))::int as failures
    from autopilot.jobs
   where started_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
   group by site_id;
grant select on autopilot.ledger_today to service_role;

-- The owner sets a site's daily AI amount (or clears it with null). Platform admins only; the amount is validated
-- by the column check. Callable from the portal once a screen exists for it.
create or replace function public.autopilot_set_ai_budget(p_site uuid, p_usd numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into autopilot.settings (site_id, ai_budget_usd_per_day, updated_by) values (p_site, p_usd, (select auth.uid()))
  on conflict (site_id) do update set ai_budget_usd_per_day = excluded.ai_budget_usd_per_day, updated_at = now(), updated_by = excluded.updated_by;
end $$;
revoke all on function public.autopilot_set_ai_budget(uuid, numeric) from public, anon;
grant execute on function public.autopilot_set_ai_budget(uuid, numeric) to authenticated;

-- Stop switch: pauses every site at once (topic 3, rule 6). Platform admins only.
create or replace function public.autopilot_set_stop(p_on boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update autopilot.settings set paused = p_on, paused_reason = case when p_on then coalesce(p_reason, 'stop switch') end,
         updated_at = now(), updated_by = (select auth.uid()) where site_id is null;
  insert into autopilot.notices (kind, text) values ('stop-switch', case when p_on then 'Stop switch on: ' || coalesce(p_reason, '') else 'Stop switch off' end);
end $$;
revoke all on function public.autopilot_set_stop(boolean, text) from public, anon;
grant execute on function public.autopilot_set_stop(boolean, text) to authenticated;

-- Topic 4 (D83): the edge write route. The changes the Cloudflare edge Worker serves, one row per page and field.
-- NOT APPLIED. Applying it is an owner-approved step, like 0001.
--
-- Only the service role (the job runner, through cloud/autopilot/src/edge-applier.mjs) writes rows. The Worker reads
-- the active rows of one page through autopilot_edge_overrides(), which returns only what the live page shows anyway
-- (field, before, after), so it may be called with the publishable key. Undo = set removed_at; the row stays as history.

create table autopilot.edge_overrides (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites (id) on delete cascade,
  job_id uuid references autopilot.jobs (id) on delete set null,
  page_key text not null check (page_key ~ '^[a-z0-9.-]+/' and length(page_key) <= 2048),
  url text not null,
  field text not null check (field in ('title', 'meta_description', 'h1', 'jsonld')),
  before text,
  after text not null check (length(after) between 1 and 20000),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_reason text
);
-- At most one active override per page and replaced field (JSON-LD blocks may be several).
create unique index edge_overrides_one_active on autopilot.edge_overrides (page_key, field) where removed_at is null and field <> 'jsonld';
create index edge_overrides_key on autopilot.edge_overrides (page_key) where removed_at is null;
alter table autopilot.edge_overrides enable row level security;
grant select, insert, update on autopilot.edge_overrides to service_role;

-- Per-site switch for the edge route, separate from mode: the Worker serves nothing for a site whose edge is off.
alter table autopilot.settings add column edge_enabled boolean not null default false;

create or replace function public.autopilot_edge_overrides(p_key text)
returns table (field text, before text, after text)
language sql stable security definer set search_path = '' as $$
  select o.field, o.before, o.after
    from autopilot.edge_overrides o
    join autopilot.settings s on s.site_id = o.site_id and s.edge_enabled
   where o.page_key = p_key and o.removed_at is null
     and not exists (select 1 from autopilot.settings g where g.site_id is null and g.paused)
   order by o.created_at
   limit 20;
$$;
revoke all on function public.autopilot_edge_overrides(text) from public;
grant execute on function public.autopilot_edge_overrides(text) to anon, authenticated, service_role;

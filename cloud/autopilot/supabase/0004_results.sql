-- Topic 5, drafted (D89): results of applied changes and the weekly report log. NOT APPLIED: applying it to the
-- production project waits for the owner's agreement on topic 5. Only the service role reaches these tables (RLS on,
-- no policies), like the rest of the schema, until topic 6 decides what users and agencies see.

-- One scorecard entry per applied job (src/autopilot/results.mjs entryFor / measure). entry holds the frozen baseline
-- and each window's verdict, so nothing depends on Search Console keeping old data.
create table autopilot.results (
  job_id uuid primary key references autopilot.jobs (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  entry jsonb not null,
  label text not null default 'too_early' check (label in ('win', 'loss', 'flat', 'too_early', 'not_enough_data', 'undone')),
  status text not null default 'open' check (status in ('open', 'closed')),
  changed_on date not null,
  updated_at timestamptz not null default now()
);
create index results_open on autopilot.results (site_id, changed_on) where status = 'open';

-- One row per weekly email sent (src/autopilot/report.mjs weeklyEmails). Written only after the send succeeds; the
-- unique key stops a second send for the same week and address.
create table autopilot.reports (
  id uuid primary key default gen_random_uuid(),
  period_from date not null,
  period_to date not null check (period_to >= period_from),
  recipient text not null,
  site_ids uuid[] not null default '{}',
  subject text not null,
  sent_at timestamptz not null default now(),
  unique (period_from, recipient)
);

alter table autopilot.results enable row level security;
alter table autopilot.reports enable row level security;
grant select, insert, update on autopilot.results, autopilot.reports to service_role;

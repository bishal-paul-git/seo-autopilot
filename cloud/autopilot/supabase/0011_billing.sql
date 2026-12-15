-- D105 (owner, 2026-12-15): agencies pay Erudience through Stripe, in US dollars: a monthly plan with included
-- websites and an AI allowance; extra websites cost a fee each; AI above the allowance keeps running and is billed at
-- cost plus the plan's markup. Prices are data set by platform admins; no plan exists until one is created.
-- Needs 0001-0010 and the portal schema (orgs, org_members, sites, job_costs).
--
--   autopilot_plans()                       anyone signed in: the active plans (for the agency's Billing card)
--   autopilot_set_plan(p jsonb)             platform admins: create or change a plan (and its Stripe price ids)
--   autopilot_assign_plan(org, plan)        platform admins: put an agency on a plan by hand (pilot, invoices)
--   autopilot_billing(month)                agency staff: their plan, websites, AI used and the bill so far
--   autopilot_billing_all(month)            platform admins: the same for every agency
--   autopilot_billing_set_stripe(p jsonb)   runner (service role): Stripe customer, subscription and status
--   autopilot_billing_for_customer(cus)     runner: the agency behind a Stripe customer (webhooks)
--   autopilot_billing_checkout_input(org, plan)  runner: the plan's Stripe prices, website count and customer
--   autopilot_billing_meter_input()         runner: agencies with an active Stripe subscription and AI above the
--                                           allowance not yet reported; autopilot_billing_meter_done records it

create table if not exists autopilot.plans (
  id text primary key check (id ~ '^[a-z0-9-]{2,30}$'),
  name text not null check (length(name) between 2 and 60),
  monthly_cents integer not null check (monthly_cents between 0 and 10000000),
  sites_included integer not null check (sites_included between 0 and 10000),
  extra_site_cents integer not null default 0 check (extra_site_cents between 0 and 1000000),
  ai_included_cents integer not null default 0 check (ai_included_cents between 0 and 10000000),
  ai_markup_pct numeric(6,2) not null default 0 check (ai_markup_pct between 0 and 500),
  currency text not null default 'usd' check (currency = 'usd'),
  stripe_price_plan text, stripe_price_extra_site text, stripe_price_ai text,
  active boolean not null default false,
  sort integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table if not exists autopilot.agency_billing (
  org_id uuid primary key references public.orgs (id) on delete cascade,
  plan_id text references autopilot.plans (id),
  stripe_customer text unique,
  stripe_subscription text unique,
  status text not null default 'none' check (status in ('none', 'manual', 'incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'canceled')),
  period_start timestamptz, period_end timestamptz,
  ai_reported_cents integer not null default 0,          -- AI above the allowance already sent to Stripe this period
  ai_reported_period timestamptz,
  updated_at timestamptz not null default now()
);
alter table autopilot.plans enable row level security;
alter table autopilot.agency_billing enable row level security;
grant select, insert, update on autopilot.plans, autopilot.agency_billing to service_role;

-- AI cost recorded for an agency between two times, in cents: the live system's job costs and the new system's jobs.
create or replace function autopilot.ai_cents(p_org uuid, p_from timestamptz, p_to timestamptz)
returns integer language sql stable security definer set search_path = '' as $$
  select round(100 * (coalesce((select sum(c.usd) from public.job_costs c join public.sites s on s.id = c.site_id
                                 where s.org_id = p_org and c.at >= p_from and c.at < p_to), 0)
                    + coalesce((select sum(j.usd) from autopilot.jobs j join public.sites s on s.id = j.site_id
                                 where s.org_id = p_org and j.started_at >= p_from and j.started_at < p_to), 0)))::integer;
$$;

-- The bill: the same rule as src/autopilot/billing.mjs (monthBill).
create or replace function autopilot.bill_for(p autopilot.plans, p_sites integer, p_ai integer)
returns jsonb language sql immutable set search_path = '' as $$
  with x as (select greatest(0, p_sites - p.sites_included) es, greatest(0, p_ai - p.ai_included_cents) ao)
  select jsonb_build_object(
    'planCents', p.monthly_cents, 'extraSites', x.es, 'extraSiteCents', p.extra_site_cents, 'extraCents', x.es * p.extra_site_cents,
    'aiCents', p_ai, 'aiIncludedCents', p.ai_included_cents, 'aiOverCents', x.ao, 'aiLeftCents', greatest(0, p.ai_included_cents - p_ai),
    'aiOverBilledCents', round(x.ao * (1 + p.ai_markup_pct / 100))::integer,
    'totalCents', p.monthly_cents + x.es * p.extra_site_cents + round(x.ao * (1 + p.ai_markup_pct / 100))::integer)
  from x;
$$;

create or replace function autopilot.plan_json(p autopilot.plans)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'monthlyCents', p.monthly_cents, 'sitesIncluded', p.sites_included,
    'extraSiteCents', p.extra_site_cents, 'aiIncludedCents', p.ai_included_cents, 'aiMarkupPct', p.ai_markup_pct, 'active', p.active,
    'stripe', (p.stripe_price_plan is not null));
$$;

-- One agency's month. The period is the Stripe billing period when there is one, otherwise the calendar month.
create or replace function autopilot.billing_row(p_org uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b autopilot.agency_billing; p autopilot.plans; f timestamptz; t timestamptz; n integer; ai integer;
begin
  select * into b from autopilot.agency_billing where org_id = p_org;
  select * into p from autopilot.plans where id = b.plan_id;
  if p_month is null and b.period_start is not null and b.period_end > now() then f := b.period_start; t := b.period_end;
  else f := date_trunc('month', coalesce(p_month, now()::date)::timestamptz); t := f + interval '1 month'; end if;
  select count(*) into n from public.sites s where s.org_id = p_org;
  ai := autopilot.ai_cents(p_org, f, t);
  return jsonb_build_object('org', p_org, 'agency', (select o.name from public.orgs o where o.id = p_org),
    'from', f, 'to', t, 'sites', n, 'aiCents', ai, 'status', coalesce(b.status, 'none'),
    'plan', case when p.id is not null then autopilot.plan_json(p) end,
    'bill', case when p.id is not null then autopilot.bill_for(p, n, ai) end,
    'stripe', (b.stripe_subscription is not null));
end $$;

create or replace function public.autopilot_plans()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(autopilot.plan_json(p) order by p.sort, p.monthly_cents), '[]'::jsonb)
  from autopilot.plans p where p.active or private.is_platform_admin();
$$;

create or replace function public.autopilot_set_plan(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r autopilot.plans;
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into autopilot.plans (id, name, monthly_cents, sites_included, extra_site_cents, ai_included_cents, ai_markup_pct,
    stripe_price_plan, stripe_price_extra_site, stripe_price_ai, active, sort, updated_by)
  values (p->>'id', p->>'name', (p->>'monthlyCents')::int, (p->>'sitesIncluded')::int, coalesce((p->>'extraSiteCents')::int, 0),
    coalesce((p->>'aiIncludedCents')::int, 0), coalesce((p->>'aiMarkupPct')::numeric, 0),
    nullif(p->>'stripePricePlan', ''), nullif(p->>'stripePriceExtraSite', ''), nullif(p->>'stripePriceAi', ''),
    coalesce((p->>'active')::boolean, false), coalesce((p->>'sort')::int, 0), (select auth.uid()))
  on conflict (id) do update set name = excluded.name, monthly_cents = excluded.monthly_cents, sites_included = excluded.sites_included,
    extra_site_cents = excluded.extra_site_cents, ai_included_cents = excluded.ai_included_cents, ai_markup_pct = excluded.ai_markup_pct,
    stripe_price_plan = coalesce(excluded.stripe_price_plan, autopilot.plans.stripe_price_plan),
    stripe_price_extra_site = coalesce(excluded.stripe_price_extra_site, autopilot.plans.stripe_price_extra_site),
    stripe_price_ai = coalesce(excluded.stripe_price_ai, autopilot.plans.stripe_price_ai),
    active = excluded.active, sort = excluded.sort, updated_at = now(), updated_by = excluded.updated_by
  returning * into r; -- who changed it: updated_by (the audit log is per agency)
  return autopilot.plan_json(r);
end $$;

create or replace function public.autopilot_assign_plan(p_org uuid, p_plan text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_plan is not null and not exists (select 1 from autopilot.plans where id = p_plan) then raise exception 'no such plan'; end if;
  insert into autopilot.agency_billing (org_id, plan_id, status) values (p_org, p_plan, case when p_plan is null then 'none' else 'manual' end)
  on conflict (org_id) do update set plan_id = excluded.plan_id,
    status = case when autopilot.agency_billing.stripe_subscription is not null then autopilot.agency_billing.status else excluded.status end,
    updated_at = now();
  insert into public.audit_log (org_id, site_id, actor, action, target, data)
  values (p_org, null, (select auth.uid()), 'billing.assign', coalesce(p_plan, ''), '{}'::jsonb);
  return autopilot.billing_row(p_org, null);
end $$;

create or replace function public.autopilot_billing(p_month date default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(autopilot.billing_row(o.id, p_month) order by o.name), '[]'::jsonb)
  from public.orgs o where private.is_member(o.id);
$$;

create or replace function public.autopilot_billing_all(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(autopilot.billing_row(o.id, p_month) order by o.name), '[]'::jsonb) from public.orgs o);
end $$;

-- Runner (service role) only, from Stripe: checkout completed, subscription updated or deleted.
create or replace function public.autopilot_billing_set_stripe(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := (p->>'org')::uuid; v_start timestamptz := (p->>'periodStart')::timestamptz;
begin
  if v_org is null then raise exception 'org required'; end if;
  insert into autopilot.agency_billing (org_id, plan_id, stripe_customer, stripe_subscription, status, period_start, period_end)
  values (v_org, nullif(p->>'plan', ''), nullif(p->>'customer', ''), nullif(p->>'subscription', ''), coalesce(p->>'status', 'incomplete'), v_start, (p->>'periodEnd')::timestamptz)
  on conflict (org_id) do update set
    plan_id = coalesce(excluded.plan_id, autopilot.agency_billing.plan_id),
    stripe_customer = coalesce(excluded.stripe_customer, autopilot.agency_billing.stripe_customer),
    stripe_subscription = coalesce(excluded.stripe_subscription, autopilot.agency_billing.stripe_subscription),
    status = excluded.status,
    period_start = coalesce(excluded.period_start, autopilot.agency_billing.period_start),
    period_end = coalesce(excluded.period_end, autopilot.agency_billing.period_end),
    -- a new period starts the AI report again from zero
    ai_reported_cents = case when excluded.period_start is distinct from autopilot.agency_billing.ai_reported_period and excluded.period_start is not null then 0 else autopilot.agency_billing.ai_reported_cents end,
    ai_reported_period = coalesce(excluded.period_start, autopilot.agency_billing.ai_reported_period),
    updated_at = now();
  insert into public.audit_log (org_id, site_id, actor, action, target, data)
  values (v_org, null, null, 'billing.stripe', coalesce(p->>'subscription', ''), jsonb_build_object('status', p->>'status', 'plan', p->>'plan'));
  return autopilot.billing_row(v_org, null);
end $$;

create or replace function public.autopilot_billing_for_customer(p_customer text)
returns uuid language sql stable security definer set search_path = '' as $$
  select org_id from autopilot.agency_billing where stripe_customer = p_customer;
$$;

create or replace function public.autopilot_billing_meter_input()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select b.org_id as org, b.stripe_customer as customer, b.ai_reported_cents as reported, b.period_start as period,
      (autopilot.bill_for(p, (select count(*)::int from public.sites s where s.org_id = b.org_id), autopilot.ai_cents(b.org_id, b.period_start, b.period_end))->>'aiOverCents')::int as over
    from autopilot.agency_billing b join autopilot.plans p on p.id = b.plan_id
    where b.status in ('active', 'trialing', 'past_due') and b.stripe_customer is not null and p.stripe_price_ai is not null
      and b.period_start is not null and b.period_end > now()) x
  where x.over > x.reported;
$$;

-- Runner: what Checkout needs for one agency and plan (Stripe price ids stay server-side).
create or replace function public.autopilot_billing_checkout_input(p_org uuid, p_plan text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plan', (select jsonb_build_object('id', p.id, 'sitesIncluded', p.sites_included, 'stripePricePlan', p.stripe_price_plan,
               'stripePriceExtraSite', p.stripe_price_extra_site, 'stripePriceAi', p.stripe_price_ai)
             from autopilot.plans p where p.id = p_plan and p.active),
    'sites', (select count(*)::int from public.sites s where s.org_id = p_org),
    'customer', (select b.stripe_customer from autopilot.agency_billing b where b.org_id = p_org),
    'subscribed', exists (select 1 from autopilot.agency_billing b where b.org_id = p_org and b.status in ('active', 'trialing', 'past_due')));
$$;

create or replace function public.autopilot_billing_meter_done(p_org uuid, p_reported integer)
returns void language sql security definer set search_path = '' as $$
  update autopilot.agency_billing set ai_reported_cents = greatest(ai_reported_cents, p_reported), updated_at = now() where org_id = p_org;
$$;

revoke all on function public.autopilot_plans(), public.autopilot_set_plan(jsonb), public.autopilot_assign_plan(uuid, text),
  public.autopilot_billing(date), public.autopilot_billing_all(date), public.autopilot_billing_set_stripe(jsonb),
  public.autopilot_billing_for_customer(text), public.autopilot_billing_meter_input(), public.autopilot_billing_meter_done(uuid, integer),
  public.autopilot_billing_checkout_input(uuid, text)
  from public, anon, authenticated;
revoke all on function autopilot.ai_cents(uuid, timestamptz, timestamptz), autopilot.billing_row(uuid, date) from public, anon, authenticated;
grant execute on function public.autopilot_plans(), public.autopilot_set_plan(jsonb), public.autopilot_assign_plan(uuid, text),
  public.autopilot_billing(date), public.autopilot_billing_all(date) to authenticated;
grant execute on function public.autopilot_billing_set_stripe(jsonb), public.autopilot_billing_for_customer(text), public.autopilot_billing_checkout_input(uuid, text),
  public.autopilot_billing_meter_input(), public.autopilot_billing_meter_done(uuid, integer) to service_role;

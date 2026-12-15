-- Local check of 0011 after the whole chain through check-crawler-alert-local (same database). Proves: plans are set by
-- platform admins only; agency staff see their own bill, nobody else's; the bill matches src/autopilot/billing.mjs
-- (plan, extra websites, AI above the allowance with markup); Stripe status and the meter input are runner-only.
\set ON_ERROR_STOP off
reset test.uid;
create table if not exists public.job_costs (id bigserial, org_id uuid, site_id uuid, job_id uuid, usd numeric, note text, at timestamptz default now());
alter table public.audit_log add column if not exists site_id uuid, add column if not exists data jsonb;
\i 0011_billing.sql
-- the agency (a0) has 2 websites (aa, ab); AI this month: live system $3.00 + new system jobs already in the chain
insert into public.job_costs (site_id, usd) values ('00000000-0000-0000-0000-0000000000aa', 3.00);
update autopilot.jobs set started_at = now();
set test.uid = '00000000-0000-0000-0000-000000000002';
select public.autopilot_set_plan('{"id":"agency","name":"Agency","monthlyCents":39900,"sitesIncluded":1}'); -- must fail: not allowed
select public.autopilot_plans() plans_member_before;
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.autopilot_set_plan('{"id":"agency","name":"Agency","monthlyCents":39900,"sitesIncluded":1,"extraSiteCents":3900,"aiIncludedCents":100,"aiMarkupPct":30,"active":true}');
select public.autopilot_set_plan('{"id":"hidden","name":"Hidden","monthlyCents":100,"sitesIncluded":1}');
select public.autopilot_assign_plan('00000000-0000-0000-0000-0000000000a0', 'agency')->'bill' admin_assign;
set test.uid = '00000000-0000-0000-0000-000000000002';
select jsonb_array_length(public.autopilot_plans()) member_sees_active_plans;
select x->>'sites' sites, x->>'aiCents' ai, x->'bill'->>'extraCents' extra, x->'bill'->>'aiOverCents' over_cents, x->'bill'->>'aiOverBilledCents' over_billed, x->'bill'->>'totalCents' total, x->>'status' status
  from jsonb_array_elements(public.autopilot_billing()) x;
select public.autopilot_billing_all(); -- must fail: not allowed
set test.uid = '00000000-0000-0000-0000-000000000004';
select public.autopilot_billing() outsider_sees;
reset test.uid;
select public.autopilot_billing_set_stripe('{"org":"00000000-0000-0000-0000-0000000000a0","customer":"cus_1","subscription":"sub_1","status":"active","plan":"agency","periodStart":"2026-12-01T00:00:00Z","periodEnd":"2099-01-01T00:00:00Z"}')->>'status' stripe_status;
select public.autopilot_billing_meter_input() meter_none_without_ai_price;
update autopilot.plans set stripe_price_ai = 'price_ai' where id = 'agency';
select public.autopilot_billing_meter_input() meter_input;
select public.autopilot_billing_meter_done('00000000-0000-0000-0000-0000000000a0', 999999);
select public.autopilot_billing_meter_input() meter_after_report;
select public.autopilot_billing_for_customer('cus_1') org_for_customer;
select public.autopilot_billing_checkout_input('00000000-0000-0000-0000-0000000000a0', 'agency') checkout_input;
select public.autopilot_billing_checkout_input('00000000-0000-0000-0000-0000000000a0', 'hidden')->'plan' inactive_plan_is_null;
set role authenticated; select public.autopilot_billing_checkout_input('00000000-0000-0000-0000-0000000000a0', 'agency'); -- must fail: permission denied
reset role;
set role authenticated; select public.autopilot_billing_set_stripe('{"org":"00000000-0000-0000-0000-0000000000a0","status":"canceled"}'); -- must fail: permission denied
reset role;

// What an agency owes for a month (D105). Pure: no network, no writes. Amounts are whole US cents.
// A plan is data that a platform admin sets (autopilot.plans); nothing here holds a price.
//   plan:  { monthlyCents, sitesIncluded, extraSiteCents, aiIncludedCents, aiMarkupPct }
//   usage: { sites, aiCents }   (websites in the agency at billing time; AI cost the system recorded that month)
// The AI above the allowance is billed at cost plus the plan's markup ("keep running, bill the extra", owner D105).
// The same rule lives in SQL (autopilot.bill_for) for the portal; test/autopilot.test.mjs keeps both in step.

const int = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

export function monthBill(plan, usage) {
  if (!plan) return null;
  const sites = int(usage?.sites), aiCents = int(usage?.aiCents);
  const extraSites = Math.max(0, sites - int(plan.sitesIncluded));
  const aiOverCents = Math.max(0, aiCents - int(plan.aiIncludedCents));
  const markup = Math.max(0, Number(plan.aiMarkupPct) || 0);
  const lines = [
    { kind: "plan", label: "Plan", cents: int(plan.monthlyCents) },
    { kind: "extra-sites", label: "Extra websites", qty: extraSites, unitCents: int(plan.extraSiteCents), cents: extraSites * int(plan.extraSiteCents) },
    { kind: "ai-over", label: "AI above the allowance", aiOverCents, cents: Math.round(aiOverCents * (1 + markup / 100)) },
  ];
  return { lines, totalCents: lines.reduce((a, l) => a + l.cents, 0), extraSites, aiCents, aiOverCents,
    aiLeftCents: Math.max(0, int(plan.aiIncludedCents) - aiCents) };
}

/** The usage to report to Stripe for the AI meter: the AI cost above the allowance, in cents (the price carries the markup). */
export const meterCents = (plan, usage) => monthBill(plan, usage)?.aiOverCents ?? 0;

export const dollars = (cents) => `$${(int(cents) / 100).toFixed(2)}`;

// Stripe for agency billing (D105). Agencies pay Erudience by card through Stripe Checkout (subscription mode): the
// plan's monthly price, extra websites as a per-unit price (quantity = websites above the plan), and AI above the
// allowance as a metered price on a Stripe Billing Meter (one unit = one cent of AI cost; the unit price carries the
// markup). No Stripe SDK: plain HTTPS with fetch as a parameter, so tests run with mocks.
//
// Secrets (runner Worker): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. Vars: SUPABASE_PUBLISHABLE_KEY (to check who is
// asking, with their own sign-in), STRIPE_METER_EVENT (default below), PORTAL_URL. Without the secret key, billing
// endpoints answer 503 and the meter step is skipped.

export const METER_EVENT = "seo_autopilot_ai_cents";
const API = "https://api.stripe.com";

/** application/x-www-form-urlencoded with Stripe's bracket notation for nested objects and arrays. */
export function form(obj, prefix = "", out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(Array.isArray(v) ? Object.fromEntries(v.map((x, i) => [i, x])) : v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}

/** Checkout line items for a plan and a number of websites. Null when the plan has no Stripe price yet. */
export function checkoutItems(plan, sites) {
  if (!plan?.stripePricePlan) return null;
  const extra = Math.max(0, (sites | 0) - (plan.sitesIncluded | 0));
  const items = [{ price: plan.stripePricePlan, quantity: 1 }];
  if (plan.stripePriceExtraSite && extra > 0) items.push({ price: plan.stripePriceExtraSite, quantity: extra });
  if (plan.stripePriceAi) items.push({ price: plan.stripePriceAi }); // metered: no quantity
  return items;
}

export function makeStripe({ key, fetchImpl = fetch }) {
  const call = async (path, body, { idempotency } = {}) => {
    const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" };
    if (idempotency) headers["Idempotency-Key"] = idempotency;
    const r = await fetchImpl(`${API}${path}`, { method: "POST", headers, body: form(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`stripe ${path}: HTTP ${r.status} ${j?.error?.message || ""}`.trim());
    return j;
  };
  return {
    checkout: ({ org, plan, sites, customer, successUrl, cancelUrl }) => {
      const items = checkoutItems(plan, sites);
      if (!items) throw new Error("this plan has no Stripe price yet");
      return call("/v1/checkout/sessions", {
        mode: "subscription", line_items: items, client_reference_id: org, customer: customer || undefined,
        metadata: { org, plan: plan.id }, subscription_data: { metadata: { org, plan: plan.id } },
        success_url: successUrl, cancel_url: cancelUrl,
      });
    },
    portal: ({ customer, returnUrl }) => call("/v1/billing_portal/sessions", { customer, return_url: returnUrl }),
    // identifier makes a retried report count once in Stripe
    meter: ({ customer, value, identifier, eventName = METER_EVENT }) =>
      call("/v1/billing/meter_events", { event_name: eventName, identifier, payload: { stripe_customer_id: customer, value } }),
  };
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Stripe-Signature check (t=...,v1=...): HMAC-SHA256 of "t.body", within 5 minutes. */
export async function verifySignature(body, header, secret, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  if (!header || !secret) return false;
  const parts = String(header).split(",").map((x) => x.split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(nowSec - t) > tolerance) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${t}.${body}`)));
  return sigs.some((s) => s.length === want.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ want.charCodeAt(i)), 0) === 0);
}

const iso = (sec) => (sec ? new Date(sec * 1000).toISOString() : null);

/** A Stripe event as an autopilot_billing_set_stripe payload, or null for events billing does not use. */
export function billingUpdate(event) {
  const o = event?.data?.object || {};
  if (event?.type === "checkout.session.completed" && o.mode === "subscription") {
    const org = o.client_reference_id || o.metadata?.org;
    return org ? { org, plan: o.metadata?.plan || null, customer: o.customer, subscription: o.subscription, status: "incomplete" } : null;
  }
  if (/^customer\.subscription\.(created|updated|deleted)$/.test(event?.type || "")) {
    const org = o.metadata?.org;
    if (!org) return null;
    // Newer API versions keep the period on the subscription items.
    const item = o.items?.data?.[0] || {};
    const start = o.current_period_start || item.current_period_start, end = o.current_period_end || item.current_period_end;
    const known = ["incomplete", "trialing", "active", "past_due", "unpaid", "canceled"];
    const status = event.type.endsWith("deleted") ? "canceled" : known.includes(o.status) ? o.status : o.status === "incomplete_expired" ? "canceled" : "incomplete";
    return { org, plan: o.metadata?.plan || null, customer: o.customer, subscription: o.id, status, periodStart: iso(start), periodEnd: iso(end) };
  }
  return null;
}

/** Hourly: send AI cost above the allowance not yet reported to the Stripe meter, then record it. */
export async function meterStep({ db, stripe, eventName = METER_EVENT }) {
  const rows = (await db.rpc("autopilot_billing_meter_input")) || [];
  const sent = [];
  for (const r of rows) {
    const value = (r.over | 0) - (r.reported | 0);
    if (value <= 0) continue;
    // the identifier names the total reached, so a retry after a failed record is not counted twice
    await stripe.meter({ customer: r.customer, value, identifier: `ai-${r.org}-${r.period || ""}-${r.over}`, eventName });
    await db.rpc("autopilot_billing_meter_done", { p_org: r.org, p_reported: r.over });
    sent.push({ org: r.org, cents: value });
  }
  return { sent };
}

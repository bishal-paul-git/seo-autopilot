// Agency billing through Stripe (D105), with mocked Stripe and Supabase: form encoding, Checkout line items, webhook
// signatures and events, who may start Checkout, and the hourly meter report.
import test from "node:test";
import assert from "node:assert/strict";
import { form, checkoutItems, verifySignature, billingUpdate, meterStep, makeStripe } from "../src/stripe.mjs";
import worker from "../runner-worker/worker.mjs";

const hmac = async (secret, text) => {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
};
const PLAN = { id: "agency", sitesIncluded: 10, stripePricePlan: "price_plan", stripePriceExtraSite: "price_site", stripePriceAi: "price_ai" };

test("stripe: form encoding and Checkout line items", () => {
  assert.equal(form({ a: 1, b: { c: "x y" }, d: [{ p: "q" }], e: null }), "a=1&b%5Bc%5D=x%20y&d%5B0%5D%5Bp%5D=q");
  assert.deepEqual(checkoutItems(PLAN, 12), [{ price: "price_plan", quantity: 1 }, { price: "price_site", quantity: 2 }, { price: "price_ai" }]);
  assert.deepEqual(checkoutItems(PLAN, 3), [{ price: "price_plan", quantity: 1 }, { price: "price_ai" }]);
  assert.equal(checkoutItems({ id: "x", sitesIncluded: 1 }, 1), null);
});

test("stripe: webhook signature (right secret, wrong secret, old timestamp)", async () => {
  const body = '{"id":"evt_1"}', now = 1765800000;
  const header = `t=${now},v1=${await hmac("whsec_test", `${now}.${body}`)}`;
  assert.equal(await verifySignature(body, header, "whsec_test", now), true);
  assert.equal(await verifySignature(body, header, "whsec_other", now), false);
  assert.equal(await verifySignature(body + " ", header, "whsec_test", now), false);
  assert.equal(await verifySignature(body, header, "whsec_test", now + 1000), false);
  assert.equal(await verifySignature(body, null, "whsec_test", now), false);
});

test("stripe: events become billing updates; others are ignored", () => {
  assert.deepEqual(billingUpdate({ type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: "org1", metadata: { plan: "agency" }, customer: "cus_1", subscription: "sub_1" } } }),
    { org: "org1", plan: "agency", customer: "cus_1", subscription: "sub_1", status: "incomplete" });
  const sub = { id: "sub_1", customer: "cus_1", status: "active", metadata: { org: "org1", plan: "agency" }, items: { data: [{ current_period_start: 1765800000, current_period_end: 1768478400 }] } };
  assert.deepEqual(billingUpdate({ type: "customer.subscription.updated", data: { object: sub } }),
    { org: "org1", plan: "agency", customer: "cus_1", subscription: "sub_1", status: "active", periodStart: "2025-12-15T12:00:00.000Z", periodEnd: "2026-01-15T12:00:00.000Z" });
  assert.equal(billingUpdate({ type: "customer.subscription.deleted", data: { object: sub } }).status, "canceled");
  assert.equal(billingUpdate({ type: "invoice.paid", data: { object: {} } }), null);
  assert.equal(billingUpdate({ type: "customer.subscription.updated", data: { object: { ...sub, metadata: {} } } }), null);
});

test("stripe: the meter step reports only the new part, once, and records it", async () => {
  const calls = [], done = [];
  const db = { rpc: async (fn, args) => {
    if (fn === "autopilot_billing_meter_input") return [{ org: "o1", customer: "cus_1", reported: 100, over: 280, period: "2026-12-01T00:00:00Z" }, { org: "o2", customer: "cus_2", reported: 50, over: 50 }];
    if (fn === "autopilot_billing_meter_done") { done.push(args); return null; }
  } };
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return new Response('{"object":"billing.meter_event"}', { status: 200 }); };
  const r = await meterStep({ db, stripe: makeStripe({ key: "sk_test", fetchImpl }) });
  assert.deepEqual(r.sent, [{ org: "o1", cents: 180 }]);
  assert.equal(calls.length, 1); assert.equal(calls[0].url, "https://api.stripe.com/v1/billing/meter_events");
  assert.match(calls[0].init.body, /payload%5Bvalue%5D=180/); assert.match(calls[0].init.body, /payload%5Bstripe_customer_id%5D=cus_1/);
  assert.match(calls[0].init.body, /identifier=ai-o1-2026-12-01T00%3A00%3A00Z-280/);
  assert.deepEqual(done, [{ p_org: "o1", p_reported: 280 }]);
  // a Stripe error stops before recording, so the next tick tries again
  const db2 = { rpc: async (fn) => (fn === "autopilot_billing_meter_input" ? [{ org: "o1", customer: "c", reported: 0, over: 10 }] : assert.fail("recorded")) };
  await assert.rejects(meterStep({ db: db2, stripe: makeStripe({ key: "k", fetchImpl: async () => new Response('{"error":{"message":"no"}}', { status: 400 }) }) }), /HTTP 400 no/);
});

test("runner billing routes: not set up, sign-in, membership, Checkout, webhook", async () => {
  const base = { SUPABASE_URL: "https://db.test", PORTAL_URL: "https://seo.erudience.com" };
  const post = (path, body, headers = {}) => new Request(`https://runner.test${path}`, { method: "POST", headers: { origin: "https://seo.erudience.com", ...headers }, body });
  let r = await worker.fetch(post("/billing/checkout", "{}"), base);
  assert.equal(r.status, 503); assert.equal(r.headers.get("access-control-allow-origin"), "https://seo.erudience.com");
  r = await worker.fetch(new Request("https://runner.test/billing/checkout", { method: "OPTIONS", headers: { origin: "https://evil.test" } }), base);
  assert.equal(r.status, 204); assert.equal(r.headers.get("access-control-allow-origin"), null);

  const env = { ...base, STRIPE_SECRET_KEY: "sk_test", STRIPE_WEBHOOK_SECRET: "whsec_test", SUPABASE_SERVICE_KEY: "svc", SUPABASE_PUBLISHABLE_KEY: "pub" };
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), init });
    if (String(url).endsWith("/rpc/autopilot_billing")) {
      assert.equal(init.headers.apikey, "pub"); // the person's own sign-in, never the service key
      return init.headers.Authorization === "Bearer user-token-abcdefghijklmnop" ? new Response('[{"org":"org1"}]') : new Response("{}", { status: 401 });
    }
    if (String(url).endsWith("/rpc/autopilot_billing_checkout_input")) return new Response(JSON.stringify({ plan: PLAN, sites: 11, customer: null, subscribed: false }));
    if (String(url).endsWith("/rpc/autopilot_billing_set_stripe")) return new Response("{}");
    if (String(url) === "https://api.stripe.com/v1/checkout/sessions") return new Response('{"url":"https://checkout.stripe.test/s"}');
    return new Response("{}", { status: 404 });
  };
  try {
    r = await worker.fetch(post("/billing/checkout", '{"org":"org1","plan":"agency"}'), env);
    assert.equal(r.status, 401);
    r = await worker.fetch(post("/billing/checkout", '{"org":"org2","plan":"agency"}', { authorization: "Bearer user-token-abcdefghijklmnop" }), env);
    assert.equal(r.status, 403);
    r = await worker.fetch(post("/billing/checkout", '{"org":"org1","plan":"agency"}', { authorization: "Bearer user-token-abcdefghijklmnop" }), env);
    assert.equal(r.status, 200); assert.equal((await r.json()).url, "https://checkout.stripe.test/s");
    const co = seen.find((x) => x.url.endsWith("/v1/checkout/sessions"));
    assert.match(co.init.body, /client_reference_id=org1/); assert.match(co.init.body, /line_items%5B1%5D%5Bquantity%5D=1/);
    assert.match(co.init.body, /subscription_data%5Bmetadata%5D%5Bplan%5D=agency/);

    const body = JSON.stringify({ type: "customer.subscription.created", data: { object: { id: "sub_1", customer: "cus_1", status: "active", metadata: { org: "org1", plan: "agency" } } } });
    const t = Math.floor(Date.now() / 1000);
    r = await worker.fetch(post("/billing/webhook", body, { "stripe-signature": `t=${t},v1=bad` }), env);
    assert.equal(r.status, 400);
    r = await worker.fetch(post("/billing/webhook", body, { "stripe-signature": `t=${t},v1=${await hmac("whsec_test", `${t}.${body}`)}` }), env);
    assert.deepEqual(await r.json(), { received: true, used: true });
    const set = seen.find((x) => x.url.endsWith("/rpc/autopilot_billing_set_stripe"));
    assert.equal(JSON.parse(set.init.body).p.status, "active");
  } finally { globalThis.fetch = realFetch; }
});

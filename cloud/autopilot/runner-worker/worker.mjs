// seo-autopilot-runner (D92, D93): the new system's scheduler. A Cloudflare cron calls runOnce() every hour with the
// real adapters. Separate from the live seo-god Worker (D75). Each tick, in this order:
//   1. requests from the portal (Apply / Undo; at most 3), through the Cloudflare edge write route;
//   2. results of applied changes in Search Console, and the watch (a clear 14-day loss is queued for undo);
//   3. the weekly email (from Monday 08:00 London; agency staff and the site's client users);
//   4. free data sources (D96), weekly per site: crawler visits (Cloudflare) and Bing Webmaster data, at most 2 sites;
//   5. one AI job on one site (sites take turns), unless steps 1-4 used more than 2 minutes.
// What a job may do follows each site's mode: report-only ends at "proposed"; auto applies through the edge route,
// only for sites with edge_enabled. Nothing else writes to a website.
//
// Secrets (Worker secrets, never in the repository): SUPABASE_SERVICE_KEY (needed for everything), ANTHROPIC_API_KEY
// (AI jobs), GOOGLE_KEY_JSON (results and the watch; the same service account as seo-god), RUNNER_TOKEN (manual run and
// status), RESEND_API_KEY (optional email fallback). Binding: EMAIL (Cloudflare Email Service). Vars: SUPABASE_URL,
// NOTICE_FROM, PORTAL_URL, MAX_SITES, MAX_JOBS (one job per tick by default; sites set per_job_minutes 12, so a tick
// ends within a scheduled Worker's 15 minutes), INDEXNOW_KEY (D94: the same public key the edge Worker serves; pages a
// change touched are sent to IndexNow after it goes live or is undone. Unset = no submissions).
// Optional secrets for the free sources (D96): CF_ANALYTICS_TOKEN (Cloudflare API token, Zone: Read + Analytics: Read)
// and BING_WEBMASTER_API_KEY. Without them the sources step is skipped.
// Billing (D105): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (secrets); SUPABASE_PUBLISHABLE_KEY, STRIPE_METER_EVENT (vars).
// Routes /billing/checkout and /billing/portal (portal sign-in), /billing/webhook (Stripe signature); step 6 each tick
// reports AI above an agency's allowance to the Stripe meter.

import { makeHttpClient } from "../src/http-client.mjs";
import { tick, sendNotices } from "../src/tick.mjs";
import { runActions, measureResults, weeklyStep } from "../src/steps.mjs";
import { makeAgentRunner } from "../src/managed-agent.mjs";
import { makeReviewer } from "../src/review.mjs";
import { AGENT, ENVIRONMENT } from "../src/agent-config.mjs";
import { makeEdgeApplier, makeRestStore } from "../src/edge-applier.mjs";
import { makeDb, makeReadPages, makeSearchData, makeResendSender, makeBindingSender, makeSeriesFetcher, ensureAgent, readPage, makeIndexNow } from "../src/adapters.mjs";
import { googleToken } from "../../../src/god/search-console.mjs";
import { changedUrls } from "../../../src/autopilot/indexnow.mjs";
import { makeCrawlerFetcher, makeBingFetcher, sourcesStep } from "../src/sources.mjs";
import { makeStripe, verifySignature, billingUpdate, meterStep, METER_EVENT } from "../src/stripe.mjs";

const missing = (env) => ["SUPABASE_SERVICE_KEY", "ANTHROPIC_API_KEY", "GOOGLE_KEY_JSON"].filter((k) => !env[k]);

export async function runOnce(env, { log = console.log, now = () => new Date().toISOString() } = {}) {
  if (!env.SUPABASE_SERVICE_KEY) { log("runner idle: missing SUPABASE_SERVICE_KEY"); return { idle: true, missing: missing(env) }; }
  const t0 = Date.now();
  const db = makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
  const edgeStore = makeRestStore({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_KEY });
  const applierFor = (site, jobId) => (site.edgeEnabled ? makeEdgeApplier({ db: edgeStore, jobId }) : null);
  const send = emailSender(env);
  const submitUrls = env.INDEXNOW_KEY ? makeIndexNow({ key: env.INDEXNOW_KEY }) : null;
  const out = { at: now(), steps: {} };
  const step = async (name, fn) => { try { out.steps[name] = await fn(); } catch (e) { out.steps[name] = { error: String(e.message).slice(0, 300) }; } };

  await step("actions", async () => runActions({ db, items: await db.actionQueue(3), readPagesFor: (site) => makeReadPages(site.host), applierFor, submitUrls, now }));
  if (env.GOOGLE_KEY_JSON) {
    let token = null;
    const getToken = async () => (token = token || await googleToken(env.GOOGLE_KEY_JSON));
    await step("results", () => measureResults({ db, fetchSeriesFor: makeSeriesFetcher({ getToken }), now }));
  } else out.steps.results = { skipped: "GOOGLE_KEY_JSON not set" };
  await step("weekly", () => weeklyStep({ db, send, now, portalUrl: env.PORTAL_URL || "" }));
  const fetchers = sourceFetchers(env);
  if (fetchers.crawlers || fetchers.bing) await step("sources", async () => sourcesStep({ db, sites: (await db.input()).sites || [], fetchers, now }));
  else out.steps.sources = { skipped: "no source key set" };

  if (!env.ANTHROPIC_API_KEY) out.steps.jobs = { skipped: "ANTHROPIC_API_KEY not set" };
  else if (Date.now() - t0 > 120000) out.steps.jobs = { skipped: "earlier steps took over 2 minutes; next tick" };
  else await step("jobs", async () => {
    const client = makeHttpClient({ apiKey: env.ANTHROPIC_API_KEY });
    const review = makeReviewer({ client });
    let ids = null;
    const run = async (x) => {
      const tools = { readPage: (u) => readPage(u, x.site.host), searchData: makeSearchData(x.reports || {}, x.siteData || {}) };
      return {
        readPages: makeReadPages(x.site.host), review,
        applier: (job) => applierFor(x.site, job.id),
        agent: { run: async (brief, caps) => {
          ids = ids || await ensureAgent({ client, db, agent: AGENT, environment: ENVIRONMENT });
          return makeAgentRunner({ client, agentId: ids.agentId, environmentId: ids.environmentId, tools, log }).run(brief, caps);
        } },
      };
    };
    // Auto mode: a job the cycle applied is saved with status "applied"; its pages go to IndexNow (D94).
    const jobDb = submitUrls ? { ...db, saveJob: async (rec, ...rest) => {
      const res = await db.saveJob(rec, ...rest);
      if (rec?.status === "applied") await submitUrls(changedUrls(rec.changes)).catch(() => {});
      return res;
    } } : db;
    const r = await tick({ db: jobDb, run, send, portalUrl: env.PORTAL_URL || "", maxSites: Number(env.MAX_SITES) || 1, maxJobs: Number(env.MAX_JOBS) || 1, rotate: Math.floor(Date.now() / 3600000), now });
    return { stopped: r.stopped, emails: r.emails,
      sites: r.sites.map((s) => ({ siteId: s.siteId, mode: s.mode, skipped: s.skipped, error: s.error, candidates: s.candidates, ran: (s.ran || []).map((x) => x.status), paused: s.paused })) };
  });
  // Without an AI job this tick, notices from steps 1-2 are still emailed.
  if (!out.steps.jobs?.emails) await step("notices", () => sendNotices({ db, send, portalUrl: env.PORTAL_URL || "" }));
  if (env.STRIPE_SECRET_KEY) await step("billing", () => meterStep({ db, stripe: makeStripe({ key: env.STRIPE_SECRET_KEY }), eventName: env.STRIPE_METER_EVENT || METER_EVENT }));
  if (submitUrls?.sent.length) out.steps.indexnow = submitUrls.sent;
  await db.runtimeSet("last_tick", out).catch(() => {});
  log(JSON.stringify(out));
  return out;
}

export async function health(env, { db = env.SUPABASE_SERVICE_KEY ? makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY }) : null } = {}) {
  const last = db ? await db.runtimeGet("last_tick").catch(() => null) : null;
  return { ok: true, missing: missing(env), email: emailSender(env) ? (env.EMAIL ? "cloudflare" : "resend") : false, mode: "per site settings", indexnow: !!env.INDEXNOW_KEY,
    sources: { crawlers: !!env.CF_ANALYTICS_TOKEN, bing: !!env.BING_WEBMASTER_API_KEY },
    billing: { stripe: !!env.STRIPE_SECRET_KEY, webhook: !!env.STRIPE_WEBHOOK_SECRET }, lastTickAt: last?.at || null };
}

const sourceFetchers = (env) => ({
  crawlers: env.CF_ANALYTICS_TOKEN ? makeCrawlerFetcher({ token: env.CF_ANALYTICS_TOKEN }) : null,
  bing: env.BING_WEBMASTER_API_KEY ? makeBingFetcher({ key: env.BING_WEBMASTER_API_KEY }) : null,
});

// Prefer Cloudflare Email Service (EMAIL binding, no key); Resend only when a key is set and there is no binding.
function emailSender(env) {
  if (env.EMAIL && env.NOTICE_FROM) return makeBindingSender({ binding: env.EMAIL, from: env.NOTICE_FROM });
  if (env.RESEND_API_KEY && env.NOTICE_FROM) return makeResendSender({ apiKey: env.RESEND_API_KEY, from: env.NOTICE_FROM });
  return null;
}

// The portal's origins (PORTAL_URL plus the second domain) may call the billing routes with the person's sign-in.
const portalOrigins = (env) => {
  const o = new Set(["https://seo.erudience.com", "https://search.erudience.com"]);
  try { if (env.PORTAL_URL) o.add(new URL(env.PORTAL_URL).origin); } catch {}
  return o;
};

/** Which agencies the signed-in person belongs to: the portal's own billing function, run with their token. */
async function memberOrgs(env, auth, fetchImpl = fetch) {
  if (!/^Bearer [\w.-]{20,}$/.test(auth || "") || !env.SUPABASE_PUBLISHABLE_KEY) return null;
  const r = await fetchImpl(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/autopilot_billing`, { method: "POST",
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: auth, "Content-Type": "application/json" }, body: "{}" });
  if (!r.ok) return null;
  return new Set(((await r.json()) || []).map((x) => x.org));
}

export async function billing(req, env, u, json, { fetchImpl = fetch } = {}) {
  const origin = req.headers.get("origin");
  const cors = portalOrigins(env).has(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Max-Age": "600" } });
  if (req.method !== "POST") return json({ error: "not found" }, 404);
  if (!env.STRIPE_SECRET_KEY || !env.SUPABASE_SERVICE_KEY) return json({ error: "billing is not set up yet" }, 503, cors);
  const db = makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY, fetchImpl });
  const stripe = makeStripe({ key: env.STRIPE_SECRET_KEY, fetchImpl });

  if (u.pathname === "/billing/webhook") {
    const body = await req.text();
    if (!(await verifySignature(body, req.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))) return json({ error: "bad signature" }, 400);
    let event; try { event = JSON.parse(body); } catch { return json({ error: "bad body" }, 400); }
    const p = billingUpdate(event);
    if (p) await db.rpc("autopilot_billing_set_stripe", { p });
    return json({ received: true, used: !!p });
  }

  let input = {}; try { input = await req.json(); } catch {}
  const orgs = await memberOrgs(env, req.headers.get("authorization"), fetchImpl);
  if (!orgs) return json({ error: "sign in again" }, 401, cors);
  if (!orgs.has(input.org)) return json({ error: "not allowed" }, 403, cors);
  const back = `${(env.PORTAL_URL || "https://seo.erudience.com").replace(/\/$/, "")}/#/ops`;
  try {
    const x = await db.rpc("autopilot_billing_checkout_input", { p_org: input.org, p_plan: String(input.plan || "") });
    if (u.pathname === "/billing/checkout") {
      if (!x?.plan) return json({ error: "no such plan" }, 400, cors);
      if (x.subscribed) return json({ error: "this agency already pays; use Manage card and invoices" }, 409, cors);
      const s = await stripe.checkout({ org: input.org, plan: x.plan, sites: x.sites, customer: x.customer, successUrl: back, cancelUrl: back });
      return json({ url: s.url }, 200, cors);
    }
    if (u.pathname === "/billing/portal") {
      const customer = x?.customer;
      if (!customer) return json({ error: "no card on file yet" }, 400, cors);
      const s = await stripe.portal({ customer, returnUrl: back });
      return json({ url: s.url }, 200, cors);
    }
  } catch (e) { return json({ error: String(e.message).slice(0, 200) }, 502, cors); }
  return json({ error: "not found" }, 404, cors);
}

export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(runOnce(env).catch((e) => console.log("tick failed", e.message))); },
  async fetch(req, env) {
    const u = new URL(req.url);
    const json = (v, status = 200, extra = {}) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });
    // D103: /health names which secrets are set (never their values) and when the last tick ran; any origin may read
    // it, so the portal's setup card can show what is still missing.
    if (u.pathname === "/health") return json(await health(env), 200, { "Access-Control-Allow-Origin": "*" });
    if (u.pathname.startsWith("/billing/")) return billing(req, env, u, json);
    const authed = env.RUNNER_TOKEN && req.headers.get("authorization") === `Bearer ${env.RUNNER_TOKEN}`;
    if (!authed) return json({ error: "not allowed" }, 403);
    if (u.pathname === "/run" && req.method === "POST") return json(await runOnce(env));
    if (u.pathname === "/status") return json(await makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY }).runtimeGet("last_tick"));
    return json({ error: "not found" }, 404);
  },
};

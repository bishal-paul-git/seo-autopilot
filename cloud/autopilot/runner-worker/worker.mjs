// seo-autopilot-runner (D92): the new system's scheduler. A Cloudflare cron calls tick() with the real adapters.
// Separate from the live seo-god Worker (D75). Report-only is enforced here as well as by settings: no applier is
// passed, so every job ends at "proposed" and nothing reaches a website until a later, owner-approved change adds one.
//
// Secrets (Worker secrets, never in the repository): ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY, RUNNER_TOKEN (manual run
// and status), RESEND_API_KEY (optional fallback for email). Binding: EMAIL (Cloudflare Email Service). Vars: SUPABASE_URL, NOTICE_FROM (a bare address on an onboarded domain), PORTAL_URL, MAX_SITES, MAX_JOBS (per tick: one job by default, so a tick ends within
// the 15-minute limit of a scheduled Worker; sites set per_job_minutes 12).
// Without the Anthropic or Supabase secret the cron does nothing and /health says what is missing.

import { makeHttpClient } from "../src/http-client.mjs";
import { tick } from "../src/tick.mjs";
import { makeAgentRunner } from "../src/managed-agent.mjs";
import { makeReviewer } from "../src/review.mjs";
import { AGENT, ENVIRONMENT } from "../src/agent-config.mjs";
import { makeDb, makeReadPages, makeSearchData, makeResendSender, makeBindingSender, ensureAgent, readPage } from "../src/adapters.mjs";

const missing = (env) => ["ANTHROPIC_API_KEY", "SUPABASE_SERVICE_KEY"].filter((k) => !env[k]);

export async function runOnce(env, { log = console.log } = {}) {
  const miss = missing(env);
  if (miss.length) { log(`runner idle: missing ${miss.join(", ")}`); return { idle: true, missing: miss }; }
  const db = makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY });
  const client = makeHttpClient({ apiKey: env.ANTHROPIC_API_KEY });
  const review = makeReviewer({ client });
  let ids = null;
  const run = async (x) => {
    const searchData = makeSearchData(x.reports || {});
    const tools = { readPage: (u) => readPage(u, x.site.host), searchData };
    return {
      readPages: makeReadPages(x.site.host), review, applier: null,
      agent: { run: async (brief, caps) => {
        ids = ids || await ensureAgent({ client, db, agent: AGENT, environment: ENVIRONMENT });
        return makeAgentRunner({ client, agentId: ids.agentId, environmentId: ids.environmentId, tools, log }).run(brief, caps);
      } },
    };
  };
  const send = emailSender(env);
  const out = await tick({ db, run, send, portalUrl: env.PORTAL_URL || "", maxSites: Number(env.MAX_SITES) || 1, maxJobs: Number(env.MAX_JOBS) || 1, rotate: Math.floor(Date.now() / 3600000) });
  await db.runtimeSet("last_tick", { at: out.at, stopped: out.stopped, emails: out.emails,
    sites: out.sites.map((s) => ({ siteId: s.siteId, mode: s.mode, skipped: s.skipped, error: s.error, candidates: s.candidates, ran: (s.ran || []).map((r) => r.status), paused: s.paused })) }).catch(() => {});
  log(JSON.stringify(out));
  return out;
}

// Prefer Cloudflare Email Service (EMAIL binding, no key); Resend only when a key is set and there is no binding.
function emailSender(env) {
  if (env.EMAIL && env.NOTICE_FROM) return makeBindingSender({ binding: env.EMAIL, from: env.NOTICE_FROM });
  if (env.RESEND_API_KEY && env.NOTICE_FROM) return makeResendSender({ apiKey: env.RESEND_API_KEY, from: env.NOTICE_FROM });
  return null;
}

export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(runOnce(env).catch((e) => console.log("tick failed", e.message))); },
  async fetch(req, env) {
    const u = new URL(req.url);
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (u.pathname === "/health") return json({ ok: true, missing: missing(env), email: emailSender(env) ? (env.EMAIL ? "cloudflare" : "resend") : false, mode: "report-only" });
    const authed = env.RUNNER_TOKEN && req.headers.get("authorization") === `Bearer ${env.RUNNER_TOKEN}`;
    if (!authed) return json({ error: "not allowed" }, 403);
    if (u.pathname === "/run" && req.method === "POST") return json(await runOnce(env));
    if (u.pathname === "/status") return json(await makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY }).runtimeGet("last_tick"));
    return json({ error: "not found" }, 404);
  },
};

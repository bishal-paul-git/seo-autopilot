// Real adapters for the scheduled runner (D92): database (Supabase REST, service role, only the 0006 functions), live
// page reads, site data search, email (Resend HTTP API) and the one-time agent setup. Each takes fetch as a parameter
// so tests run without the network.

import { extractPage } from "../../../src/audit/extract.mjs";
import { needsNotice } from "../../../src/autopilot/catalogue.mjs";

const UA = "SEO-Autopilot/1.0 (+https://seo.erudience.com)";

/** Supabase RPC caller restricted to the runner's functions. */
export function makeDb({ url, key, fetchImpl = fetch }) {
  const rpc = async (fn, args = {}) => {
    const r = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
    const text = await r.text();
    if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  return {
    rpc,
    async input() {
      const v = await rpc("autopilot_runner_input");
      for (const x of v.sites || []) {
        const l = x.ledger || {};
        x.ledger = { jobsStarted: l.jobsStarted || 0, aiUsd: Number(l.aiUsd) || 0, changes: l.changes || 0, failures: l.failures || 0,
          noticeJobs: (l.types || []).filter((t) => needsNotice(t)).length, pageChanges: l.pageChanges || [] };
      }
      return v;
    },
    saveJob: (record) => rpc("autopilot_save_job", { p: record }),
    saveNotice: (n) => rpc("autopilot_save_notice", { p: n }),
    saveResult: (entry, record) => rpc("autopilot_save_result", { p_entry: entry, p_record: record }),
    pauseSite: (siteId, reason) => rpc("autopilot_pause_site", { p_site: siteId, p_reason: reason }),
    pendingNotices: () => rpc("autopilot_pending_notices"),
    markDelivered: (ids) => rpc("autopilot_mark_delivered", { p_ids: ids }),
    runtimeGet: (k) => rpc("autopilot_runtime_get", { p_key: k }),
    runtimeSet: (k, v) => rpc("autopilot_runtime_set", { p_key: k, p_value: v }),
  };
}

const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; } };

/** One live page as a page state: { status, noindex, fields, text }. Same host as the site only. */
export async function readPage(url, siteHost, fetchImpl = fetch) {
  if (host(url) !== siteHost) return { status: 0, error: "not on the site", fields: {} };
  let res;
  try { res = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(20000), headers: { "User-Agent": UA, Accept: "text/html" } }); }
  catch (e) { return { status: 0, error: String(e.message).slice(0, 120), fields: {} }; }
  const html = (await res.text()).slice(0, 2_000_000);
  const p = extractPage(html, url);
  const xr = (res.headers.get("x-robots-tag") || "").toLowerCase();
  return {
    status: res.status, noindex: /noindex/.test(p.robots) || /noindex/.test(xr),
    fields: { title: p.title || "", meta_description: p.description ?? "", h1: p.h1s[0] || "", canonical: p.canonical || "" },
    text: String(p.text || "").slice(0, 6000),
  };
}
export const makeReadPages = (siteHost, fetchImpl = fetch) => async (urls) =>
  Object.fromEntries(await Promise.all([...new Set(urls)].slice(0, 10).map(async (u) => [u, await readPage(u, siteHost, fetchImpl)])));

/** search_site_data: matching Search Console rows and crawl findings from the stored reports. */
export function makeSearchData(reports = {}) {
  return async (query) => {
    const q = String(query || "").toLowerCase().trim();
    if (!q) return { rows: [], findings: [] };
    const rows = (reports.search_console?.pairs || []).filter((r) => `${r.query} ${r.url}`.toLowerCase().includes(q)).slice(0, 25)
      .map((r) => ({ query: r.query, page: r.url, clicks: r.clicks || 0, impressions: r.impressions || 0, position: r.position }));
    const findings = (reports.audit?.issues || []).filter((i) => `${i.rule} ${i.url} ${i.detail || ""}`.toLowerCase().includes(q)).slice(0, 25)
      .map((i) => ({ rule: i.rule, severity: i.severity, url: i.url, detail: String(i.detail || "").slice(0, 200) }));
    return { period: reports.search_console?.from ? `${reports.search_console.from} to ${reports.search_console.to}` : null, rows, findings };
  };
}

/** Email through Resend's HTTP API. from must be on a domain verified in Resend. */
/** Cloudflare Email Service through the Worker's send_email binding: no API key, the from domain must be onboarded to Email Sending. */
export function makeBindingSender({ binding, from, name = "SEO Autopilot" }) {
  return async ({ to, subject, text, html }) => {
    await binding.send({ from: { email: from, name }, to, subject, text, ...(html ? { html } : {}) });
  };
}

export function makeResendSender({ apiKey, from, fetchImpl = fetch }) {
  return async ({ to, subject, text, html }) => {
    const r = await fetchImpl("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html }) });
    if (!r.ok) throw new Error(`resend: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  };
}

/** The agent and its environment, created once and remembered in autopilot.runtime. */
export async function ensureAgent({ client, db, agent, environment }) {
  const saved = await db.runtimeGet("managed_agent");
  if (saved?.agentId && saved?.environmentId) return saved;
  const env = await client.beta.environments.create(environment);
  const a = await client.beta.agents.create(agent);
  const ids = { agentId: a.id, agentVersion: a.version ?? null, environmentId: env.id, createdAt: new Date().toISOString() };
  await db.runtimeSet("managed_agent", ids);
  return ids;
}

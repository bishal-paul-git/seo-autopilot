// Real adapters for the scheduled runner (D92): database (Supabase REST, service role, only the 0006 functions), live
// page reads, site data search, email (Resend HTTP API) and the one-time agent setup. Each takes fetch as a parameter
// so tests run without the network.

import { extractPage } from "../../../src/audit/extract.mjs";
import { needsNotice } from "../../../src/autopilot/catalogue.mjs";
import { pageFilter } from "../../../src/god/scorecard.mjs";
import { submissions } from "../../../src/autopilot/indexnow.mjs";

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
    // D93: requests from the portal, results, the watch and the weekly email (0007).
    actionQueue: (limit = 3) => rpc("autopilot_action_queue", { p_limit: limit }),
    clearRequest: (jobId, reason = null) => rpc("autopilot_clear_request", { p_job: jobId, p_reason: reason }),
    markJob: (jobId, { status, reason = null, before = null, appliedAt = null, watchUntil = null }) =>
      rpc("autopilot_mark_job", { p_job: jobId, p_status: status, p_reason: reason, p_before: before, p_applied_at: appliedAt, p_watch_until: watchUntil }),
    requestUndo: (jobId, reason) => rpc("autopilot_request_undo", { p_job: jobId, p_reason: reason }),
    edgeUndoJob: (jobId, reason) => rpc("autopilot_edge_undo_job", { p_job: jobId, p_reason: reason }),
    openResults: () => rpc("autopilot_open_results"),
    updateResult: (jobId, entry) => rpc("autopilot_update_result", { p_job: jobId, p_entry: entry }),
    weeklyInput: (from, to) => rpc("autopilot_weekly_input", { p_from: from, p_to: to }),
    reportsSent: (from) => rpc("autopilot_reports_sent", { p_from: from }),
    reportSent: (m) => rpc("autopilot_report_sent", { p_from: m.period.from, p_to: m.period.to, p_recipient: m.to, p_sites: m.siteIds, p_subject: m.subject }),
    // D96: free data sources (0008).
    saveSiteData: (siteId, source, value) => rpc("autopilot_save_site_data", { p_site: siteId, p_source: source, p_value: value }),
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

/** Search Console daily series for a set of pages (as the live scorecard reads it): { "YYYY-MM-DD": [clicks, impressions, position] }. */
export function makeSeriesFetcher({ getToken, fetchImpl = fetch, api = "https://www.googleapis.com/webmasters/v3" }) {
  return (property) => async (pages, from, to) => {
    const token = await getToken();
    const filter = pageFilter(pages);
    const r = await fetchImpl(`${api}/sites/${encodeURIComponent(property)}/searchAnalytics/query`, { method: "POST",
      headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ startDate: from, endDate: to, dimensions: ["date"], dimensionFilterGroups: [{ filters: [filter] }], rowLimit: 100 }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`Search Console: ${j.error?.message || `HTTP ${r.status}`}`);
    return Object.fromEntries((j.rows || []).map((x) => [x.keys[0], [x.clicks || 0, x.impressions || 0, Number(Number(x.position || 0).toFixed(1))]]));
  };
}

/**
 * search_site_data: everything stored about the site that mentions the phrase: Search Console query/page rows, Bing
 * rows, GA4 visits per landing page, Google's index status, phone speed, crawl findings, and which search engines and
 * AI assistants fetched the page last week. siteData: the runner's sources (D96), { crawlers, bing }.
 */
export function makeSearchData(reports = {}, siteData = {}) {
  const pathOf = (u) => { try { return new URL(u).pathname; } catch { return null; } };
  return async (query) => {
    const q = String(query || "").toLowerCase().trim();
    if (!q) return { rows: [], findings: [] };
    const has = (...v) => v.join(" ").toLowerCase().includes(q);
    const rows = (reports.search_console?.pairs || []).filter((r) => has(r.query, r.url)).slice(0, 25)
      .map((r) => ({ query: r.query, page: r.url, clicks: r.clicks || 0, impressions: r.impressions || 0, position: r.position }));
    const findings = (reports.audit?.issues || []).filter((i) => has(i.rule, i.url, i.detail || "")).slice(0, 25)
      .map((i) => ({ rule: i.rule, severity: i.severity, url: i.url, detail: String(i.detail || "").slice(0, 200) }));
    const out = { period: reports.search_console?.from ? `${reports.search_console.from} to ${reports.search_console.to}` : null, rows, findings };
    const bing = siteData.bing;
    if (bing?.queries || bing?.pages) out.bing = { period: bing.from ? `${bing.from} to ${bing.to}` : null,
      queries: (bing.queries || []).filter((r) => has(r.query)).slice(0, 15), pages: (bing.pages || []).filter((r) => has(r.url)).slice(0, 10) };
    const qPath = pathOf(q); // a full address matches GA4's landing-page path
    const visits = (reports.analytics?.pages || []).filter((p) => has(p.path) || (qPath && p.path === qPath)).slice(0, 10);
    if (visits.length) out.visits = { source: "Google Analytics", period: `${reports.analytics.from} to ${reports.analytics.to}`, pages: visits };
    const index = Object.entries(reports.inspect?.results || {}).filter(([u]) => has(u)).slice(0, 10)
      .map(([url, r]) => ({ url, coverage: r.coverage, verdict: r.verdict, lastCrawl: r.lastCrawl || null }));
    if (index.length) out.indexStatus = index;
    const speed = (reports.speed?.pages || []).filter((p) => has(p.url) && !p.error).slice(0, 5);
    if (speed.length) out.speed = { device: "phone", pages: speed };
    const errs = (siteData.crawlers?.errorPaths || []).filter((e) => has(e.path)).slice(0, 10);
    if (errs.length) out.crawlerErrors = errs;
    if (/crawler|bot|ai assistant|chatgpt|perplexity|claude/.test(q) && siteData.crawlers?.crawlers) out.crawlers = { period: `${siteData.crawlers.from} to ${siteData.crawlers.to}`, totals: siteData.crawlers.totals, crawlers: siteData.crawlers.crawlers.slice(0, 15), notSeen: siteData.crawlers.notSeen };
    return out;
  };
}

export function makeBindingSender({ binding, from, name = "SEO Autopilot" }) {
  return async ({ to, subject, text, html }) => {
    await binding.send({ from: { email: from, name }, to, subject, text, ...(html ? { html } : {}) });
  };
}

/** Email through Resend's HTTP API. from must be on a domain verified in Resend. */
export function makeResendSender({ apiKey, from, fetchImpl = fetch }) {
  return async ({ to, subject, text, html }) => {
    const r = await fetchImpl("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text, html }) });
    if (!r.ok) throw new Error(`resend: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  };
}

/**
 * IndexNow (D94): submits changed pages, one request per host, and records what happened in a list the tick reports.
 * Only for hosts behind the edge Worker (allowedHosts), since that is where the key file is served. 200 and 202 count
 * as accepted; anything else is recorded, never thrown (indexing is a courtesy, not part of the change).
 */
export function makeIndexNow({ key, allowedHosts = null, fetchImpl = fetch, log = null }) {
  const sent = [];
  const submit = async (urls) => {
    for (const s of submissions(urls, key, { allowedHosts })) {
      let status = 0;
      try {
        const r = await fetchImpl(s.endpoint, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(s.body) });
        status = r.status;
      } catch (e) { status = `error: ${String(e.message).slice(0, 80)}`; }
      sent.push({ host: s.body.host, urls: s.body.urlList.length, status, ok: status === 200 || status === 202 });
      if (log) log(`indexnow ${s.body.host}: ${s.body.urlList.length} url(s), ${status}`);
    }
  };
  submit.sent = sent;
  return submit;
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

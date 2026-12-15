// The scheduler's one tick (D91): what a cron trigger calls. It connects the pieces built in D80-D90 and adds nothing new
// to their rules. Everything outside is injected, so the same code runs with fakes in tests and the real adapters live:
//
//   db:   { input() -> { global, sites: [{ site, settings, ledger, reports: { search_console, audit } }] },
//           saveJob, saveNotice, saveResult, pauseSite   (the store runSite() writes through)
//           pendingNotices() -> [{ id, siteId, kind, siteName, text, delivered_at }], markDelivered(ids) }
//   run:  { readPages, agent, review, applier }          (as runJob() takes them; applier null = report-only everywhere),
//         or an async function (siteEntry) -> those, for adapters bound to one site
//   send: async ({ to, subject, text, html }) -> void     optional; without it notices stay in the list (portal shows them)
//
// Order per tick: stop switch -> each site in turn (candidates from stored reports -> runSite) -> notice emails. At most
// maxSites sites run per tick so one tick stays short; the rest wait for the next tick (their ledger keeps the day's
// limits). A site's failure is recorded and the next site still runs; a store failure stops the tick (runSite throws).

import { analyze } from "../../../src/analysis/search.mjs";
import { findCandidates, pagesInSearch } from "../../../src/autopilot/candidates.mjs";
import { runSite } from "../../../src/autopilot/cycle.mjs";
import { resolveSettings } from "../../../src/autopilot/settings.mjs";
import { emailsFor } from "../../../src/autopilot/notices.mjs";
import { emptyLedger } from "../../../src/autopilot/limits.mjs";

const SETTING_COLUMNS = { mode: "mode", ai_budget_usd_per_day: "aiBudgetUsdPerDay", per_job_usd: "perJobUsd", per_job_minutes: "perJobMinutes",
  jobs_per_day: "jobsPerDay", changes_per_day: "changesPerDay", per_page_per_week: "perPagePerWeek", notice_jobs_per_day: "noticeJobsPerDay",
  failures_to_pause: "failuresToPause", watch_days: "watchDays", disabled_jobs: "disabledJobs", notify: "notify", paused: "paused", paused_reason: "pausedReason" };

/** A settings row as stored (snake_case, nulls = not set) to the settings object resolveSettings() takes. */
export function fromRow(row = {}) {
  const out = {};
  for (const [col, key] of Object.entries(SETTING_COLUMNS)) {
    let v = row[col];
    if (v === null || v === undefined) continue;
    if (col === "disabled_jobs" && !v.length) continue;
    if (["ai_budget_usd_per_day", "per_job_usd"].includes(col)) v = Number(v);
    if (col === "paused_reason" && !row.paused) continue;
    out[key] = v;
  }
  return out;
}

/** Candidates from the live system's stored reports (as scripts/autopilot-candidates.mjs). Without Search Console rows,
 *  crawler findings alone count (an empty page set would otherwise filter every medium finding out). */
export function candidatesFrom(site, reports = {}) {
  const sc = reports.search_console || {};
  const rows = (sc.pairs || []).map((x) => ({ query: x.query, page: x.url, clicks: x.clicks || 0, impressions: x.impressions || 0, position: Number(x.position) || 0 }));
  return findCandidates({ siteUrl: site.url, insights: analyze({ rows }), audit: reports.audit || {}, searchPages: rows.length ? pagesInSearch(rows) : null, period: sc.from ? { from: sc.from, to: sc.to } : null });
}

export async function tick({ db, run, send = null, portalUrl = "", maxSites = 3, maxJobs = Infinity, rotate = 0, now = () => new Date().toISOString(), newId } = {}) {
  const { global = {}, sites: all = [] } = await db.input();
  // rotate: start the round at a different site each tick, so with maxSites below the site count every site gets turns.
  const k = all.length ? ((rotate % all.length) + all.length) % all.length : 0;
  const sites = [...all.slice(k), ...all.slice(0, k)];
  const out = { at: now(), sites: [], stopped: null, emails: { sent: 0, failed: 0, skipped: 0 } };
  const g = fromRow(global);
  if (g.paused) out.stopped = g.pausedReason || "stop switch is on";
  else {
    let ran = 0;
    for (const x of sites) {
      let s;
      try { s = resolveSettings(g, fromRow(x.settings || {})); } catch (e) { out.sites.push({ siteId: x.site.id, error: `settings: ${e.message}` }); continue; }
      if (s.mode === "off") { out.sites.push({ siteId: x.site.id, skipped: s.stoppedReason || "off" }); continue; }
      if (ran >= maxSites) { out.sites.push({ siteId: x.site.id, skipped: "next tick" }); continue; }
      ran++;
      let candidates;
      try { candidates = candidatesFrom(x.site, x.reports); } catch (e) { out.sites.push({ siteId: x.site.id, error: `candidates: ${e.message}` }); continue; }
      const deps = typeof run === "function" ? await run(x) : run; // per-site adapters (page reads and data search are site-bound)
      const r = await runSite({ site: x.site, settings: s, candidates, ledger: x.ledger || emptyLedger(), store: db, run: deps, now, maxJobs, ...(newId ? { newId } : {}) });
      out.sites.push({ siteId: x.site.id, mode: s.mode, candidates: candidates.length, ran: r.ran, skipped: r.skipped.length, paused: r.paused });
    }
  }
  out.emails = await sendNotices({ db, send, portalUrl, global: g, sites });
  return out;
}

/** Email undelivered notices, grouped by site so each site's own recipient applies; marked delivered only after a send. */
export async function sendNotices({ db, send, portalUrl = "", global = null, sites = null }) {
  const emails = { sent: 0, failed: 0, skipped: 0 };
  if (!sites) { const v = await db.input(); sites = v.sites || []; global = fromRow(v.global || {}); }
  const g = global || {};
  const pending = await db.pendingNotices();
  const bySite = new Map();
  for (const n of pending || []) { if (!bySite.has(n.siteId)) bySite.set(n.siteId, []); bySite.get(n.siteId).push(n); }
  for (const [siteId, list] of bySite) {
    const x = sites.find((y) => y.site.id === siteId);
    let settings = {};
    try { settings = resolveSettings(g, fromRow(x?.settings || {})); } catch { /* invalid settings: no recipient */ }
    const mails = emailsFor(list, settings, portalUrl);
    if (!send || !mails.length) { emails.skipped += list.length; continue; }
    for (const m of mails) {
      try { await send(m); await db.markDelivered(m.ids); emails.sent++; } catch { emails.failed++; }
    }
  }
  return emails;
}

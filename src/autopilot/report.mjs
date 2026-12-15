// Topic 5, drafted (D89): how the owner hears about results. Pure: builds one weekly email per recipient covering
// every site that sends to that address. Sending is the caller's job (the same route as notices.mjs, D81). Urgent
// things (an undo, an error, a pause) are not waiting for this email: notices.mjs sends them the same day.
//
// Everything in the email comes from the system's own records: job records, scorecard entries and costs. Nothing is
// estimated; a week with no data says so.

import { jobType } from "./catalogue.mjs";
import { recipient } from "./notices.mjs";
import { resultLine, firstResultOn, summarise } from "./results.mjs";
import { addDays, day } from "../analysis/scorecard.mjs";

const clean = (s, n = 400) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, n);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const usd = (x) => `US$${(Math.round((Number(x) || 0) * 100) / 100).toFixed(2)}`;
const FAILED = ["dropped", "stopped", "error"];

/** The week a report covers: the 7 full UTC days before `now`'s Monday. { from, to } as YYYY-MM-DD, inclusive. */
export function reportPeriod(now = new Date().toISOString()) {
  const d = new Date(`${day(Date.parse(now))}T00:00:00Z`);
  const monday = addDays(day(d), -((d.getUTCDay() + 6) % 7));
  return { from: addDays(monday, -7), to: addDays(monday, -1) };
}

const inPeriod = (iso, { from, to }) => typeof iso === "string" && iso.slice(0, 10) >= from && iso.slice(0, 10) <= to;

/**
 * One site's week. records: the site's job records; entries: its scorecard entries (results.mjs).
 * Returns { siteName, mode, counts, usd, applied, proposed, undone, finished, open, lines } where lines is plain text.
 */
export function siteWeek({ site, settings = {}, records = [], entries = [], period, audience = "agency", siteData = {}, now = null }) {
  // Client users (D93) see only what reached their website: no proposals, failures or cost.
  const client = audience === "client";
  const week = records.filter((r) => inPeriod(r.startedAt, period) && (!client || ["applied", "undone"].includes(r.status)));
  const counts = { run: week.length, applied: 0, proposed: 0, "no-change": 0, failed: 0, undone: 0 };
  for (const r of week) { if (FAILED.includes(r.status)) counts.failed++; else if (r.status in counts) counts[r.status]++; }
  const cost = week.reduce((a, r) => a + (Number(r.usd) || 0), 0);
  const name = (r) => jobType(r.type)?.name || r.type;
  const change = (c) => `${clean(c.url, 200)} ${c.field}: "${clean(c.before, 160)}" → "${clean(c.after, 160)}"`;
  const applied = week.filter((r) => r.status === "applied"), proposed = week.filter((r) => r.status === "proposed"), undone = week.filter((r) => r.status === "undone");
  const finished = entries.filter((e) => [14, 28].some((s) => e.windows?.[s]?.final && inPeriod(e.windows[s].at, period)) || (e.label === "undone" && inPeriod(e.updatedAt, period)));
  const open = entries.filter((e) => e.status !== "closed" && !e.supersededBy);
  const total = summarise(entries);
  const mode = settings.mode || "off";

  const L = [`${clean(site.name || site.url, 120)} · ${period.from} to ${period.to}${client ? "" : ` · mode: ${mode}`}`];
  if (client) L.push(week.length ? `Changes on your website this week: ${counts.applied} made, ${counts.undone} put back.` : "No changes were made to your website this week.");
  else L.push(week.length ? `Jobs: ${counts.run} run, ${counts.applied} applied, ${counts.proposed} proposed, ${counts["no-change"]} found nothing to change, ${counts.failed} stopped by a check or error, ${counts.undone} undone. AI cost ${usd(cost)}.` : "No jobs ran this week.");
  if (applied.length) { L.push("Changed on the site:"); for (const r of applied) L.push(`- ${name(r)}: ${r.changes.map(change).join("; ")}. Why: ${clean(r.why, 300)}`); }
  if (proposed.length && !client) {
    L.push(mode === "auto" ? "Proposed, not applied (the write route cannot change these fields yet):" : "Would have changed (nothing was changed on the site):");
    for (const r of proposed) L.push(`- ${name(r)}: ${r.changes.map(change).join("; ")}. Why: ${clean(r.why, 300)}`);
  }
  if (undone.length) { L.push("Put back:"); for (const r of undone) L.push(`- ${name(r)}${client ? "" : `: ${clean((r.reasons || []).join("; "), 300)}`}`); }
  if (finished.length) { L.push("Results this week:"); for (const e of finished) L.push(`- ${clean(resultLine(e), 600)}`); }
  if (open.length) {
    const next = open.map(firstResultOn).sort()[0];
    L.push(`Still being measured: ${open.length} change${open.length === 1 ? "" : "s"}${next ? `; the next result is due from ${next}` : ""}.`);
  }
  L.push(...sourceLines(siteData, { audience, now: now || `${period.to}T23:59:59Z` }));
  if (total.total) L.push(`All measured changes so far: ${total.win} better, ${total.loss} worse, ${total.flat} no clear difference, ${total.not_enough_data} too little data, ${total.too_early} too early.`);
  return { siteName: site.name || site.url, mode, counts, usd: Math.round(cost * 10000) / 10000, applied, proposed, undone, finished, open, lines: L };
}

const SOURCE_MAX_AGE_DAYS = 14; // older site data is left out rather than reported as this week's
const num = (x) => (Number(x) || 0).toLocaleString("en-GB");

/**
 * D98: the free sources (D96) in the weekly email. siteData: { crawlers, bing } as stored by the runner. Facts only:
 * crawler fetches by user agent over the data's own 7 days, and Bing's own clicks and impressions. Clients see totals;
 * agency staff also see refused fetches, pages that returned errors, crawlers not seen and Bing crawl errors.
 */
export function sourceLines(siteData = {}, { audience = "agency", now = new Date().toISOString() } = {}) {
  const client = audience === "client", L = [];
  const fresh = (d) => d && !d.missing && d.fetchedAt && Date.parse(now) - Date.parse(d.fetchedAt) <= SOURCE_MAX_AGE_DAYS * 864e5;
  const c = siteData?.crawlers, b = siteData?.bing;
  if (fresh(c) && c.error) { if (!client) L.push(`Crawler visits could not be refreshed: ${clean(c.error, 160)}.`); }
  else if (fresh(c) && Array.isArray(c.crawlers)) {
    const t = c.totals || {};
    L.push(`Search engines and AI assistants (${c.from} to ${c.to}): ${num(t.search)} fetches by search engines, ${num(t.ai)} by AI assistants.`);
    if (!client) {
      const top = c.crawlers.filter((x) => x.kind !== "seo-tool").slice(0, 6).map((x) => {
        const bad = (Number(x["4xx"]) || 0) + (Number(x["5xx"]) || 0);
        return `${clean(x.bot, 40)} ${num(x.hits)}${bad ? ` (${num(bad)} refused or errors)` : ""}`;
      });
      if (top.length) L.push(`- Most active: ${top.join(", ")}.`);
      const errs = (c.errorPaths || []).slice(0, 3).map((e) => `${e.status} ${clean(e.path, 120)} (${(e.bots || []).map((n) => clean(n, 40)).join(", ")})`);
      if (errs.length) L.push(`- Pages that answered crawlers with an error: ${errs.join("; ")}${(c.errorPaths || []).length > 3 ? `; ${c.errorPaths.length - 3} more in the portal` : ""}.`);
      if ((c.notSeen || []).length) L.push(`- Not seen in these 7 days: ${c.notSeen.map((n) => clean(n, 40)).join(", ")}.`);
    }
  }
  if (fresh(b) && b.error) { if (!client) L.push(`Bing data could not be refreshed: ${clean(b.error, 160)}.`); }
  else if (fresh(b) && b.totals) {
    const span = b.from && b.to ? ` (${b.from} to ${b.to})` : "";
    L.push(`Bing${span}: ${num(b.totals.clicks)} clicks from ${num(b.totals.impressions)} impressions.`);
    if (!client && b.crawl) L.push(`- Bing crawl, last 7 days: ${num(b.crawl.crawledLast7Days)} pages crawled, ${num(b.crawl.errorsLast7Days)} crawl errors, ${num(b.crawl.inIndex)} pages in Bing's index.`);
  }
  return L;
}

/**
 * The weekly emails. sites: [{ site, settings, records, entries, siteData?, to?, audience? }] with settings already resolved per site.
 * Returns [{ to, siteIds, subject, text, html }]: one email per recipient; sites without a recipient are skipped.
 */
export function weeklyEmails(sites = [], { now = new Date().toISOString(), portalUrl = "" } = {}) {
  const period = reportPeriod(now), byTo = new Map();
  for (const s of sites) {
    const to = s.to || recipient(s.settings); // s.to: a named recipient (agency staff or client user, D93)
    if (!to) continue;
    if (!byTo.has(to)) byTo.set(to, []);
    byTo.get(to).push({ id: s.site.id, week: siteWeek({ ...s, period, now }) });
  }
  const link = String(portalUrl || "").replace(/#.*$/, "");
  return [...byTo].map(([to, list]) => {
    const applied = list.reduce((a, x) => a + x.week.counts.applied, 0), results = list.reduce((a, x) => a + x.week.finished.length, 0);
    const subject = `SEO Autopilot weekly report, ${period.from} to ${period.to}: ${applied} change${applied === 1 ? "" : "s"} made, ${results} result${results === 1 ? "" : "s"}`;
    const foot = "Every change is stored with its before state and can be put back. Results compare the changed pages with the rest of the site in Google Search Console; they show direction, not proof.";
    const text = `${list.map((x) => x.week.lines.join("\n")).join("\n\n")}\n\n${link ? `Open SEO Autopilot: ${link}\n\n` : ""}${foot}`;
    const block = (lines) => `<h3 style="margin:16px 0 6px;font-size:15px">${esc(lines[0])}</h3>${lines.slice(1).map((l) =>
      l.startsWith("- ") ? `<div style="margin:0 0 4px 12px">• ${esc(l.slice(2))}</div>` : `<p style="margin:8px 0 4px">${esc(l)}</p>`).join("")}`;
    const html = `<div style="font-family:system-ui,Arial,sans-serif;font-size:14px;color:#111">${list.map((x) => block(x.week.lines)).join("")}${
      link ? `<p><a href="${esc(link)}">Open SEO Autopilot</a></p>` : ""}<p style="color:#666;font-size:12px">${esc(foot)}</p></div>`;
    return { to, siteIds: list.map((x) => x.id), period, subject, text, html };
  });
}

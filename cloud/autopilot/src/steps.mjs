// The runner's steps besides AI jobs (D93): what people asked for in the portal (Apply, Undo), measuring applied
// changes in Search Console with the watch that undoes a clear loss, and the Monday email. Everything outside is
// injected so tests run with fakes. Each step records its outcome on the job, never throws for one item, and leaves
// the next item to run.

import { liveCheck } from "../../../src/autopilot/verify.mjs";
import { entryFor, measure } from "../../../src/autopilot/results.mjs";
import { overall } from "../../../src/analysis/scorecard.mjs";
import { weeklyEmails, reportPeriod } from "../../../src/autopilot/report.mjs";
import { resolveSettings } from "../../../src/autopilot/settings.mjs";
import { fromRow } from "./tick.mjs";
import { changedUrls } from "../../../src/autopilot/indexnow.mjs";

const norm = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

/**
 * Apply or undo what people asked for. items: autopilot_action_queue(). deps: readPagesFor(site) -> readPages(urls),
 * applierFor(site, jobId) -> { apply, undo }. A request on a paused site, a site without a write route, or a page that
 * changed since the proposal is refused with the reason; nothing is half-done.
 */
export async function runActions({ db, items = [], readPagesFor, applierFor, submitUrls = null, now = () => new Date().toISOString() }) {
  const out = [];
  // D94: tell IndexNow about pages whose live version changed (apply or undo). Best effort: never blocks the outcome.
  const ping = async (changes) => { if (submitUrls) try { await submitUrls(changedUrls(changes)); } catch { /* reported by the adapter */ } };
  for (const it of items) {
    const done = (status, reason) => { out.push({ jobId: it.jobId, action: it.action, status, reason }); };
    try {
      if (it.stopSwitch) { done("waiting", "stop switch is on"); continue; }
      let s;
      try { s = resolveSettings({}, fromRow(it.settings || {})); } catch (e) { await db.clearRequest(it.jobId, `not done: settings ${e.message}`); done("refused", e.message); continue; }
      if (it.action === "undo") {
        if (it.status !== "applied") { await db.clearRequest(it.jobId, "undo not needed: the change is not live"); done("refused", "not live"); continue; }
        const reason = it.reason || "undone on request";
        await db.edgeUndoJob(it.jobId, reason);
        await db.markJob(it.jobId, { status: "undone", reason });
        await db.saveNotice({ kind: "change-undone", siteId: it.site.id, jobId: it.jobId, text: `${reason}: ${(it.changes || []).length} change(s) put back` });
        await ping(it.changes);
        done("undone", reason); continue;
      }
      // apply
      const refuse = async (why) => { await db.clearRequest(it.jobId, `not applied: ${why}`); done("refused", why); };
      if (it.status !== "proposed") { await refuse("it is no longer a proposal"); continue; }
      if (s.stoppedBy) { await refuse(s.stoppedReason || "the website is paused"); continue; }
      if (!it.site.edgeEnabled) { await refuse("this website has no write route yet (Connect through Cloudflare)"); continue; }
      const changes = it.changes || [];
      if (!changes.length) { await refuse("the proposal has no changes"); continue; }
      const urls = [...new Set(changes.map((c) => c.url))];
      const readPages = readPagesFor(it.site);
      const before = await readPages(urls);
      const drift = changes.filter((c) => c.field !== "jsonld" && norm(before[c.url]?.fields?.[c.field]) !== norm(c.before));
      if (drift.length) { await refuse(`the page changed since the proposal (${drift.map((c) => `${c.field} on ${c.url}`).join(", ")})`); continue; }
      if (urls.some((u) => before[u]?.status !== 200)) { await refuse("a page did not answer with 200"); continue; }
      const applier = applierFor(it.site, it.jobId);
      await applier.apply(it.site, changes);
      const after = await readPages(urls);
      const check = liveCheck(changes, before, after);
      if (!check.ok) {
        await applier.undo(it.site, before);
        await db.markJob(it.jobId, { status: "undone", reason: `live check failed: ${check.reasons.join("; ")}` });
        await db.saveNotice({ kind: "change-undone", siteId: it.site.id, jobId: it.jobId, text: `Applied on request, then put back: ${check.reasons.join("; ")}` });
        done("undone", check.reasons.join("; ")); continue;
      }
      const appliedAt = now();
      const watchUntil = s.watchDays ? new Date(Date.parse(appliedAt) + s.watchDays * 86400000).toISOString() : null;
      await db.markJob(it.jobId, { status: "applied", reason: "applied on request", before, appliedAt, watchUntil });
      await db.saveNotice({ kind: "change-applied", siteId: it.site.id, jobId: it.jobId, text: `${changes.length} change(s) applied on request: ${String(it.why || "").slice(0, 300)}` });
      const entry = entryFor({ jobId: it.jobId, type: it.type, status: "applied", appliedAt, changes, why: it.why });
      if (entry) await db.saveResult(entry, { jobId: it.jobId, siteId: it.site.id });
      await ping(changes);
      done("applied");
    } catch (e) {
      try { await db.clearRequest(it.jobId, `not done: ${String(e.message).slice(0, 200)}`); } catch { /* reported below */ }
      done("error", e.message);
    }
  }
  return out;
}

/**
 * Measure open results (14 and 28 days, against the rest of the site) and run the watch: a change whose 14-day result
 * is a clear loss is queued for undo; the next tick puts it back. A 28-day loss is reported, not undone (the watch has
 * ended; a person can still press Undo). fetchSeriesFor(property) -> (pages, from, to) -> series.
 */
export async function measureResults({ db, fetchSeriesFor, now = () => new Date().toISOString() }) {
  const out = { measured: 0, undoQueued: 0, errors: [] };
  for (const site of (await db.openResults()) || []) {
    if (!site.property || !site.entries?.length) continue;
    const fetch1 = fetchSeriesFor(site.property);
    let updated;
    try {
      updated = await measure(site.entries, { now: now(), property: site.property, undone: new Set(site.undone || []),
        fetchSeries: async (pages, from, to) => ({ series: await fetch1(pages, from, to), siteDaily: site.siteDaily || {} }) });
    } catch (e) { out.errors.push(`${site.siteName}: ${e.message}`); continue; }
    for (const e of updated) {
      const label = e.label || overall(e);
      await db.updateResult(e.job, { ...e, label });
      out.measured++;
      const w14 = e.windows?.[14];
      if (w14?.final && w14.label === "loss" && label !== "undone") {
        await db.requestUndo(e.job, `the watch: after 14 days the changed pages did worse than the rest of the site (${w14.reason || "loss"})`);
        out.undoQueued++;
      }
    }
  }
  return out;
}

/** Whether this week's email is due: from Monday 08:00 London time (owner's choice, D93) until it has gone out. */
export function weeklyDue(nowIso, { timeZone = "Europe/London", hour = 8 } = {}) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(nowIso)).map((x) => [x.type, x.value]));
  return !(p.weekday === "Mon" && Number(p.hour) < hour);
}

/** The weekly email: agency staff get the full view, the site's client users the client view. Once per address per week. */
export async function weeklyStep({ db, send, now = () => new Date().toISOString(), portalUrl = "" }) {
  const at = now();
  if (!send) return { skipped: "no sender" };
  if (!weeklyDue(at)) return { skipped: "not yet" };
  const period = reportPeriod(at);
  const mark = await db.runtimeGet("weekly");
  if (mark?.from === period.from) return { skipped: "already sent" };
  const sent = new Set((await db.reportsSent(period.from)) || []);
  const list = [];
  for (const x of (await db.weeklyInput(period.from, period.to)) || []) {
    let settings;
    try { settings = resolveSettings({}, fromRow(x.settings || {})); } catch { continue; }
    const base = { site: x.site, settings, records: x.records || [], entries: x.entries || [], siteData: x.siteData || {} };
    for (const to of x.agency || []) list.push({ ...base, to, audience: "agency" });
    for (const to of x.clients || []) if (!(x.agency || []).includes(to)) list.push({ ...base, to, audience: "client" });
  }
  const mails = weeklyEmails(list, { now: at, portalUrl }).filter((m) => !sent.has(m.to));
  const out = { period, sent: 0, failed: 0 };
  for (const m of mails) {
    try { await send(m); await db.reportSent(m); out.sent++; } catch { out.failed++; }
  }
  if (!out.failed) await db.runtimeSet("weekly", { from: period.from, sent: out.sent, at });
  return out;
}

// Daily limits and brakes (topic 3). Pure: every check takes the resolved settings and today's ledger and says yes
// or no with the reason, so the same answer shows in the portal, the log and the tests.
//
// ledger = { jobsStarted, aiUsd, changes, noticeJobs, failures, pageChanges: [{ url, at }] } for the site, today
// (pageChanges covers at least the last 7 days for the per-page limit).

import { isRunnable, needsNotice } from "./catalogue.mjs";

const DAY = 86400000;
export const emptyLedger = () => ({ jobsStarted: 0, aiUsd: 0, changes: 0, noticeJobs: 0, failures: 0, pageChanges: [] });

/** Brake: has the site had enough failed or undone changes today to pause it? */
export const shouldPause = (s, ledger) => s.failuresToPause > 0 && (ledger.failures || 0) >= s.failuresToPause;

/** May a job of this type start now? { ok, reason, wait } (wait: try again tomorrow rather than a hard no). */
export function canStartJob(type, s, ledger = emptyLedger()) {
  if (s.mode === "off") return { ok: false, reason: s.stoppedReason || "site is off" };
  if (!isRunnable(type)) return { ok: false, reason: `${type} is not an Auto job` };
  if (s.disabledJobs.includes(type)) return { ok: false, reason: `${type} is switched off for this site` };
  if (shouldPause(s, ledger)) return { ok: false, reason: `${ledger.failures} failed or undone changes today; site pauses`, pause: true };
  if (ledger.jobsStarted >= s.jobsPerDay) return { ok: false, wait: true, reason: `daily job limit reached (${s.jobsPerDay})` };
  if (needsNotice(type) && ledger.noticeJobs >= s.noticeJobsPerDay) return { ok: false, wait: true, reason: `daily limit for Auto + notice jobs reached (${s.noticeJobsPerDay})` };
  // A job may spend up to its cap, so it starts only if the cap still fits in the daily amount (when one is set).
  if (s.aiBudgetUsdPerDay !== null && ledger.aiUsd + s.perJobUsd > s.aiBudgetUsdPerDay + 1e-9)
    return { ok: false, wait: true, reason: `daily AI amount reached ($${ledger.aiUsd.toFixed(2)} of $${s.aiBudgetUsdPerDay.toFixed(2)})` };
  return { ok: true };
}

/** Pages of a proposed job that may still be changed: drops pages over the per-page weekly limit, then trims to today's room. */
export function allowedPages(urls, s, ledger = emptyLedger(), now = Date.now()) {
  const since = now - 7 * DAY, room = Math.max(0, s.changesPerDay - ledger.changes);
  const recent = (u) => ledger.pageChanges.filter((p) => p.url === u && Date.parse(p.at) >= since).length;
  const keep = [], dropped = [];
  for (const u of [...new Set(urls)]) {
    if (recent(u) >= s.perPagePerWeek) dropped.push({ url: u, reason: `changed ${recent(u)} times in 7 days` });
    else if (keep.length >= room) dropped.push({ url: u, reason: "daily change limit reached" });
    else keep.push(u);
  }
  return { keep, dropped };
}

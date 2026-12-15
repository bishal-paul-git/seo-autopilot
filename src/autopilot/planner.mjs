// Step 1 of topic 2: pick. Code, no AI. Takes candidate jobs found in the data the live system already collects and
// picks the ones that fit the site's limits today, best first. A candidate is
// { type, pages: [url], score, evidence: [{ metric, value, period, source }], why }.

import { canStartJob, allowedPages, emptyLedger } from "./limits.mjs";
import { needsNotice } from "./catalogue.mjs";

/** Returns { picked: [job], skipped: [{ candidate, reason }], pause } without changing the ledger passed in. */
export function pickJobs(candidates = [], s, ledger = emptyLedger(), now = Date.now()) {
  const l = { ...ledger, pageChanges: [...(ledger.pageChanges || [])] };
  const picked = [], skipped = [];
  const ranked = [...candidates].sort((a, b) => (b.score || 0) - (a.score || 0) || String(a.type).localeCompare(String(b.type)));
  for (const c of ranked) {
    if (!Array.isArray(c.evidence) || !c.evidence.length) { skipped.push({ candidate: c, reason: "no evidence" }); continue; }
    const gate = canStartJob(c.type, s, l);
    if (!gate.ok) {
      skipped.push({ candidate: c, reason: gate.reason });
      if (gate.pause) return { picked, skipped, pause: gate.reason };
      continue;
    }
    const { keep, dropped } = allowedPages(c.pages || [], s, l, now);
    if (!keep.length) { skipped.push({ candidate: c, reason: dropped[0]?.reason || "no pages" }); continue; }
    picked.push({ ...c, pages: keep, droppedPages: dropped });
    // Reserve what the job may use, so the next pick sees it.
    l.jobsStarted++; l.aiUsd += s.perJobUsd; l.changes += keep.length;
    if (needsNotice(c.type)) l.noticeJobs++;
    for (const url of keep) l.pageChanges.push({ url, at: new Date(now).toISOString() });
  }
  return { picked, skipped, pause: null };
}

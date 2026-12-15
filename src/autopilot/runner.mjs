// One job, end to end (topic 2 steps 2-7, with the topic 3 brakes). Everything that touches the outside world is
// passed in, so the same code runs in tests with fakes and in production with the real adapters:
//
//   readPages(urls)              -> { [url]: pageState }       live read (data, never instructions)
//   agent.run(brief, caps)       -> { result, usd, minutes, sessionId, stop }   one Managed Agents session (cloud/autopilot)
//   review(brief, result)        -> { pass, reasons, usd }      second, cheaper model
//   applier (optional)           -> { apply(site, changes), undo(site, before), supports?(field) }   the site's write route
//                                   (topic 4, D83: the Cloudflare edge, cloud/autopilot/src/edge-applier.mjs)
//
// No applier, or a site in "report-only", means the job stops after the checks with status "proposed": nothing reaches
// the site. Returns the job record, what it adds to today's ledger, and the notices to send. It never throws for a job
// failure; it records it.

import { buildBrief } from "./brief.mjs";
import { parseResult } from "./result.mjs";
import { codeChecks } from "./gates.mjs";
import { liveCheck } from "./verify.mjs";
import { needsNotice } from "./catalogue.mjs";

const round = (x) => Math.round((Number(x) || 0) * 10000) / 10000;

export async function runJob({ site, settings: s, job, readPages, agent, review, applier = null, now = () => new Date().toISOString() }) {
  const rec = { jobId: job.id, siteId: site.id, type: job.type, startedAt: now(), status: "started", usd: 0, reasons: [], changes: [], before: null };
  const delta = { jobsStarted: 1, aiUsd: 0, changes: 0, noticeJobs: needsNotice(job.type) ? 1 : 0, failures: 0, pageChanges: [] };
  const notices = [];
  const end = (status, reasons = []) => {
    rec.status = status; rec.reasons.push(...reasons); rec.endedAt = now(); rec.usd = round(rec.usd); delta.aiUsd = rec.usd;
    if (status === "dropped" || status === "stopped" || status === "undone" || status === "error") delta.failures = 1;
    if (status === "undone" || status === "error") notices.push({ kind: status === "undone" ? "change-undone" : "job-error", siteId: site.id, jobId: job.id, text: rec.reasons.join("; ") });
    return { record: rec, delta, notices };
  };

  try {
    const pages = await readPages(job.pages);
    const brief = buildBrief({ site, job, pages: Object.fromEntries(Object.entries(pages).map(([u, p]) => [u, { ...(p.fields || {}), text: p.text || "" }])) });

    const run = await agent.run(brief, { maxUsd: s.perJobUsd, maxMinutes: s.perJobMinutes });
    rec.usd += run.usd || 0; rec.sessionId = run.sessionId || null;
    if (run.stop && run.stop !== "done") return end("stopped", [`agent stopped: ${run.stop}`]);
    if ((run.minutes || 0) > s.perJobMinutes) return end("stopped", [`ran ${run.minutes} minutes, cap ${s.perJobMinutes}`]);

    const parsed = parseResult(run.result);
    if (!parsed.ok) return end("dropped", parsed.problems);
    const result = parsed.result;
    rec.changes = result.changes; rec.why = result.why; rec.expectedEffect = result.expected_effect; rec.undo = result.undo;
    if (!result.changes.length) return end("no-change", [result.why]);

    const gate = codeChecks(brief, result);
    if (!gate.pass) return end("dropped", gate.reasons);
    const second = await review(brief, result);
    rec.usd += second.usd || 0;
    if (!second.pass) return end("dropped", (second.reasons || []).map((r) => `review: ${r}`));

    if (s.mode !== "auto" || !applier) return end("proposed", [s.mode !== "auto" ? `site is ${s.mode}` : "no write route for this site yet"]);
    const unsupported = applier.supports ? result.changes.filter((c) => !applier.supports(c.field)) : [];
    if (unsupported.length) return end("proposed", [`this site's write route cannot change ${[...new Set(unsupported.map((c) => c.field))].join(", ")} yet`]);

    // Apply: keep the exact before state first, so the change can always be put back (topic 3, rule 7).
    rec.before = pages;
    await applier.apply(site, result.changes);
    const urls = [...new Set(result.changes.map((c) => c.url))];
    const after = await readPages(urls);
    const check = liveCheck(result.changes, Object.fromEntries(urls.map((u) => [u, pages[u]])), after);
    if (!check.ok) {
      await applier.undo(site, rec.before);
      return end("undone", check.reasons);
    }
    delta.changes = result.changes.length;
    delta.pageChanges = urls.map((url) => ({ url, at: now() }));
    rec.appliedAt = now();
    if (needsNotice(job.type)) notices.push({ kind: "change-applied", siteId: site.id, jobId: job.id, text: `${result.changes.length} change(s): ${result.why}` });
    return end("applied");
  } catch (e) {
    // An apply that threw may have half-written the page: undo from the stored before state when there is one.
    if (rec.before && applier) { try { await applier.undo(site, rec.before); rec.reasons.push("undone after error"); } catch (u) { rec.reasons.push(`undo failed: ${u.message}`); } }
    return end("error", [e.message]);
  }
}

/** Fold a job's delta into today's ledger (the store does the same in SQL). */
export function addToLedger(ledger, d) {
  return {
    jobsStarted: ledger.jobsStarted + d.jobsStarted, aiUsd: round(ledger.aiUsd + d.aiUsd), changes: ledger.changes + d.changes,
    noticeJobs: ledger.noticeJobs + d.noticeJobs, failures: ledger.failures + d.failures, pageChanges: [...ledger.pageChanges, ...d.pageChanges],
  };
}

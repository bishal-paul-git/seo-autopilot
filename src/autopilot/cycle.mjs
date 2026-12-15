// One site's turn (D90): the glue between the pieces of topics 2, 3 and 5. Everything outside is injected, so the same
// code runs with fakes in tests and with the real adapters in production:
//
//   store: { saveJob(record) -> id, saveNotice(notice), saveResult(entry, record), pauseSite(siteId, reason) }
//   run:   { readPages, agent, review, applier }   as runJob() in runner.mjs takes them; applier may also be a function
//          (job) -> applier, for a write route that records which job wrote what (the edge applier, D93)
//
// Order: candidates -> planner (limits) -> one job at a time through runJob -> ledger -> brake. A site that reaches its
// failure limit is paused at once and told by an urgent notice; the remaining picked jobs do not start. An applied
// change becomes a results entry (topic 5). The cycle never throws for a job; a store failure does throw, because a
// job whose record cannot be written must not be followed by more jobs.

import { pickJobs } from "./planner.mjs";
import { runJob, addToLedger } from "./runner.mjs";
import { shouldPause, emptyLedger } from "./limits.mjs";
import { entryFor } from "./results.mjs";

export async function runSite({ site, settings: s, candidates = [], ledger = emptyLedger(), store, run, now = () => new Date().toISOString(), newId = () => crypto.randomUUID(), maxJobs = Infinity }) {
  const out = { siteId: site.id, ran: [], skipped: [], paused: null, ledger };
  if (s.mode === "off") { out.skipped = candidates.map((c) => ({ candidate: c, reason: s.stoppedReason || "site is off" })); return out; }
  const plan = pickJobs(candidates, s, ledger, Date.parse(now()));
  out.skipped = plan.skipped;
  if (plan.pause) return pause(out, plan.pause);
  // maxJobs: how many to run in this call (a scheduler tick must end within its time limit); the rest run next time.
  for (const picked of plan.picked.slice(0, maxJobs)) {
    const job = { ...picked, id: newId() };
    const applier = typeof run.applier === "function" ? run.applier(job) : run.applier;
    const { record, delta, notices } = await runJob({ site, settings: s, job, now, ...run, applier });
    record.evidence = job.evidence;
    if (record.status === "applied" && s.watchDays) record.watchUntil = new Date(Date.parse(record.appliedAt) + s.watchDays * 86400000).toISOString();
    await store.saveJob(record);
    for (const n of notices) await store.saveNotice({ ...n, siteName: site.name });
    const entry = entryFor(record);
    if (entry) await store.saveResult(entry, record);
    out.ran.push({ jobId: job.id, type: job.type, status: record.status, usd: record.usd });
    out.ledger = addToLedger(out.ledger, delta);
    if (shouldPause(s, out.ledger)) return pause(out, `${out.ledger.failures} failed or undone changes today`);
  }
  return out;

  async function pause(o, reason) {
    await store.pauseSite(site.id, reason);
    await store.saveNotice({ kind: "site-paused", siteId: site.id, siteName: site.name, text: `Paused: ${reason}. Nothing more runs on this site until you switch it back on.` });
    return { ...o, paused: reason };
  }
}

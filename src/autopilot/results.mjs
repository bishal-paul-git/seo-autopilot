// Topic 5, drafted (D89): how each change is measured. Pure: no I/O.
//
// A change that went live (job status "applied") becomes one scorecard entry and is measured with the live system's
// tested method (src/analysis/scorecard.mjs, D58): the changed pages' Search Console clicks or impressions over the 14
// and 28 days before the change against the same span after it (starting 3 days later), allowing for how the rest of
// the site moved over the same days. Labels: win | loss | flat | too_early | not_enough_data. The 28-day watch
// (verify.mjs, topic 3) still decides undo; this decides what the owner is told the change did.
//
// Proposed changes (report-only, or a field the write route cannot change) never went live, so they are not measured:
// the report lists them as "would have changed".

import { day, addDays, dataThrough, queryRange, scoreEntry, dueEntries, summarise, overall, SPANS, DATA_LAG, LAG } from "../analysis/scorecard.mjs";
import { jobType } from "./catalogue.mjs";

export const MAX_RESULT_PAGES = 20;
export const LABELS = {
  win: "Better than the rest of the site",
  loss: "Worse than the rest of the site",
  flat: "No clear difference",
  too_early: "Too early to tell",
  not_enough_data: "Too little search data to judge",
};

/** The scorecard entry for one job record, or null when nothing went live. */
export function entryFor(record) {
  if (!record || record.status !== "applied" || !Number.isFinite(Date.parse(record.appliedAt))) return null;
  const pages = [...new Set((record.changes || []).map((c) => c?.url).filter((u) => typeof u === "string" && /^https?:\/\//.test(u)))].slice(0, MAX_RESULT_PAGES);
  if (!pages.length) return null;
  return {
    job: record.jobId, kind: record.type, basis: "change applied", title: jobType(record.type)?.name || record.type,
    why: String(record.why || "").slice(0, 300), pages, fields: [...new Set(record.changes.map((c) => c.field))],
    changedAt: day(Date.parse(record.appliedAt)), createdAt: record.appliedAt, status: "open", windows: {},
  };
}

/** The first day a result can be known for an entry: the 14-day window's after-span plus Search Console's lag. */
export const firstResultOn = (entry) => addDays(entry.changedAt, LAG + Math.min(...SPANS) - 1 + DATA_LAG + 1);

/**
 * Measure what can be measured today. entries: the site's open entries. fetchSeries(pages, from, to) returns
 * { series, siteDaily } (page daily rows summed and the site's daily totals, from Search Console). An undone change is
 * closed with its undo as the result, not scored. Returns the updated entries.
 */
export async function measure(entries, { now = new Date().toISOString(), fetchSeries, undone = new Set(), property = null, max = 8 } = {}) {
  const through = dataThrough(now), out = [];
  for (const e of entries) {
    if (undone.has(e.job) && e.status !== "closed") out.push({ ...e, status: "closed", label: "undone", updatedAt: now });
  }
  for (const e of dueEntries(entries.filter((x) => !undone.has(x.job)), through, max)) {
    const { from, to } = queryRange(e, through);
    const data = await fetchSeries(e.pages, from, to);
    out.push(scoreEntry(e, { ...data, through, now, property }));
  }
  return out;
}

/** One plain line for a measured entry, with the evidence behind the label. */
export function resultLine(entry) {
  const label = entry.label || overall(entry);
  if (label === "undone") return `${entry.title}: undone by the watch, so it is not measured.`;
  const w = entry.windows?.[28]?.final ? entry.windows[28] : entry.windows?.[14]?.final ? entry.windows[14] : null;
  const span = w === entry.windows?.[28] ? 28 : 14;
  if (!w) return `${entry.title}: ${LABELS.too_early.toLowerCase()}; first result on ${firstResultOn(entry)}.`;
  return `${entry.title}: ${LABELS[w.label] || w.label} after ${span} days${span === 14 ? " (provisional)" : ""}. ${w.reason}`;
}

export { summarise };

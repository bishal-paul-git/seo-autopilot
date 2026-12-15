// Step 6 of topic 2 and rules 4-5 of topic 3: after a change goes live, read the page back and compare; later, watch
// it in Search Console. Pure: pass the page states read before and after, get a verdict.
//
// A page state is { status, noindex, fields: { title, meta_description, h1, canonical, ... } } as read from the live page.

import { judgeChange, WATCH_DEFAULTS } from "../analysis/watch.mjs";

/** { ok, reasons }: the page loads, is still indexable, carries every change, and nothing else we track moved. */
export function liveCheck(changes, before = {}, after = {}) {
  const reasons = [];
  for (const [url, b] of Object.entries(before)) {
    const a = after[url];
    if (!a) { reasons.push(`${url}: could not be read back`); continue; }
    if (a.status !== 200) reasons.push(`${url}: answers ${a.status}`);
    if (a.noindex && !b.noindex) reasons.push(`${url}: is now noindex`);
    const mine = changes.filter((c) => c.url === url);
    for (const c of mine) {
      const v = a.fields?.[c.field];
      // Fields that add (links, JSON-LD, sections) are checked by presence; fields that replace, by equality.
      const ok = /_add$|^jsonld$|^body_section$|^answer_block$/.test(c.field) ? typeof v === "string" && v.includes(c.after) : v === c.after;
      if (!ok) reasons.push(`${url}: ${c.field} is not the new value`);
    }
    for (const [f, v] of Object.entries(b.fields || {})) {
      if (mine.some((c) => c.field === f)) continue;
      if ((a.fields || {})[f] !== v) reasons.push(`${url}: ${f} changed although this job did not change it`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * The 28-day watch (topic 3, rule 5), on the live system's tested method (src/analysis/watch.mjs): a changed page
 * that loses clicks clearly against untouched pages is undone. change: { id, appliedAt, urls }.
 */
export function watchVerdict(change, ctx, s) {
  const r = judgeChange({ pr: change.id, mergedAt: change.appliedAt, urls: change.urls }, ctx, { ...WATCH_DEFAULTS, span: s.watchDays });
  return { id: change.id, verdict: r.verdict === "revert" ? "undo" : r.verdict, reasons: r.reasons, done: r.done };
}

// Step 1 of topic 2, the input side (D90): candidate jobs from data the live system already collects. Pure, no AI.
// The planner (planner.mjs) then picks among them within the site's limits.
//
//   insights: the output of src/analysis/search.mjs analyze() on the site's Search Console rows (ctrUnderperformers)
//   audit:    { issues: [{ rule, severity, url, detail }] } from the crawler (src/audit/rules.mjs)
//   period:   the Search Console date range the insights cover, quoted in every evidence item
//
// Only problems the first write route can fix become candidates (title, meta description, h1, structured data); every
// candidate carries its evidence, so the brief, the gate and the report can quote where the job came from.
//
// searchPages (optional): the pages that showed in Search Console over the period. When given, a crawler finding of low
// or medium severity counts only on such a page: a missing heading on a sign-in or dashboard page that never appears in
// search is not worth an agent session (found on the owner's sites, D90). High-severity findings always count.

const SEV = { high: 40, medium: 18, low: 5 };
const AUDIT = {
  "title-missing": "titles-meta", "title-long": "titles-meta", "title-short": "titles-meta", "title-duplicate": "titles-meta",
  "desc-missing": "titles-meta", "desc-long": "titles-meta", "desc-short": "titles-meta", "desc-duplicate": "titles-meta",
  "h1-missing": "technical-fixes", "h1-multiple": "technical-fixes", "h1-long": "technical-fixes",
  "jsonld-invalid": "structured-data", "jsonld-article-incomplete": "structured-data",
};
export const CANDIDATE_RULES = Object.keys(AUDIT);
const WHY = { "titles-meta": "title and description", "technical-fixes": "main heading", "structured-data": "structured data" };

/** Same host as the site (www ignored), http(s) only: crawler and Search Console rows are data. */
function onSite(u, host) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) && x.hostname.toLowerCase().replace(/^www\./, "") === host ? x.href : null; } catch { return null; }
}
/** Host-free, slash-free key, so https://www.x.com/a/ and https://x.com/a match. */
const norm = (u) => { try { const x = new URL(u); return x.pathname.replace(/\/+$/, "") || "/"; } catch { return null; } };

/** [{ type, pages: [url], score, evidence, why }], one per job type and page, best first, at most `max`. */
export function findCandidates({ siteUrl, insights = {}, audit = {}, period = null, searchPages = null, max = 20 } = {}) {
  let host; try { host = new URL(siteUrl).hostname.toLowerCase().replace(/^www\./, ""); } catch { return []; }
  const by = new Map();
  const add = (type, url, score, ev) => {
    const u = onSite(url, host);
    if (!u) return;
    const k = `${type} ${u}`, c = by.get(k) || { type, pages: [u], score: 0, evidence: [] };
    c.score += score; c.evidence.push(ev); by.set(k, c);
  };
  const when = period ? `${period.from} to ${period.to}` : "latest Search Console period";
  for (const r of insights.ctrUnderperformers || []) {
    add("titles-meta", r.page, Math.max(1, Number(r.estimatedLostClicks) || 0) * 6, {
      metric: "ctr", value: `${(r.ctr * 100).toFixed(1)}% at position ${r.position} on ${r.impressions} impressions; the site usually earns ${(r.expectedCtr * 100).toFixed(1)}% there`,
      period: when, source: "search-console" });
  }
  for (const i of audit.issues || []) {
    const type = AUDIT[i.rule];
    if (!type) continue;
    if (searchPages && i.severity !== "high" && !searchPages.has(norm(i.url))) continue;
    add(type, i.url, SEV[i.severity] || 5, { metric: i.rule, value: String(i.detail || "found on the page").slice(0, 200), period: "latest crawl", source: "crawler" });
  }
  return [...by.values()].map((c) => ({ ...c, score: Math.round(c.score * 10) / 10,
    why: `Fix the ${WHY[c.type]} of ${c.pages[0]}: ${c.evidence.map((e) => e.metric).join(", ")}` }))
    .sort((a, b) => b.score - a.score || a.pages[0].localeCompare(b.pages[0])).slice(0, max);
}

/** The searchPages set for findCandidates from Search Console rows ({ page } or { url }). */
export const pagesInSearch = (rows = []) => new Set(rows.map((r) => norm(r.page || r.url)).filter(Boolean));

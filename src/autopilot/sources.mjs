// Free data sources for the new system (D96), pure: no network, no writes. The runner (cloud/autopilot) fetches the raw
// answers with the user's own keys and stores what these functions return as site data, once a week per site.
//   - crawlers: which search engines and AI assistants fetched the site's pages over the last 7 days, and what they got
//     back (Cloudflare zone analytics, free on every plan; only for sites that run through Cloudflare).
//   - bing: queries, pages and crawl health from Bing Webmaster Tools (free key; Bing also feeds ChatGPT search).
// Both are facts about visits and searches; nothing here is an estimate.

export const SOURCE_EVERY_DAYS = 7;

// Order matters: the first pattern that matches names the visitor. Verified-bot status is not available on every plan,
// so a user agent that only claims to be Googlebot is counted as Googlebot; the report says so.
const BOTS = [
  ["Google", "search", /googlebot|google-inspectiontool|googleother|storebot-google/i],
  ["Bing", "search", /bingbot|bingpreview|msnbot/i],
  ["Yandex", "search", /yandex(bot|images)/i],
  ["DuckDuckGo", "search", /duckduckbot|duckassistbot/i],
  ["Apple", "search", /applebot/i],
  ["Seznam", "search", /seznambot/i],
  ["Baidu", "search", /baiduspider/i],
  ["Naver", "search", /yeti\//i],
  ["ChatGPT", "ai", /gptbot|chatgpt-user|oai-searchbot/i],
  ["Claude", "ai", /claudebot|claude-user|claude-searchbot|anthropic-ai/i],
  ["Perplexity", "ai", /perplexitybot|perplexity-user/i],
  ["Gemini / Google AI", "ai", /google-extended|google-cloudvertexbot/i],
  ["Meta AI", "ai", /meta-externalagent|meta-externalfetcher|facebookbot/i],
  ["Common Crawl", "ai", /ccbot/i],
  ["Amazon", "ai", /amazonbot/i],
  ["ByteDance", "ai", /bytespider/i],
  ["Mistral", "ai", /mistralai-user/i],
  ["Ahrefs", "seo-tool", /ahrefsbot|ahrefssiteaudit/i],
  ["Semrush", "seo-tool", /semrushbot|siteauditbot/i],
  ["Majestic", "seo-tool", /mj12bot/i],
  ["Moz", "seo-tool", /dotbot|rogerbot/i],
];

/** { name, kind } for a user agent, or null for a browser or an unknown client. */
export function classifyBot(userAgent) {
  const ua = String(userAgent || "");
  for (const [name, kind, re] of BOTS) if (re.test(ua)) return { name, kind };
  return null;
}

const statusClass = (s) => (s >= 500 ? "5xx" : s >= 400 ? "4xx" : s >= 300 ? "3xx" : s >= 200 ? "2xx" : "other");

/**
 * Crawler visits from Cloudflare's httpRequestsAdaptiveGroups rows ({ count, dimensions: { userAgent, edgeResponseStatus,
 * clientRequestPath? } }). Returns totals per crawler with status classes, the paths that answered crawlers with an
 * error, and the AI assistants that did not visit at all.
 */
export function crawlerReport(groups = [], { from = null, to = null, sampled = false } = {}) {
  const by = new Map(), errors = new Map();
  for (const g of groups || []) {
    const bot = classifyBot(g?.dimensions?.userAgent);
    if (!bot) continue;
    const n = Number(g.count) || 0, cls = statusClass(Number(g.dimensions.edgeResponseStatus) || 0);
    const row = by.get(bot.name) || { bot: bot.name, kind: bot.kind, hits: 0, "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0, other: 0 };
    row.hits += n; row[cls] += n; by.set(bot.name, row);
    const path = g.dimensions.clientRequestPath;
    if (path && (cls === "4xx" || cls === "5xx") && bot.kind !== "seo-tool") {
      const k = `${g.dimensions.edgeResponseStatus} ${path}`;
      errors.set(k, { status: Number(g.dimensions.edgeResponseStatus), path, hits: (errors.get(k)?.hits || 0) + n, bots: [...new Set([...(errors.get(k)?.bots || []), bot.name])] });
    }
  }
  const crawlers = [...by.values()].sort((a, b) => b.hits - a.hits);
  const seen = new Set(crawlers.map((c) => c.bot));
  const kinds = (k) => crawlers.filter((c) => c.kind === k).reduce((s, c) => s + c.hits, 0);
  return {
    from, to, source: "Cloudflare zone analytics", sampled: !!sampled,
    totals: { search: kinds("search"), ai: kinds("ai"), seoTools: kinds("seo-tool") },
    crawlers,
    errorPaths: [...errors.values()].sort((a, b) => b.hits - a.hits).slice(0, 20),
    notSeen: ["Google", "Bing", "ChatGPT", "Claude", "Perplexity"].filter((n) => !seen.has(n)),
    note: "Counted by user agent: a client that only pretends to be a crawler is counted as that crawler. Small numbers over 7 days are normal for small sites.",
  };
}

// D99: what in a crawler report is worth telling the agency the same day rather than in Monday's email. Only crawlers
// that matter for search and AI answers; only clear signals over the 7 days, so a quiet week sends nothing.
const ALERT_BOTS = ["Google", "Bing", "ChatGPT", "Claude", "Perplexity", "Gemini / Google AI", "Meta AI", "Apple", "DuckDuckGo"];
export const ALERT_MIN_HITS = 20; // fewer fetches than this is too little to judge a refusal rate
export const ALERT_REFUSED_SHARE = 0.2; // a fifth or more of a crawler's fetches refused or failed

/** Plain-English alerts for a crawler report (crawlerReport output), [] when nothing needs telling. */
export function crawlerAlerts(report) {
  if (!report || !Array.isArray(report.crawlers) || report.error || report.missing) return [];
  const out = [];
  for (const c of report.crawlers) {
    if (!ALERT_BOTS.includes(c.bot)) continue;
    const bad = (Number(c["4xx"]) || 0) + (Number(c["5xx"]) || 0), hits = Number(c.hits) || 0;
    if (hits >= ALERT_MIN_HITS && bad / hits >= ALERT_REFUSED_SHARE) {
      const paths = (report.errorPaths || []).filter((e) => (e.bots || []).includes(c.bot)).slice(0, 3).map((e) => `${e.status} ${e.path}`);
      out.push(`${c.bot} was refused or got an error on ${bad} of ${hits} fetches (${Math.round((bad / hits) * 100)}%) from ${report.from} to ${report.to}${paths.length ? `, for example ${paths.join(", ")}` : ""}.`);
    } else if ((c.bot === "Google" || c.bot === "Bing") && (Number(c["5xx"]) || 0) >= 3) {
      out.push(`${c.bot} got a server error (5xx) on ${c["5xx"]} fetches from ${report.from} to ${report.to}.`);
    }
  }
  const total = report.crawlers.reduce((a, c) => a + (Number(c.hits) || 0), 0);
  if ((report.notSeen || []).includes("Google") && total >= ALERT_MIN_HITS) out.push(`Google did not fetch any page from ${report.from} to ${report.to}, while other crawlers did.`);
  return out;
}

// Bing's JSON API wraps dates as "/Date(1700000000000)/" or "/Date(1700000000000-0800)/".
export const bingDate = (v) => { const m = /\/Date\((-?\d+)/.exec(String(v || "")); return m ? new Date(Number(m[1])).toISOString().slice(0, 10) : null; };
const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round1 = (v) => Math.round(v * 10) / 10;

/** Sums weekly rows per key (query or page) and keeps the most-shown ones. Position is impression-weighted. */
function sumRows(rows = [], keyOf, max) {
  const m = new Map();
  let first = null, last = null;
  for (const r of rows || []) {
    const k = keyOf(r); if (!k) continue;
    const d = bingDate(r.Date); if (d) { first = !first || d < first ? d : first; last = !last || d > last ? d : last; }
    const x = m.get(k) || { key: k, clicks: 0, impressions: 0, posSum: 0 };
    const imp = n0(r.Impressions);
    x.clicks += n0(r.Clicks); x.impressions += imp; x.posSum += n0(r.AvgImpressionPosition) * imp; m.set(k, x);
  }
  const list = [...m.values()].sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks).slice(0, max)
    .map((x) => ({ key: x.key, clicks: x.clicks, impressions: x.impressions, position: x.impressions ? round1(x.posSum / x.impressions) : null }));
  return { list, first, last };
}

/** Bing Webmaster answers ({ d: [...] } each, or the arrays) to one report. */
export function bingReport({ queries = [], pages = [], crawl = [] } = {}, { max = 100 } = {}) {
  const arr = (v) => (Array.isArray(v) ? v : Array.isArray(v?.d) ? v.d : []);
  const q = sumRows(arr(queries), (r) => String(r.Query || "").trim().toLowerCase(), max);
  const p = sumRows(arr(pages), (r) => String(r.Query || "").trim(), max);
  const c = arr(crawl).map((r) => ({ date: bingDate(r.Date), crawled: n0(r.CrawledPages), errors: n0(r.CrawlErrors), inIndex: n0(r.InIndex),
    blockedByRobots: n0(r.BlockedByRobotsTxt), "4xx": n0(r.Code4xx), "5xx": n0(r.Code5xx) })).filter((r) => r.date).sort((a, b) => a.date.localeCompare(b.date));
  const latest = c.at(-1) || null;
  return {
    source: "Bing Webmaster Tools", from: [q.first, p.first].filter(Boolean).sort()[0] || null, to: [q.last, p.last].filter(Boolean).sort().at(-1) || null,
    totals: { clicks: q.list.reduce((s, r) => s + r.clicks, 0), impressions: q.list.reduce((s, r) => s + r.impressions, 0) },
    queries: q.list.map(({ key, ...r }) => ({ query: key, ...r })),
    pages: p.list.map(({ key, ...r }) => ({ url: key, ...r })),
    crawl: latest ? { ...latest, crawledLast7Days: c.slice(-7).reduce((s, r) => s + r.crawled, 0), errorsLast7Days: c.slice(-7).reduce((s, r) => s + r.errors, 0) } : null,
  };
}

/**
 * Which sources are due for a site: never fetched, about a week old, or failed more than a day ago (a key added or a
 * site connected should not wait a week). siteData: { [source]: { fetchedAt, error?, missing? } }.
 */
export function dueSources(siteData = {}, available = [], now = new Date().toISOString()) {
  return available.filter((s) => {
    const d = siteData?.[s], at = d?.fetchedAt;
    const days = d?.error || d?.missing ? 1 : SOURCE_EVERY_DAYS - 0.5;
    return !at || Date.parse(now) - Date.parse(at) > days * 864e5;
  });
}

/**
 * The 7 days up to `now`: { from, to } as dates for the report and { since, until } as timestamps for the query.
 * Timestamps rather than whole days, so a site that joined Cloudflare today is counted from its first visit.
 */
export function lastWeek(now = new Date().toISOString()) {
  const t = Date.parse(now), iso = (ms) => new Date(ms).toISOString();
  return { from: iso(t - 7 * 864e5).slice(0, 10), to: iso(t).slice(0, 10), since: iso(t - 7 * 864e5).replace(/\.\d{3}Z$/, "Z"), until: iso(t).replace(/\.\d{3}Z$/, "Z") };
}

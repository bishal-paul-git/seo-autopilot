// Free data sources for the runner (D96): fetchers for Cloudflare crawler visits and Bing Webmaster Tools, and the
// weekly "sources" step that stores them as site data. Each fetcher takes fetch as a parameter so tests run without
// the network. Keys are Worker secrets of the user's own accounts: CF_ANALYTICS_TOKEN (a Cloudflare API token with
// Zone: Read and Analytics: Read) and BING_WEBMASTER_API_KEY (Bing Webmaster Tools → Settings → API access).

import { crawlerReport, bingReport, dueSources, lastWeek, crawlerAlerts } from "../../../src/autopilot/sources.mjs";

const CF_API = "https://api.cloudflare.com/client/v4";
const BING_API = "https://ssl.bing.com/webmaster/api.svc/json";

/** crawlers(host) -> crawler report for the site's Cloudflare zone, or null when the host has no active zone here. */
export function makeCrawlerFetcher({ token, fetchImpl = fetch, now = () => new Date().toISOString(), api = CF_API }) {
  const call = async (path, init = {}) => {
    const r = await fetchImpl(`${api}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error(`cloudflare ${path.split("?")[0]}: HTTP ${r.status} ${JSON.stringify(j.errors || j).slice(0, 160)}`);
    return j;
  };
  return async (host) => {
    const z = await call(`/zones?${new URLSearchParams({ name: host, status: "active" })}`);
    const zone = (z.result || [])[0];
    if (!zone) return null;
    const { from, to, since, until } = lastWeek(now());
    // Two small queries: visits by user agent and status, and the error answers by path (crawlers only, filtered here).
    const q = (dims, extra = "") => `query { viewer { zones(filter: { zoneTag: "${zone.id}" }) { httpRequestsAdaptiveGroups(limit: 5000, filter: { datetime_geq: "${since}", datetime_leq: "${until}"${extra} }, orderBy: [count_DESC]) { count dimensions { ${dims} } } } } }`;
    const gql = async (query) => {
      const j = await call("/graphql", { method: "POST", body: JSON.stringify({ query }) });
      if (j.errors?.length) throw new Error(`cloudflare graphql: ${String(j.errors[0].message).slice(0, 160)}`);
      return j.data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];
    };
    const visits = await gql(q("userAgent edgeResponseStatus"));
    const errors = await gql(q("userAgent edgeResponseStatus clientRequestPath", ", edgeResponseStatus_geq: 400"));
    // The error rows repeat visits already counted above, so only their paths are used.
    const report = crawlerReport(visits, { from, to });
    report.errorPaths = crawlerReport(errors, { from, to }).errorPaths;
    return report;
  };
}

/** bing(siteUrl) -> Bing report, or null when the site is not in the Bing account. */
export function makeBingFetcher({ key, fetchImpl = fetch, api = BING_API }) {
  const get = async (method, siteUrl) => {
    const r = await fetchImpl(`${api}/${method}?${new URLSearchParams({ siteUrl, apikey: key })}`, { headers: { Accept: "application/json" } });
    const text = await r.text();
    if (r.status === 400 && /not.*(verified|authori[sz]ed|found)/i.test(text)) return null;
    if (!r.ok) throw new Error(`bing ${method}: HTTP ${r.status} ${text.slice(0, 160)}`);
    return text ? JSON.parse(text) : { d: [] };
  };
  return async (siteUrl) => {
    const queries = await get("GetQueryStats", siteUrl);
    if (queries === null) return null;
    const pages = await get("GetPageStats", siteUrl), crawl = await get("GetCrawlStats", siteUrl);
    return bingReport({ queries, pages: pages || [], crawl: crawl || [] });
  };
}

/**
 * The weekly sources step: for at most `maxSites` sites with a due source, fetch it and store it. One failing source
 * never stops the others; its error is stored so the portal and the next tick can see it, and it is retried next week.
 * input: db.input() sites ({ site, siteData }). fetchers: { crawlers?, bing? } (absent = not configured).
 */
export async function sourcesStep({ db, sites, fetchers, maxSites = 2, now = () => new Date().toISOString() }) {
  const available = Object.keys(fetchers).filter((k) => fetchers[k]);
  if (!available.length) return { skipped: "no source configured" };
  const out = [];
  for (const x of sites || []) {
    if (out.length >= maxSites) break;
    const due = dueSources(x.siteData || {}, available, now());
    if (!due.length) continue;
    const done = {};
    for (const s of due) {
      let value;
      try {
        const r = s === "crawlers" ? await fetchers.crawlers(x.site.host) : await fetchers.bing(x.site.url);
        value = r === null ? { missing: s === "crawlers" ? "the site does not run through Cloudflare yet" : "the site is not in the Bing Webmaster account" } : r;
      } catch (e) { value = { error: String(e.message || e).slice(0, 300) }; }
      await db.saveSiteData(x.site.id, s, { ...value, fetchedAt: now() });
      done[s] = value.error ? "error" : value.missing ? "missing" : "ok";
      // D99: refused crawlers are told the same day (an urgent notice), not only in Monday's email.
      const alerts = s === "crawlers" && done[s] === "ok" ? crawlerAlerts(value) : [];
      if (alerts.length && db.saveNotice) {
        try { await db.saveNotice({ siteId: x.site.id, kind: "crawler-alert", text: alerts.join(" ") }); done.alerts = alerts.length; } catch { done.alerts = "not saved"; }
      }
    }
    out.push({ siteId: x.site.id, ...done });
  }
  return out;
}

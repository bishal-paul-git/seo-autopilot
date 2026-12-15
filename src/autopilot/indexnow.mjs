// IndexNow after a change goes live (D94; topic 1 row 5, "Indexing", Auto, no change to the site itself).
// When the system applies or undoes a change, the changed pages are sent to IndexNow so Bing, Yandex, Seznam and Naver
// re-read them soon. Google does not use IndexNow; for Google the sitemap and internal links still do the work.
//
// IndexNow needs a key file on the same host. The edge Worker sits in front of every site that can take changes, so it
// serves the key file itself (keyResponse) and no file has to be added to any website. One key for the platform: a key
// only proves the submitter controls the host, and the edge is what the platform controls. Pure: no network, no writes.

export const ENDPOINT = "https://api.indexnow.org/indexnow";
export const MAX_URLS = 100; // per submission; IndexNow allows 10,000, a job changes a handful

/** IndexNow keys: 8 to 128 letters, digits or dashes. */
export const isKey = (k) => typeof k === "string" && /^[A-Za-z0-9-]{8,128}$/.test(k);
export const keyPath = (k) => `/${k}.txt`;

/** The edge Worker's answer for the key file, or null when the request is not for it. */
export function keyResponse(url, key) {
  if (!isKey(key)) return null;
  let path;
  try { path = new URL(url).pathname; } catch { return null; }
  return path === keyPath(key) ? { body: key, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } } : null;
}

/**
 * Submissions for changed URLs, one per host (IndexNow wants the key file on the submitted host):
 * [{ endpoint, body: { host, key, keyLocation, urlList } }]. Non-http(s) and malformed URLs are dropped, duplicates
 * removed (ignoring the #fragment), at most MAX_URLS per host. allowedHosts (optional): only these hosts (without www).
 */
export function submissions(urls = [], key, { allowedHosts = null } = {}) {
  if (!isKey(key)) return [];
  const allow = allowedHosts ? new Set(allowedHosts.map((h) => String(h).toLowerCase().replace(/^www\./, ""))) : null;
  const byHost = new Map();
  for (const raw of urls) {
    let u;
    try { u = new URL(raw); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    u.hash = "";
    const host = u.hostname.toLowerCase();
    if (allow && !allow.has(host.replace(/^www\./, ""))) continue;
    if (!byHost.has(host)) byHost.set(host, { proto: u.protocol, list: [] });
    const g = byHost.get(host);
    if (!g.list.includes(u.href) && g.list.length < MAX_URLS) g.list.push(u.href);
  }
  return [...byHost].map(([host, g]) => ({ endpoint: ENDPOINT, body: { host, key, keyLocation: `${g.proto}//${host}${keyPath(key)}`, urlList: g.list } }));
}

/** The pages a job changed, from its change list. */
export const changedUrls = (changes = []) => [...new Set((changes || []).map((c) => c && c.url).filter(Boolean))];

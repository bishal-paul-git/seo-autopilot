// Crawler cache for the edge Worker (D97), pure: no network, no writes. Search engines and AI assistants fetch the same
// pages again and again; on a small shared host every fetch reaches the origin, and the host starts answering 429
// ("too many requests"). Erudience saw 614 of 993 Meta AI fetches refused that way in one week. The edge keeps a copy
// of each public HTML page for crawlers only, serves it for CRAWL_FRESH_SECONDS, and when the origin refuses or fails
// it serves the last good copy instead of the error. People always get the origin as before.
//
// Only safe pages are kept: GET without cookies or credentials, a 200 HTML answer without Set-Cookie and without
// "private" or "no-store". The edge still applies the system's SEO changes to every copy it serves, so an undo reaches
// crawlers as fast as it reaches people.

import { classifyBot } from "./sources.mjs";

export const CRAWL_FRESH_SECONDS = 600; // a copy younger than this is served without asking the origin
export const CRAWL_KEEP_SECONDS = 86400; // a copy older than that is only served when the origin refuses or fails
export const STORED_AT = "x-seo-autopilot-stored-at";
const ORIGIN_CC = "x-seo-autopilot-origin-cc";

/** The crawler's name when this request may be served from the crawler cache, otherwise null. */
export function crawlCacheable(request) {
  if (!request || request.method !== "GET") return null;
  const h = request.headers;
  if (h.get("cookie") || h.get("authorization")) return null;
  const bot = classifyBot(h.get("user-agent"));
  return bot ? bot.name : null;
}

/** Cache key on a host no browser can ask for, so people never receive a crawler copy. */
export function crawlKey(url) {
  const u = new URL(url);
  return `https://seo-autopilot-crawl.invalid/${u.host}${u.pathname}${u.search}`;
}

/** True for an origin answer that is safe to keep and hand to other crawlers. */
export function storable(response) {
  if (!response || response.status !== 200) return false;
  const h = response.headers;
  if (!/text\/html/i.test(h.get("content-type") || "")) return false;
  if (h.get("set-cookie")) return false;
  return !/no-store|private/i.test(h.get("cache-control") || "");
}

/** Headers for the copy that goes into the cache: when it was stored, and the origin's own cache-control kept aside. */
export function storedHeaders(headers, now) {
  const out = new Headers(headers);
  out.set(STORED_AT, String(now));
  if (headers.get("cache-control")) out.set(ORIGIN_CC, headers.get("cache-control"));
  out.set("cache-control", `max-age=${CRAWL_KEEP_SECONDS}`);
  return out;
}

/** Headers for a copy served to a crawler: the origin's cache-control back, and which kind of copy it was. */
export function servedHeaders(headers, label, now) {
  const out = new Headers(headers);
  const cc = out.get(ORIGIN_CC);
  out.delete(ORIGIN_CC); out.delete(STORED_AT);
  if (cc) out.set("cache-control", cc); else out.delete("cache-control");
  out.set("x-seo-autopilot-crawl-cache", label);
  const age = ageSeconds(headers, now);
  if (Number.isFinite(age)) out.set("age", String(age));
  return out;
}

export function ageSeconds(headers, now) {
  const at = Number(headers.get(STORED_AT));
  return Number.isFinite(at) && at > 0 ? Math.max(0, Math.floor((now - at) / 1000)) : Infinity;
}

/** What to do with a stored copy: "fresh" serve it, "stale" ask the origin first, "none" no copy. */
export function decide(hitHeaders, now, freshSeconds = CRAWL_FRESH_SECONDS) {
  if (!hitHeaders) return "none";
  const age = ageSeconds(hitHeaders, now);
  if (age > CRAWL_KEEP_SECONDS) return "none";
  return age < freshSeconds ? "fresh" : "stale";
}

/** The origin refused or failed: a stale copy is better for the crawler than the error. */
export const originFailed = (response) => !response || response.status === 429 || response.status >= 500;

// D101 (owner-approved): the owner's host (Hostinger) refuses Meta's AI crawler by user agent with 429 on every site,
// whatever the load. With ORIGIN_UA_REWRITE="on", the edge asks the owner's own origin for Meta's pages under a stated
// edge user agent that still names Meta, then hands the page to Meta unchanged. Only GET/HEAD, only Meta's AI agents.
export const FORWARD_UA = "Mozilla/5.0 (compatible; SEO-Autopilot-Edge/1.0; on behalf of meta-externalagent)";
// D102: Meta also crawls with a browser-style agent ("Mozilla/5.0 ... (compatible; meta-externalagent/1.1 ...)"), which
// still got 429 after D101, so the name is matched anywhere in the agent. FORWARD_UA has no "/" after the name.
const REWRITE_UA = /meta-external(agent|fetcher)\//i;

/** The request to send to the origin: the same request, or a copy with FORWARD_UA for Meta's crawler when switched on. */
export function originRequest(request, env = {}) {
  if (env.ORIGIN_UA_REWRITE !== "on" || !request || !["GET", "HEAD"].includes(request.method)) return request;
  if (!REWRITE_UA.test(request.headers.get("user-agent") || "")) return request;
  const headers = new Headers(request.headers);
  headers.set("user-agent", FORWARD_UA);
  return new Request(request, { headers });
}

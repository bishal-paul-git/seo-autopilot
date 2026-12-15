// The edge Worker of the new system (topic 4, D83). It sits in front of a site (Cloudflare proxy + a route such as
// erudience.com/*), fetches the page from the origin as usual, and rewrites the SEO fields the system changed.
// Deployed on 2026-12-15 with NO route, so it serves nothing yet. Adding a route and switching the Cloudflare proxy
// on are owner decisions (PLAN-TOPICS topic 4, step 4).
//
// It fails open: any error, a timeout reading the overrides, a non-HTML response or EDGE_PAUSED="true" serves the
// origin response untouched. Overrides are read from the database through a read-only function and cached for
// CACHE_SECONDS, so an undo is served within that time.
//
// Env: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (public by design; the function only returns what pages already show),
// EDGE_PAUSED ("true" = pass everything through), INDEXNOW_KEY (optional, D94: served at /<key>.txt on every site).

import { pageKey, rewriteHtml } from "../../../src/autopilot/edge.mjs";
import { keyResponse } from "../../../src/autopilot/indexnow.mjs";

export const CACHE_SECONDS = 60;
const READ_TIMEOUT_MS = 1500;

export async function overridesFor(key, env, { fetchImpl = fetch, cache = null } = {}) {
  const url = `${env.SUPABASE_URL}/rest/v1/rpc/autopilot_edge_overrides`;
  const cacheKey = new Request(`https://seo-autopilot-edge.invalid/${encodeURIComponent(key)}`);
  if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit.json(); }
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), READ_TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, {
      method: "POST", signal: ctl.signal,
      headers: { "content-type": "application/json", apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${env.SUPABASE_PUBLISHABLE_KEY}` },
      body: JSON.stringify({ p_key: key }),
    });
    if (!r.ok) return [];
    const rows = await r.json();
    const list = Array.isArray(rows) ? rows.filter((x) => x && typeof x.field === "string" && typeof x.after === "string") : [];
    if (cache) await cache.put(cacheKey, new Response(JSON.stringify(list), { headers: { "cache-control": `max-age=${CACHE_SECONDS}` } }));
    return list;
  } finally { clearTimeout(t); }
}

// The portal's Connections page asks this address to see whether the edge service is in front of a website. It says
// only that the service is there and whether it is paused; nothing about the site's changes.
export const HEALTH_PATH = "/.well-known/seo-autopilot-edge";

export async function handle(request, env, deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  // D94: the IndexNow key file for every site behind the edge (env INDEXNOW_KEY, a public value by design).
  const key = request.method === "GET" || request.method === "HEAD" ? keyResponse(request.url, env.INDEXNOW_KEY) : null;
  if (key) return new Response(request.method === "HEAD" ? null : key.body, { headers: key.headers });
  if (new URL(request.url).pathname === HEALTH_PATH) {
    return new Response(JSON.stringify({ ok: true, service: "seo-autopilot-edge", paused: env.EDGE_PAUSED === "true" }), {
      headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" },
    });
  }
  const origin = await fetchImpl(request);
  try {
    if (env.EDGE_PAUSED === "true" || request.method !== "GET") return origin;
    if (!origin.ok || !/text\/html/i.test(origin.headers.get("content-type") || "")) return origin;
    const list = await overridesFor(pageKey(request.url), env, deps);
    if (!list.length) return origin;
    const html = await origin.clone().text();
    const { html: out, applied, drifted } = rewriteHtml(html, list);
    if (!applied.length && !drifted.length) return origin;
    const headers = new Headers(origin.headers);
    headers.delete("content-length"); headers.delete("etag");
    headers.set("x-seo-autopilot", applied.length ? `applied=${applied.join(",")}` : "none");
    if (drifted.length) headers.set("x-seo-autopilot-drifted", drifted.join(","));
    return new Response(out, { status: origin.status, statusText: origin.statusText, headers });
  } catch {
    return origin;
  }
}

export default {
  fetch(request, env) {
    return handle(request, env, { cache: typeof caches !== "undefined" ? caches.default : null });
  },
};

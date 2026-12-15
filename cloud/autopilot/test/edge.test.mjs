import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../edge-worker/worker.mjs";
import { makeEdgeApplier } from "../src/edge-applier.mjs";

const PAGE = `<!doctype html><html><head><title>Old title | Site</title><meta name="description" content="Old description">
<meta property="og:title" content="Old title | Site"></head><body><div id="root"><h1>Old heading</h1></div></body></html>`;

function origin(body = PAGE, type = "text/html; charset=utf-8", status = 200) {
  return async (req) => String(req.url || req).includes("/rest/v1/rpc/") ? rpc(req) : new Response(body, { status, headers: { "content-type": type, "content-length": String(body.length) } });
}
let rows = [];
async function rpc(req) { return new Response(JSON.stringify(rows), { headers: { "content-type": "application/json" } }); }
const env = { SUPABASE_URL: "https://db.example", SUPABASE_PUBLISHABLE_KEY: "pk" };

test("edge worker: rewrites title, description and h1, adds the guard, reports it in a header", async () => {
  rows = [{ field: "title", before: "Old title | Site", after: "New title" }, { field: "meta_description", before: "Old description", after: "New & better" }, { field: "h1", before: "Old heading", after: "New heading" }];
  const r = await handle(new Request("https://www.example.com/a/"), env, { fetchImpl: origin() });
  const html = await r.text();
  assert.match(html, /<title>New title<\/title>/);
  assert.match(html, /name="description" content="New &amp; better"/);
  assert.match(html, /property="og:title" content="New title"/);
  assert.match(html, /<h1>New heading<\/h1>/);
  assert.match(html, /data-seo-autopilot/);
  assert.equal(r.headers.get("x-seo-autopilot"), "applied=title,meta_description,h1");
  assert.equal(r.headers.get("content-length"), null);
});

test("edge worker: drift (origin changed since the job) serves the origin value and says so", async () => {
  rows = [{ field: "title", before: "Something else", after: "New title" }];
  const r = await handle(new Request("https://example.com/a"), env, { fetchImpl: origin() });
  const html = await r.text();
  assert.match(html, /<title>Old title \| Site<\/title>/);
  assert.equal(r.headers.get("x-seo-autopilot-drifted"), "title");
});

test("edge worker: fails open (no rows, not HTML, paused, database error, script injection in values)", async () => {
  rows = [];
  let r = await handle(new Request("https://example.com/a"), env, { fetchImpl: origin() });
  assert.equal(await r.text(), PAGE);
  rows = [{ field: "title", before: null, after: "x" }];
  r = await handle(new Request("https://example.com/x.js"), env, { fetchImpl: origin("var a=1", "text/javascript") });
  assert.equal(await r.text(), "var a=1");
  r = await handle(new Request("https://example.com/a"), { ...env, EDGE_PAUSED: "true" }, { fetchImpl: origin() });
  assert.equal(await r.text(), PAGE);
  const broken = async (req) => String(req.url || req).includes("/rpc/") ? new Response("no", { status: 500 }) : origin()(req);
  r = await handle(new Request("https://example.com/a"), env, { fetchImpl: broken });
  assert.equal(await r.text(), PAGE);
  rows = [{ field: "title", before: null, after: "</title><script>alert(1)</script>" }, { field: "jsonld", before: null, after: '{"@type":"FAQPage","x":"</script><script>alert(2)</script>"}' }];
  r = await handle(new Request("https://example.com/a"), env, { fetchImpl: origin() });
  const html = await r.text();
  assert.ok(!html.includes("<script>alert"), "no executable injection");
});

test("edge applier: replaces an earlier override and undo brings it back", async () => {
  const store = new Map(); let n = 0;
  const db = {
    async active(key, field) { return [...store.values()].find((r) => r.page_key === key && r.field === field && !r.removed_at) || null; },
    async insert(row) { const id = `id${++n}`; store.set(id, { ...row, id }); return id; },
    async remove(id, reason) { store.get(id).removed_at = reason; },
    async restore(id) { store.get(id).removed_at = null; },
  };
  const site = { id: "s", edgeEnabled: true };
  await makeEdgeApplier({ db, settleMs: 0 }).apply(site, [{ url: "https://example.com/a", field: "title", before: "A", after: "B" }]);
  const second = makeEdgeApplier({ db, jobId: "j2", settleMs: 0 });
  await second.apply(site, [{ url: "https://example.com/a", field: "title", before: "B", after: "C" }]);
  assert.equal((await db.active("example.com/a", "title")).after, "C");
  await second.undo(site, { "https://example.com/a": {} });
  assert.equal((await db.active("example.com/a", "title")).after, "B");
  await assert.rejects(second.apply(site, [{ url: "https://example.com/a", field: "canonical", before: "x", after: "y" }]), /cannot be changed at the edge/);
  await assert.rejects(second.apply({ id: "s", edgeEnabled: false }, []), /not switched on/);
});

test("edge worker: the health address answers without touching the origin, for the portal's check", async () => {
  let called = false;
  const r = await handle(new Request("https://example.com/.well-known/seo-autopilot-edge"), { ...env, EDGE_PAUSED: "true" }, { fetchImpl: async () => { called = true; return new Response("x"); } });
  assert.equal(called, false);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await r.json(), { ok: true, service: "seo-autopilot-edge", paused: true });
});

test("edge worker: serves the IndexNow key file without reaching the origin (D94)", async () => {
  const key = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
  const never = async () => { throw new Error("origin must not be called"); };
  const r = await handle(new Request(`https://acme.test/${key}.txt`), { ...env, INDEXNOW_KEY: key }, { fetchImpl: never });
  assert.equal(await r.text(), key);
  assert.match(r.headers.get("content-type"), /text\/plain/);
  rows = [];
  const other = await handle(new Request(`https://acme.test/${key}.txt`), env, { fetchImpl: origin("not found", "text/plain", 404) });
  assert.equal(other.status, 404);
});

// D97: crawler cache. A fake Cache API: match/put by URL.
function fakeCache() {
  const m = new Map();
  return { m, async match(req) { const r = m.get(req.url); return r ? r.clone() : undefined; }, async put(req, res) { m.set(req.url, res); } };
}
const META = { "user-agent": "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)" };

test("edge worker: crawlers get a kept copy, people always get the origin", async () => {
  rows = [];
  const cache = fakeCache(); let calls = 0; let t = 1_000_000;
  const base = origin();
  const counted = async (req) => { if (!String(req.url || req).includes("/rest/v1/rpc/")) calls++; return base(req); };
  const deps = { fetchImpl: counted, cache, now: () => t };
  let r = await handle(new Request("https://example.com/a", { headers: META }), env, deps);
  assert.equal(r.status, 200); assert.equal(calls, 1);
  r = await handle(new Request("https://example.com/a", { headers: META }), env, deps);
  assert.equal(r.headers.get("x-seo-autopilot-crawl-cache"), "hit"); assert.equal(calls, 1);
  assert.match(await r.text(), /Old heading/);
  assert.equal(r.headers.get("x-seo-autopilot-stored-at"), null);
  // a person is never served the copy
  r = await handle(new Request("https://example.com/a", { headers: { "user-agent": "Mozilla/5.0 Firefox/140" } }), env, deps);
  assert.equal(r.headers.get("x-seo-autopilot-crawl-cache"), null); assert.equal(calls, 2);
  // a crawler with a cookie is not served from the copy either
  r = await handle(new Request("https://example.com/a", { headers: { ...META, cookie: "s=1" } }), env, deps);
  assert.equal(calls, 3);
});

test("edge worker: a stale copy is refreshed, and served instead of the origin's 429", async () => {
  rows = [];
  const cache = fakeCache(); let t = 1_000_000; let status = 200; let calls = 0;
  const fetchImpl = async (req) => { if (String(req.url || req).includes("/rest/v1/rpc/")) return rpc(req); calls++; return new Response(status === 200 ? PAGE : "slow down", { status, headers: { "content-type": status === 200 ? "text/html" : "text/plain" } }); };
  const deps = { fetchImpl, cache, now: () => t };
  await handle(new Request("https://example.com/b", { headers: META }), env, deps);
  t += 11 * 60 * 1000; status = 429;
  let r = await handle(new Request("https://example.com/b", { headers: META }), env, deps);
  assert.equal(r.status, 200); assert.equal(r.headers.get("x-seo-autopilot-crawl-cache"), "stale"); assert.equal(calls, 2);
  assert.equal(r.headers.get("age"), "660");
  // without a copy the 429 passes through untouched
  r = await handle(new Request("https://example.com/c", { headers: META }), env, deps);
  assert.equal(r.status, 429);
  // a 429 is never kept
  assert.equal(cache.m.has("https://seo-autopilot-crawl.invalid/example.com/c"), false);
  // CRAWL_CACHE=off sends every crawler fetch to the origin
  status = 200; const before = calls;
  await handle(new Request("https://example.com/b", { headers: META }), { ...env, CRAWL_CACHE: "off" }, deps);
  assert.equal(calls, before + 1);
});

test("edge worker: SEO changes are applied to crawler copies too", async () => {
  rows = [{ field: "title", before: "Old title | Site", after: "New title" }];
  const cache = fakeCache(); const deps = { fetchImpl: origin(), cache, now: () => 5 };
  await handle(new Request("https://example.com/d", { headers: META }), env, deps);
  const r = await handle(new Request("https://example.com/d", { headers: META }), env, deps);
  assert.equal(r.headers.get("x-seo-autopilot-crawl-cache"), "hit");
  assert.match(await r.text(), /<title>New title<\/title>/);
});

test("edge worker (D101): Meta's AI crawler reaches the origin under the edge user agent only when switched on", async () => {
  rows = [];
  const seen = [];
  const fetchImpl = async (req) => { if (String(req.url || req).includes("/rest/v1/rpc/")) return rpc(req); const ua = req.headers.get("user-agent"); seen.push(ua);
    return /meta-externalagent\//.test(ua) ? new Response("no", { status: 429 }) : new Response(PAGE, { headers: { "content-type": "text/html" } }); };
  let r = await handle(new Request("https://example.com/m", { headers: META }), env, { fetchImpl });
  assert.equal(r.status, 429);
  r = await handle(new Request("https://example.com/m", { headers: META }), { ...env, ORIGIN_UA_REWRITE: "on" }, { fetchImpl });
  assert.equal(r.status, 200); assert.match(seen.at(-1), /SEO-Autopilot-Edge\/1\.0; on behalf of meta-externalagent/);
  // D102: Meta's browser-style agent is rewritten too; a plain browser is not
  const BROWSER_META = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 (compatible; meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))";
  r = await handle(new Request("https://example.com/m2", { headers: { "user-agent": BROWSER_META } }), { ...env, ORIGIN_UA_REWRITE: "on" }, { fetchImpl });
  assert.equal(r.status, 200); assert.match(seen.at(-1), /SEO-Autopilot-Edge/);
  await handle(new Request("https://example.com/m3", { headers: { "user-agent": "Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36" } }), { ...env, ORIGIN_UA_REWRITE: "on" }, { fetchImpl });
  assert.equal(seen.at(-1), "Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36");
  // other crawlers and people keep their own user agent
  await handle(new Request("https://example.com/m", { headers: { "user-agent": "Googlebot/2.1" } }), { ...env, ORIGIN_UA_REWRITE: "on" }, { fetchImpl });
  assert.equal(seen.at(-1), "Googlebot/2.1");
  // a POST is never rewritten
  await handle(new Request("https://example.com/m", { method: "POST", body: "x", headers: META }), { ...env, ORIGIN_UA_REWRITE: "on" }, { fetchImpl });
  assert.match(seen.at(-1), /^meta-externalagent\//);
});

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

// The runner's public /health (D103): names of missing secrets, never values; readable from the portal (CORS); the
// last tick's time only when the database key is set.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { health } from "../runner-worker/worker.mjs";

test("runner health: names what is missing, no values, CORS for the portal", async () => {
  const env = { SUPABASE_URL: "https://x.supabase.co", RUNNER_TOKEN: "secret-token", INDEXNOW_KEY: "k", EMAIL: {}, NOTICE_FROM: "n@x.test", BING_WEBMASTER_API_KEY: "bing-secret" };
  const r = await worker.fetch(new Request("https://runner.test/health"), env);
  assert.equal(r.status, 200); assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const text = await r.text(), j = JSON.parse(text);
  assert.deepEqual(j.missing, ["SUPABASE_SERVICE_KEY", "ANTHROPIC_API_KEY", "GOOGLE_KEY_JSON"]);
  assert.deepEqual(j.sources, { crawlers: false, bing: true }); assert.equal(j.email, "cloudflare"); assert.equal(j.lastTickAt, null);
  assert.ok(!/secret/.test(text));
  // other paths still need the token and send no CORS header
  const s = await worker.fetch(new Request("https://runner.test/status"), env);
  assert.equal(s.status, 403); assert.equal(s.headers.get("access-control-allow-origin"), null);
});

test("runner health: last tick time from the database when the key is set; a database error is not fatal", async () => {
  const env = { SUPABASE_SERVICE_KEY: "svc", ANTHROPIC_API_KEY: "a", GOOGLE_KEY_JSON: "{}" };
  let j = await health(env, { db: { runtimeGet: async (k) => (k === "last_tick" ? { at: "2026-12-15T12:17:00Z", steps: { jobs: {} } } : null) } });
  assert.deepEqual(j.missing, []); assert.equal(j.lastTickAt, "2026-12-15T12:17:00Z"); assert.equal(j.steps, undefined);
  j = await health(env, { db: { runtimeGet: async () => { throw new Error("down"); } } });
  assert.equal(j.lastTickAt, null);
});

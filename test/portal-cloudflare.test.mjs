// Connect through Cloudflare (D85), in real Chromium: the card on Connections checks the domain's nameservers (DNS over
// HTTPS) and the edge service's health address, marks the steps done from those checks, and step 3 of Set up turns done
// when the edge service answers. The test server stands in for Supabase, the DNS resolver and the website.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../cloud/portal/build.mjs";

let playwright = null;
for (const from of [import.meta.url, join(process.cwd(), "package.json")]) { try { playwright = createRequire(from)("playwright"); break; } catch { /* not installed */ } }

const SITE = { id: "22222222-2222-4222-8222-222222222222", name: "Plumber", url: "https://www.plumber.co.uk/", status: "live", mode: "url", repo: null, last_snapshot_at: "2026-11-12T00:00:00Z" };
const now = () => new Date().toISOString();
const PIPE = { site: { id: SITE.id, name: "Plumber", url: SITE.url, status: "live", repo: null }, agency: true,
  schedule: { everyMinutes: 15, lastRun: now(), paused: false, lastPlanned: now(), nextPlan: now(), strategy: "approved", budgetUsd: 2, spentTodayUsd: 0 },
  connections: [{ key: "scan", name: "Website scan", state: "connected", detail: "Reads every page", at: now() }],
  counts: {}, agents: [], live: [], events: [] };

async function harness(t, state) {
  const html = { body: "" }, seen = [];
  const server = createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    const send = (code, j, type = "application/json") => { res.writeHead(code, { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, accept" }); res.end(JSON.stringify(j)); };
    const u = new URL(req.url, "http://x");
    if (req.method === "OPTIONS") return send(204, {});
    if (u.pathname === "/" || u.pathname === "/index.html") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(html.body); }
    if (u.pathname === "/auth/v1/token") return send(200, { access_token: "jwt", refresh_token: "r", expires_in: 3600, user: { email: "a@x.test" } });
    if (u.pathname === "/dns-query") { seen.push(`dns:${u.searchParams.get("name")}:${u.searchParams.get("type")}`); return send(200, { Status: 0, Answer: state.ns.map((d) => ({ name: u.searchParams.get("name"), type: 2, data: `${d}.` })) }, "application/dns-json"); }
    if (u.pathname === "/.well-known/seo-autopilot-edge") { seen.push("health"); return state.edge ? send(200, { ok: true, service: "seo-autopilot-edge", paused: false }) : send(404, { error: "not found" }); }
    const fn = u.pathname.split("/").pop();
    if (fn === "my_sites") return send(200, [{ site: SITE, data: {}, decisions: [] }]);
    if (fn === "my_org") return send(200, { id: "org-a", name: "Agency A", role: "owner" });
    if (fn === "site_pipeline") return send(200, PIPE);
    if (fn === "portfolio") return send(200, { sites: [{ site: SITE.id, name: "Plumber", url: SITE.url, agency: "Agency A", status: "live", attention: 0, reasons: [], clicks28: 10, stale: [], scorecard: {} }] });
    if (fn === "site_google") return send(200, { role: "agency", canManage: true, gscProperty: "sc-domain:plumber.co.uk", ga4Property: null, choices: { sites: [], ga4: [], checkedAt: null }, status: "connected" });
    send(200, []);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`, out = mkdtempSync(join(tmpdir(), "portal-cf-"));
  build({ url: base, key: "sb_publishable_test", workerUrl: "", out }); html.body = readFileSync(join(out, "index.html"), "utf8");
  const browser = await playwright.chromium.launch().catch(() => playwright.chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
  t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((b) => { window.__PIPE_MS = 400; window.__DOH = `${b}/dns-query`; window.__EDGE_BASE = b; }, base);
  await page.goto(`${base}/#/login`); await page.fill("input[name=email]", "a@x.test"); await page.fill("input[name=password]", "correct-horse-battery");
  await page.click("button[type=submit]"); await page.waitForSelector("#rail nav");
  if (!state.stayHome) { await page.goto(`${base}/#/s/${SITE.id}/connections`); await page.waitForSelector("#cf"); }
  return { page, seen, errors };
}

test("cloudflare card: not on Cloudflare yet, then nameservers moved, then the edge service live", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const state = { ns: ["ns1.dns-parking.com", "ns2.dns-parking.com"], edge: false };
  const { page, seen, errors } = await harness(t, state);
  await page.waitForFunction(() => /DNS not on Cloudflare/.test(document.querySelector("#cf-status")?.textContent || ""));
  const card = await page.textContent("#cf");
  assert.match(card, /now: ns1\.dns-parking\.com, ns2\.dns-parking\.com/);
  assert.match(card, /Edge service not in front yet/);
  assert.match(card, /type plumber\.co\.uk/, "the registrable domain, not www, for a .co.uk site");
  assert.match(card, /MX[\s\S]*SPF, DKIM and DMARC[\s\S]*DNS only/);
  assert.match(card, /Change nameservers[\s\S]*Full \(strict\)/);
  assert.match(card, /report-only/);
  assert.ok(await page.locator('#cf a[href="https://dash.cloudflare.com/"]').count() && await page.locator('#cf a[href="https://hpanel.hostinger.com/domains"]').count());
  assert.ok(seen.includes("dns:plumber.co.uk:NS"));
  assert.match(await page.textContent("#setup"), /Set up\s*2 of 3[\s\S]*Changes to the website: Cloudflare/);

  state.ns = ["jermaine.ns.cloudflare.com", "peaches.ns.cloudflare.com"];
  await page.click("[data-cfcheck]");
  await page.waitForFunction(() => /DNS on Cloudflare/.test(document.querySelector("#cf-status")?.textContent || "") && !/not on/.test(document.querySelector("#cf-status")?.textContent || ""));

  state.edge = true;
  await page.click("[data-cfcheck]");
  await page.waitForFunction(() => /Edge service live/.test(document.querySelector("#cf-status")?.textContent || ""));
  // A refresh of the page (the pipeline timer re-renders Connections) keeps the result and marks the steps done.
  await page.waitForFunction(() => /Set up\s*3 of 3/.test(document.querySelector("#setup")?.textContent || ""), null, { timeout: 5000 });
  assert.equal(await page.locator("#cf .steps li.done").count(), 3);
  assert.deepEqual(errors, []);
});

test("portfolio: each website shows its Cloudflare state, linking to Connections until the edge is live", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const state = { ns: ["ns1.dns-parking.com"], edge: false, stayHome: true };
  const { page, errors } = await harness(t, state);
  await page.waitForFunction(() => /Not on Cloudflare yet/.test(document.querySelector("[data-pfedge]")?.textContent || ""));
  assert.ok(await page.locator(`[data-pfedge] a[href="#/s/${SITE.id}/connections"]`).count());
  assert.deepEqual(errors, []);
});

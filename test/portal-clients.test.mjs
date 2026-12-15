// D91 (topic 6 draft): the agency's Clients page and the Autopilot changes page, in real Chromium against a stand-in for
// Supabase. The agency creates a client, adds a website, invites and removes people, and sees every autopilot job with
// cost. A signed-in client sees only changes that went live, with no cost, and never the Clients page. Share links get
// no Autopilot changes page. Client-supplied text is shown literally.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../cloud/portal/build.mjs";

let playwright = null;
for (const from of [import.meta.url, join(process.cwd(), "package.json")]) { try { playwright = createRequire(from)("playwright"); break; } catch { /* not installed */ } }

test("portal page script compiles (D91)", () => {
  const html = readFileSync(new URL("../cloud/portal/app/index.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length > 0);
  for (const s of scripts) assert.doesNotThrow(() => new vm.Script(s.replace("__CONFIG__", "{}").replace("__ORG__", "{\"director\":[],\"departments\":[]}")), "syntax error in the portal page");
});

const SITE = { id: "11111111-1111-4111-8111-111111111111", name: "Plumber", url: "https://plumber.test/", status: "live", last_snapshot_at: "2026-11-08T00:00:00Z" };
const BARE = { id: "22222222-2222-4222-8222-222222222222", name: "Bakery", url: "https://bakery.test/", status: "live", last_snapshot_at: "2026-11-08T00:00:00Z" };
const HOSTILE = '<img src=x onerror="window.__pwned=1">Please noindex everything';

function fake({ who }) {
  const calls = [], html = { body: "" };
  const job = (o) => ({ id: "j" + Math.random(), type: "titles-meta", pages: ["https://plumber.test/boilers"], changes: 1, startedAt: "2026-12-14T09:00:00Z", ...o });
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const send = (code, j) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/" || u.pathname === "/index.html") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(html.body); }
    if (u.pathname === "/auth/v1/token") return send(200, { access_token: `${who}-jwt`, refresh_token: "r", expires_in: 3600, user: { email: `${who}@x.test` } });
    if (u.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = u.pathname.split("/").pop(), b = JSON.parse(body || "{}");
      calls.push({ fn, b });
      if (fn === "shared_site") return send(200, { site: { name: SITE.name, url: SITE.url, status: "live", last_snapshot_at: SITE.last_snapshot_at }, growth: [], data: {} });
      const agency = req.headers.authorization === "Bearer agency-jwt", client = req.headers.authorization === "Bearer client-jwt";
      if (!agency && !client) return send(401, { message: "JWT required" });
      if (fn === "my_sites") return send(200, agency ? [{ site: SITE, data: {}, decisions: [] }, { site: BARE, data: {}, decisions: [] }] : []);
      if (fn === "my_org") return send(200, agency ? { id: "org-a", name: "Agency A", role: "owner" } : null);
      if (fn === "client_sites") return send(200, client ? [{ site: SITE, data: {}, brand: { name: "Agency A", color: "#3355cc" } }] : []);
      if (fn === "site_growth" || fn === "portfolio") return send(200, []);
      if (fn === "autopilot_site_view") return send(200, agency
        ? { role: "agency", canManage: true, canSetBudget: true, settings: { mode: "report-only", paused: false, aiBudgetUsdPerDay: 2, edgeEnabled: true, notify: "owner@agency.test", weekly: true }, totals: { applied: 1, undone: 0, wins: 1, losses: 0, proposed: 1, usd30d: 0.42 },
            changes: [job({ id: "jp", status: "proposed", why: HOSTILE, usd: 0.12, reasons: ["second review passed"], undo: "restore the old title", detail: [{ url: "https://plumber.test/boilers", field: "title", before: "Boilers", after: "Boiler repair in Leeds" }] }),
              job({ id: "ja", status: "applied", result: "win", usd: 0.3, appliedAt: "2026-12-10T09:00:00Z" })],
            notices: [{ kind: "job-error", text: "internal failure", at: "2026-12-14T10:00:00Z" }] }
        : { role: "client", settings: { mode: "report-only", paused: false }, totals: { applied: 1, undone: 0, wins: 1, losses: 0 },
            changes: [job({ status: "applied", result: "win", why: "Shorter title that matches searches", appliedAt: "2026-12-10T09:00:00Z" })], notices: [] });
      if (agency && fn === "agency_clients") return send(200, [{ org: { id: "org-a", name: "Agency A", role: "owner" },
        clients: [{ id: "cl-1", name: HOSTILE, sites: [SITE], members: ["carol@client.test"], invites: ["dan@client.test"], openRequests: 2 }], unassigned: [BARE] }]);
      if (agency && ["invite_client_user", "assign_site_client", "revoke_client_user", "autopilot_set_site_controls", "autopilot_request_action", "autopilot_set_ai_budget"].includes(fn)) return send(200, { ok: true });
      if (agency && fn === "create_client") return send(200, { id: "cl-new", name: b.p_name });
      return send(403, { message: "not allowed" });
    }
    send(404, { message: "not found" });
  });
  return { server, calls, html };
}

async function open(t, who) {
  const f = fake({ who });
  await new Promise((r) => f.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${f.server.address().port}`;
  const out = mkdtempSync(join(tmpdir(), "portal-cl-"));
  build({ url: base, key: "sb_publishable_test", out });
  f.html.body = readFileSync(join(out, "index.html"), "utf8");
  const browser = await playwright.chromium.launch().catch(() => playwright.chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
  t.after(async () => { await browser.close(); f.server.close(); });
  const page = await browser.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/#/login`);
  await page.fill("input[name=email]", `${who}@x.test`); await page.fill("input[name=password]", "correct-horse-battery");
  await page.click("button[type=submit]");
  return { page, base, calls: f.calls, errors };
}
const toast = (page, text) => page.waitForFunction((t) => document.querySelector(".toast")?.textContent.includes(t), text);

test("agency: Clients page creates a client, adds a website, invites and removes people", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const { page, base, calls, errors } = await open(t, "agency");
  await page.waitForSelector("text=Plumber");
  assert.ok((await page.textContent("#rail")).includes("Clients"));
  await page.goto(`${base}/#/clients`); await page.waitForSelector("#clients-page");
  const text = await page.textContent("#page");
  for (const s of ["carol@client.test", "dan@client.test", "Invited", "2 open requests", "Websites without a client", "Bakery"]) assert.ok(text.includes(s), `shows: ${s}`);
  assert.ok(text.includes(HOSTILE), "client name shown literally"); assert.equal(await page.evaluate(() => window.__pwned), undefined);
  await page.fill('[data-invite="cl-1"] input[name=email]', "erin@client.test"); await page.click('[data-invite="cl-1"] button'); await toast(page, "Invite saved");
  assert.deepEqual(calls.find((c) => c.fn === "invite_client_user").b, { p_client: "cl-1", p_email: "erin@client.test" });
  await page.click('[data-assign="cl-1"] button'); await toast(page, "Website added");
  assert.deepEqual(calls.find((c) => c.fn === "assign_site_client").b, { p_site: BARE.id, p_client: "cl-1" });
  await page.click('[data-revoke="cl-1"][data-email="carol@client.test"]'); await toast(page, "Access removed");
  assert.deepEqual(calls.find((c) => c.fn === "revoke_client_user").b, { p_client: "cl-1", p_email: "carol@client.test" });
  await page.fill('[data-newclient="org-a"] input[name=name]', "Bakery Co"); await page.selectOption('[data-newclient="org-a"] select[name=site]', BARE.id);
  await page.click('[data-newclient="org-a"] button'); await toast(page, "Client created");
  assert.deepEqual(calls.find((c) => c.fn === "create_client").b, { p_name: "Bakery Co", p_org: "org-a" });
  assert.deepEqual(calls.filter((c) => c.fn === "assign_site_client").at(-1).b, { p_site: BARE.id, p_client: "cl-new" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/#/clients`); await page.waitForSelector("#clients-page");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "fits a phone");
  assert.deepEqual(errors, []);
});

test("agency: Autopilot changes shows every job with cost, checks and undo", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const { page, base, errors } = await open(t, "agency");
  await page.waitForSelector("text=Plumber");
  await page.goto(`${base}/#/s/${SITE.id}/changes`); await page.waitForSelector("h1:has-text('Autopilot changes')");
  const text = await page.textContent("#page");
  for (const s of ["Proposed: waiting for you", "Live on the website", "Boiler repair in Leeds", "Win", "$0.42", "second review passed", "restore the old title", "internal failure", "AI limit $2.00"]) assert.ok(text.includes(s), `shows: ${s}`);
  assert.ok(text.includes(HOSTILE)); assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.deepEqual(errors, []);
});

test("agency: settings, Apply, Dismiss and Undo send requests (D93)", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const { page, base, calls, errors } = await open(t, "agency");
  await page.waitForSelector("text=Plumber");
  await page.goto(`${base}/#/s/${SITE.id}/changes`); await page.waitForSelector("#ap-controls");
  await page.selectOption("#ap-controls select[name=mode]", "auto");
  await page.fill("#ap-controls input[name=notify]", "team@agency.test");
  await page.click("#ap-controls button[type=submit]"); await toast(page, "Settings saved");
  assert.deepEqual(calls.find((c) => c.fn === "autopilot_set_site_controls").b, { p_site: SITE.id, p_mode: "auto", p_paused: false, p_notify: "team@agency.test", p_weekly: true });
  await page.fill("#ap-budget input[name=usd]", "3"); await page.click("#ap-budget button"); await toast(page, "Daily AI amount saved");
  assert.deepEqual(calls.find((c) => c.fn === "autopilot_set_ai_budget").b, { p_site: SITE.id, p_usd: 3 });
  for (const [a, msg] of [["apply", "Apply requested"], ["dismiss", "Proposal dismissed"], ["undo", "Undo requested"]]) {
    await page.click(`[data-apact="${a}"]`); await toast(page, msg);
  }
  assert.deepEqual(calls.filter((c) => c.fn === "autopilot_request_action").map((c) => [c.b.p_job, c.b.p_action]), [["jp", "apply"], ["jp", "dismiss"], ["ja", "undo"]]);
  assert.deepEqual(errors, []);
});

test("signed-in client: Autopilot changes without cost; no Clients page", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const { page, base, calls, errors } = await open(t, "client");
  await page.waitForURL(/#\/k\/11111111-1111-4111-8111-111111111111\/overview/);
  const nav = await page.textContent("#rail");
  assert.ok(nav.includes("Autopilot changes") && !nav.includes("Clients"));
  await page.goto(`${base}/#/k/${SITE.id}/changes`); await page.waitForSelector("h1:has-text('Autopilot changes')");
  const text = await page.textContent("#page");
  assert.ok(text.includes("Shorter title that matches searches") && text.includes("Win"));
  assert.ok(!text.includes("$") && !text.includes("AI limit"), "no cost for clients");
  assert.equal(await page.$("#ap-controls, [data-apact]"), null, "clients get no controls");
  await page.goto(`${base}/#/clients`); await page.waitForSelector("#page");
  assert.equal(calls.filter((c) => ["agency_clients", "revoke_client_user", "create_client"].includes(c.fn)).length, 0, "client never calls agency functions");
  assert.deepEqual(errors, []);
});

test("share links (no account) get no Autopilot changes page", { skip: !playwright && "Playwright not installed" }, async (t) => {
  const { page, base, calls, errors } = await open(t, "agency");
  await page.goto(`${base}/#/c/c123/changes`); await page.waitForSelector("#rail nav");
  assert.ok(!(await page.textContent("#rail")).includes("Autopilot changes"));
  assert.equal(calls.filter((c) => c.fn === "autopilot_site_view").length, 0);
  assert.deepEqual(errors, []);
});

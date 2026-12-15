// Renders the real portal page (cloud/portal/app/index.html, built by cloud/portal/build.mjs) against a local stand-in
// for Supabase with synthetic data, once as it is today and once per proposed variant (variants.css), and saves
// screenshots: landing page and a website's Overview, desktop and phone, light theme. Proposal tooling only (D76):
// nothing here is loaded by the product, and it makes no network calls.
//   node docs/design/erudience-alignment/capture.mjs [outDir]
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../../cloud/portal/build.mjs";
import { buildSnapshot } from "../../../src/analysis/portal.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || join(here, "previews");
mkdirSync(out, { recursive: true });
const playwright = createRequire(join(process.cwd(), "package.json"))("playwright");
const VARIANT_CSS = readFileSync(join(here, "variants.css"), "utf8");

// Synthetic example business: every number below is made up for the preview and labelled as example data.
const U = "https://example-plumbing.test";
const days = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10));
const history = days.map((day, i) => ({ day, clicks: 18 + Math.round(6 * Math.sin(i / 3)) + Math.floor(i / 2), impressions: 900 + i * 22 + Math.round(120 * Math.sin(i / 4)), position: +(14 - i * 0.12).toFixed(1), inspected: 40, indexed: 31 + Math.floor(i / 5) }));
const q = (query, page, clicks, impressions, position) => ({ query, page: `${U}${page}`, clicks, impressions, position });
const rows = [q("emergency plumber leeds", "/emergency/", 120, 2400, 4.2), q("boiler repair leeds", "/boilers/", 84, 3100, 6.8), q("blocked drain leeds", "/drains/", 51, 1500, 7.9), q("plumber headingley", "/areas/headingley/", 22, 610, 9.4), q("bathroom fitter leeds", "/bathrooms/", 12, 1900, 14.1), q("leaking pipe repair", "/leaks/", 9, 880, 17.6), q("combi boiler service cost", "/boilers/service/", 6, 1300, 22.3)];
const SNAP = buildSnapshot({
  site: { id: "p", name: "Example Plumbing", url: `${U}/` }, now: "2026-11-29T06:00:00Z",
  reports: {
    gscRows: { window: { start: "2026-11-01", end: "2026-11-28" }, rows, prevRows: rows.map((r) => ({ ...r, clicks: Math.round(r.clicks * 0.8), position: r.position + 1.1 })) },
    audit: { summary: { pagesCrawled: 46, bySeverity: { high: 1, medium: 4, low: 9 } }, issues: [], pages: [{ url: `${U}/`, status: 200, title: "Home", words: 900, description: "d" }] },
    history,
    priorities: { items: [
      { rank: 1, title: "Rewrite the title of the bathrooms page", why: "1,900 impressions at position 14 with 12 clicks (example data).", impact: "high", effort: "low", confidence: "medium", type: "ctr" },
      { rank: 2, title: "Ask Google to index 9 service-area pages", why: "9 of 40 inspected pages are not indexed (example data).", impact: "medium", effort: "low", confidence: "high", type: "index" },
      { rank: 3, title: "Add internal links to the boiler service page", why: "Position 22 with no links from the boilers hub (example data).", impact: "medium", effort: "low", confidence: "medium", type: "links" },
    ] },
    gsc: { countries: [{ key: "gbr", clicks: 290, impressions: 11000 }], devices: [{ key: "MOBILE", clicks: 210, impressions: 8200 }, { key: "DESKTOP", clicks: 80, impressions: 2800 }] },
  },
});
const site = { id: "11111111-1111-4111-8111-111111111111", name: "Example Plumbing", url: `${U}/`, status: "live", last_snapshot_at: "2026-11-29T06:00:00Z" };
const growth = days.filter((_, i) => i % 4 === 0).map((d, i) => ({ at: `${d}T06:00:00Z`, score: 62 + i * 4, keywords: 30 + i * 6, indexed: 31 + i }));

const html = { body: "" };
const server = createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const send = (code, j) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/" || u.pathname === "/index.html") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(html.body); }
  if (u.pathname === "/auth/v1/token") return send(200, { access_token: "user-jwt", refresh_token: "r", expires_in: 3600, user: { email: "owner@example.test" } });
  if (u.pathname.startsWith("/rest/v1/rpc/")) {
    const fn = u.pathname.split("/").pop();
    if (fn === "my_sites") return send(200, [{ site, data: SNAP, decisions: [] }]);
    if (fn === "my_org") return send(200, { id: "org-a", name: "Example agency", brand_name: null, brand_color: null, role: "owner" });
    if (fn === "site_growth") return send(200, growth);
    if (fn === "client_sites" || fn === "my_portfolio") return send(200, []);
    return send(200, null);
  }
  send(404, { message: "not found" });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const dist = mkdtempSync(join(tmpdir(), "seo-portal-design-"));
build({ url: origin, key: "sb_publishable_example", out: dist });
html.body = readFileSync(join(dist, "index.html"), "utf8");

const browser = await playwright.chromium.launch().catch(() => playwright.chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
const VIEWS = [["desktop", { width: 1280, height: 860 }], ["phone", { width: 390, height: 844 }]];
const VARIANTS = ["current", "a", "b", "c"];
const errors = [];
async function dress(page, v) {
  await page.evaluate(({ v, css }) => {
    document.documentElement.dataset.theme = "light";
    if (v === "current") return;
    document.documentElement.dataset.variant = v;
    if (!document.getElementById("variant-css")) { const s = document.createElement("style"); s.id = "variant-css"; s.textContent = css; document.head.appendChild(s); }
    // Proposed "by Erudience" endorsement: landing header and the app rail, small and secondary to the product name.
    const e = '<a class="endorse" href="https://erudience.com" rel="noopener"><i></i>by Erudience</a>';
    document.querySelectorAll(".lp-top .brand, .rail .brand").forEach((b) => { if (!b.nextElementSibling?.classList.contains("endorse")) b.insertAdjacentHTML("afterend", e); });
  }, { v, css: VARIANT_CSS });
  await page.waitForTimeout(250);
}
// Proposed front page (variants only): the existing landing copy is kept; added are a real product view in the hero
// (the Overview screenshot above, example data, labelled), a "Ways to use it" row for the paths that exist in this
// repository today, and the endorsement in the footer. No new claims, prices or testimonials.
async function frontPage(page, shot) {
  await page.evaluate((src) => {
    if (document.getElementById("fp-shot")) return;
    const hero = document.querySelector(".lp-hero .lp-in");
    hero.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr);gap:28px";
    if (innerWidth > 900) hero.style.gridTemplateColumns = "minmax(0,1.05fr) minmax(0,1fr)";
    const copy = document.createElement("div"); while (hero.firstChild) copy.appendChild(hero.firstChild); hero.appendChild(copy);
    hero.insertAdjacentHTML("beforeend", `<figure id="fp-shot" style="margin:0;align-self:center"><img src="${src}" alt="The website Overview in SEO Autopilot, with example data" style="width:100%;border-radius:12px;border:1px solid color-mix(in srgb,var(--side-ink) 22%,transparent);box-shadow:0 18px 50px rgba(0,0,0,.35);display:block"><figcaption style="font:11px var(--mono);color:var(--side-muted);margin-top:8px">The Overview of a connected website. Example data.</figcaption></figure>`);
    const ways = [["Hosted portal", "Invite-only. Connect a site by its address and give Google read access."], ["Your own GitHub", "Install the open-source engine with your own keys; jobs run as GitHub Actions."], ["Command line", "Run audits and reports from a terminal with npx github:bishal-paul-git/seo-autopilot."], ["AI assistants (MCP)", "A read-only MCP server lets Claude and other assistants use the data."]];
    document.getElementById("what").insertAdjacentHTML("beforebegin", `<section class="lp-sec" id="ways"><div class="lp-in"><h2>Ways to use it</h2><p class="lead">The same engine, four ways in. Pick what fits how you work.</p><div class="lp-cards">${ways.map(([h, p]) => `<div class="card"><h3>${h}</h3><p>${p}</p></div>`).join("")}</div></div></section>`);
    const f = document.querySelector(".lp-foot .lp-in"); if (f) f.insertAdjacentHTML("afterbegin", '<a class="endorse" href="https://erudience.com" rel="noopener" style="color:var(--muted)"><i></i>SEO Autopilot is an Erudience product</a>');
  }, `data:image/png;base64,${shot.toString("base64")}`);
  await page.waitForTimeout(250);
}
try {
  for (const [vname, viewport] of VIEWS) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${origin}/#/`); await page.waitForSelector("#landing h1");
    await page.click("#lp-signin"); await page.waitForSelector("#login-form"); await page.waitForTimeout(1000);
    await page.fill("#login-form input[name=email]", "owner@example.test"); await page.fill("#login-form input[name=password]", "example-pass");
    await page.click("#login-form button[type=submit]"); await page.waitForTimeout(1500);
    await page.goto(`${origin}/#/s/${site.id}/overview`); await page.waitForSelector(".kpi", { timeout: 15000 });
    const shots = {};
    for (const v of VARIANTS) { await dress(page, v); shots[v] = await page.screenshot({ path: join(out, `overview-${v}-${vname}.png`) }); }
    await ctx.close();
    for (const v of VARIANTS) {
      const c2 = await browser.newContext({ viewport, deviceScaleFactor: 1 }); const p2 = await c2.newPage();
      p2.on("pageerror", (e) => errors.push(e.message));
      await p2.goto(`${origin}/#/`); await p2.waitForSelector("#landing h1");
      await dress(p2, v); if (v !== "current") await frontPage(p2, shots[v]);
      await p2.screenshot({ path: join(out, `landing-${v}-${vname}.png`) });
      if (v !== "current") await p2.screenshot({ path: join(out, `landing-${v}-${vname}-full.png`), fullPage: true });
      await c2.close();
    }
  }
} finally { await browser.close(); server.close(); }
console.log(errors.length ? `page errors: ${errors.join(" | ")}` : "no page errors", "->", out);

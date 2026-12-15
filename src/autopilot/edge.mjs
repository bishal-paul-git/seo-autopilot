// Topic 4 (D83): the Cloudflare edge write route. A Worker in front of the site rewrites a page's SEO fields as the
// page is served; the changes live in the system's database, never in the site's own code. Pure: no network, no I/O.
// The Worker (cloud/autopilot/edge-worker/) and the applier (cloud/autopilot/src/edge-applier.mjs) call these.
//
// Safety rules built in here:
// - Only EDGE_FIELDS can be changed this way; anything else is refused by the applier.
// - Drift: a replace is served only while the origin still shows the stored "before" value. If someone edits the page
//   in the site itself (Lovable, the CMS), the origin wins and the override is reported as drifted, never forced.
// - Fail open: anything unexpected returns the origin page unchanged.
// - Single-page apps reset the title and meta in the browser (erudience.com's useDocumentTitle). A small guard script,
//   injected only on pages with overrides, puts the served values back when the app changes them, so the page Google
//   renders matches the page it fetched.

export const EDGE_FIELDS = ["title", "meta_description", "h1", "jsonld"];
export const MAX_HTML_BYTES = 2_000_000;

const decode = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'");
const encText = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const encAttr = (s) => encText(s).replace(/"/g, "&quot;");
const norm = (s) => decode(s).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

/** The key a page's overrides are stored under: host without www, path without trailing slash, no query. */
export function pageKey(url) {
  const u = new URL(url);
  const path = u.pathname.replace(/\/+$/, "") || "/";
  return `${u.hostname.toLowerCase().replace(/^www\./, "")}${path}`;
}

/** Current values of the edge fields in an HTML page (first match of each). */
export function readFields(html) {
  const head = /<head[\s>][\s\S]*?<\/head>/i.exec(html)?.[0] || "";
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
  const desc = /<meta\s+[^>]*name=["']description["'][^>]*>/i.exec(head);
  const descContent = desc && /content=["']([^"']*)["']/i.exec(desc[0]);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  return { title: title ? norm(title[1]) : null, meta_description: descContent ? norm(descContent[1]) : null, h1: h1 ? norm(h1[1]) : null };
}

/**
 * Validate and turn job changes into stored overrides. changes: [{ url, field, before, after }].
 * Returns { ok, overrides: [{ key, url, field, before, after }], problems }.
 */
export function toOverrides(changes = []) {
  const problems = [], overrides = [];
  for (const c of changes) {
    if (!EDGE_FIELDS.includes(c.field)) { problems.push(`${c.url}: ${c.field} cannot be changed at the edge yet`); continue; }
    let key; try { key = pageKey(c.url); } catch { problems.push(`${c.url}: not a valid address`); continue; }
    if (typeof c.after !== "string" || !c.after.trim()) { problems.push(`${c.url}: ${c.field} has no new value`); continue; }
    overrides.push({ key, url: c.url, field: c.field, before: c.before ?? null, after: c.after });
  }
  return { ok: problems.length === 0, overrides, problems };
}

/**
 * Apply overrides to an origin page. Returns { html, applied: [field], drifted: [field] }. Never throws: on any problem
 * the origin HTML comes back unchanged.
 */
export function rewriteHtml(html, overrides = []) {
  try {
    if (typeof html !== "string" || !overrides.length || html.length > MAX_HTML_BYTES || !/<\/head>/i.test(html)) return { html, applied: [], drifted: [] };
    const cur = readFields(html);
    const applied = [], drifted = [], served = {};
    let out = html;
    for (const o of overrides) {
      if (o.field === "jsonld") continue;
      if (o.before != null && cur[o.field] !== norm(o.before)) { drifted.push(o.field); continue; }
      if (o.field === "title") {
        if (!/<title[^>]*>[\s\S]*?<\/title>/i.test(out)) { drifted.push(o.field); continue; }
        out = out.replace(/(<title[^>]*>)[\s\S]*?(<\/title>)/i, (_, a, b) => a + encText(o.after) + b);
        out = setMetaContent(out, /property=["']og:title["']/i, o.after);
        out = setMetaContent(out, /name=["']twitter:title["']/i, o.after);
      } else if (o.field === "meta_description") {
        if (!/<meta\s+[^>]*name=["']description["'][^>]*>/i.test(out)) { drifted.push(o.field); continue; }
        out = setMetaContent(out, /name=["']description["']/i, o.after);
        out = setMetaContent(out, /property=["']og:description["']/i, o.after);
        out = setMetaContent(out, /name=["']twitter:description["']/i, o.after);
      } else if (o.field === "h1") {
        if (!/<h1[^>]*>[\s\S]*?<\/h1>/i.test(out)) { drifted.push(o.field); continue; }
        out = out.replace(/(<h1[^>]*>)[\s\S]*?(<\/h1>)/i, (_, a, b) => a + encText(o.after) + b);
      }
      served[o.field] = o.after;
      applied.push(o.field);
    }
    const blocks = overrides.filter((o) => o.field === "jsonld").map((o) => {
      try { const v = JSON.parse(o.after); applied.push("jsonld"); return `<script type="application/ld+json" data-seo-autopilot>${safeJson(v)}</script>`; }
      catch { drifted.push("jsonld"); return ""; }
    }).join("");
    const guard = Object.keys(served).length ? guardScript(served) : "";
    if (blocks || guard) out = out.replace(/<\/head>/i, `${blocks}${guard}</head>`);
    return { html: out, applied, drifted };
  } catch {
    return { html, applied: [], drifted: [] };
  }
}

function setMetaContent(html, which, value) {
  return html.replace(/<meta\s+[^>]*>/gi, (tag) => which.test(tag) ? tag.replace(/content=(["'])[^"']*\1/i, `content="${encAttr(value)}"`) : tag);
}

// JSON inside a <script>: escape "<" so no value can close the tag, and the line separators JS rejects.
const safeJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/**
 * The guard: keeps the served title, description and h1 in place after the app sets its own. It watches <head> and
 * the first h1 for 15 seconds after load, then stops; it stops at once when the app moves to another page, so the
 * values never land on a different page. Values are JSON data, never code.
 */
export function guardScript(served) {
  const data = safeJson(served);
  return `<script data-seo-autopilot>(function(){var v=${data},p=location.pathname,o;function f(){try{if(location.pathname!==p){if(o)o.disconnect();return;}if(v.title&&document.title!==v.title)document.title=v.title;` +
    `if(v.meta_description){var m=document.querySelector('meta[name="description"]');if(m&&m.getAttribute("content")!==v.meta_description)m.setAttribute("content",v.meta_description);}` +
    `if(v.h1){var h=document.querySelector("h1");if(h&&h.textContent!==v.h1)h.textContent=v.h1;}}catch(e){}}` +
    `f();if(!window.MutationObserver)return;o=new MutationObserver(f);o.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["content"]});` +
    `setTimeout(function(){o.disconnect();},15000);})();</script>`;
}

// Moving a domain's DNS to Cloudflare without breaking it (D85). Pure: no network, no writes. The platform admin's
// script (scripts/dns-move-plan.mjs) feeds it the current DNS host's records and, once the zone exists, Cloudflare's,
// and it says what to create, what is missing, and what needs a person's eye before the nameservers change.
//
// Rules:
// - Every record is created "DNS only" (proxied: false). Turning the proxy on is a separate, later step (topic 4 step 4).
// - Email records are listed on their own (MX, SPF, DKIM, DMARC, autodiscover/autoconfig): a missing one stops email.
// - ALIAS (Hostinger's name for a CNAME at the apex) becomes a CNAME; Cloudflare flattens a CNAME at the apex.
// - NS and SOA records of the zone itself are never copied: Cloudflare provides its own.

const unquote = (s) => String(s ?? "").trim().replace(/^"([\s\S]*)"$/, "$1").replace(/\\"/g, '"');
const host = (s) => String(s ?? "").trim().replace(/\.$/, "").toLowerCase();

/** Full record name from a relative one: "@" → domain, "www" → www.domain, already-full names kept. */
export function fqdn(name, domain) {
  const n = host(name), d = host(domain);
  if (!n || n === "@") return d;
  return n === d || n.endsWith(`.${d}`) ? n : `${n}.${d}`;
}

/** One comparable shape: { name, type, content, priority, ttl }. */
function norm(r, domain) {
  let type = String(r.type || "").toUpperCase(), content = String(r.content ?? ""), priority = r.priority ?? null;
  if (type === "ALIAS") type = "CNAME";
  if (type === "MX" && priority == null) { const m = /^(\d+)\s+(\S+)$/.exec(content.trim()); if (m) { priority = Number(m[1]); content = m[2]; } }
  if (["CNAME", "MX", "NS"].includes(type)) content = host(content);
  if (type === "TXT") content = unquote(content);
  return { name: fqdn(r.name, domain), type, content, priority: type === "MX" ? Number(priority) : null, ttl: Number(r.ttl) || null, aliased: String(r.type).toUpperCase() === "ALIAS" };
}

/** Hostinger's zone list ([{ name, type, ttl, records: [{ content, is_disabled }] }]) as flat records; disabled ones dropped. */
export function fromHostinger(zone = [], domain) {
  const out = [];
  for (const set of zone) for (const r of set.records || []) if (!r.is_disabled) out.push(norm({ name: set.name, type: set.type, ttl: set.ttl, content: r.content }, domain));
  return out.filter((r) => !(["NS", "SOA"].includes(r.type) && r.name === host(domain)));
}

/** Cloudflare's dns_records list as flat records. */
export function fromCloudflare(records = [], domain) {
  return records.map((r) => ({ ...norm({ name: r.name, type: r.type, ttl: r.ttl, content: r.content, priority: r.priority }, domain), proxied: !!r.proxied, id: r.id }))
    .filter((r) => !(["NS", "SOA"].includes(r.type) && r.name === host(domain)));
}

const key = (r) => `${r.name}|${r.type}|${r.type === "MX" ? `${r.priority} ` : ""}${r.content}`;

/** Which records carry email. */
export function isEmail(r) {
  if (r.type === "MX") return true;
  if (r.type === "TXT" && /^v=(spf1|DMARC1|DKIM1)\b/i.test(r.content)) return true;
  if (/(^|\.)_domainkey\./.test(r.name) || /^_dmarc\./.test(r.name)) return true;
  return /^(autodiscover|autoconfig|mail|smtp|imap|pop)\./.test(r.name) && ["CNAME", "A", "AAAA", "SRV"].includes(r.type);
}

/** Cloudflare API bodies (POST /zones/{id}/dns_records) for the given records: DNS only, automatic TTL. */
export function toCloudflare(records) {
  return records.map((r) => ({ type: r.type, name: r.name, content: r.content, ttl: 1, proxied: false, ...(r.type === "MX" ? { priority: r.priority } : {}),
    comment: "Copied by SEO Autopilot before the nameserver change" }));
}

/**
 * The move plan. source: records at the current DNS host; target: records already in Cloudflare (empty before the zone
 * exists). Returns { create, extra, proxiedNow, email, notes, ready } where ready means nothing is missing and nothing is
 * proxied yet, so the nameservers can change without any visible effect.
 */
export function planMove(source = [], target = [], domain) {
  const have = new Set(target.map(key)), want = new Set(source.map(key));
  const create = source.filter((r) => !have.has(key(r)));
  const extra = target.filter((r) => !want.has(key(r)));
  const proxiedNow = target.filter((r) => r.proxied);
  const email = source.filter(isEmail).map((r) => ({ ...r, present: have.has(key(r)) }));
  const notes = [];
  const apex = host(domain);
  for (const r of source.filter((x) => x.aliased)) notes.push(`${r.name}: ALIAS becomes a CNAME${r.name === apex ? " (Cloudflare flattens it at the apex)" : ""}.`);
  if (source.some((r) => /\.cdn\.hstgr\.net$/.test(r.content))) notes.push("The website points at Hostinger's CDN. With the Cloudflare proxy on later, two CDNs sit in a row; Cloudflare does not cache HTML by default, so pages stay fresh. Turning Hostinger's CDN off is an option to judge then, not now.");
  if (extra.length) notes.push(`${extra.length} record(s) are in Cloudflare but not at the current host: check them; they would start answering after the nameserver change.`);
  if (proxiedNow.length) notes.push(`${proxiedNow.length} record(s) are proxied in Cloudflare already: set them to DNS only until the proxy step.`);
  if (!email.length) notes.push("No email records found. If the domain sends or receives email, find out where they are before the change.");
  return { create, extra, proxiedNow, email, notes, ready: create.length === 0 && proxiedNow.length === 0 };
}

/** Plain-English report of a plan. */
export function planText(plan, domain) {
  const line = (r) => `  ${r.type.padEnd(5)} ${r.name} → ${r.type === "MX" ? `${r.priority} ` : ""}${r.content.length > 80 ? `${r.content.slice(0, 77)}...` : r.content}`;
  return [`DNS move plan for ${domain}: ${plan.ready ? "READY: Cloudflare has every record, none proxied." : "NOT READY."}`,
    `To create in Cloudflare (DNS only): ${plan.create.length}`, ...plan.create.map(line),
    `Email records: ${plan.email.length} (${plan.email.filter((r) => r.present).length} already in Cloudflare)`, ...plan.email.map((r) => `${line(r)}${r.present ? "  [present]" : "  [MISSING]"}`),
    ...(plan.extra.length ? ["In Cloudflare only:", ...plan.extra.map(line)] : []),
    ...(plan.notes.length ? ["Notes:", ...plan.notes.map((n) => `  - ${n}`)] : [])].join("\n");
}

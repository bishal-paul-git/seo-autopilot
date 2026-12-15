#!/usr/bin/env node
// Platform admin: plan a domain's DNS move to Cloudflare from exported record lists (D85). No network, no writes.
//   node scripts/dns-move-plan.mjs <domain> <hostinger-zone.json> [cloudflare-records.json] [--json]
// hostinger-zone.json: the output of Hostinger's "Get DNS records" for the domain.
// cloudflare-records.json: Cloudflare's dns_records list for the new zone (the "result" array), once it exists.
// Exit code 0 when ready (every record present in Cloudflare, none proxied), 1 when not, 2 on bad input.
import { readFileSync } from "node:fs";
import { fromHostinger, fromCloudflare, planMove, planText, toCloudflare } from "../src/autopilot/dns-move.mjs";

const args = process.argv.slice(2).filter((a) => a !== "--json"), asJson = process.argv.includes("--json");
const [domain, src, dst] = args;
if (!domain || !src) { console.error("usage: dns-move-plan.mjs <domain> <hostinger-zone.json> [cloudflare-records.json] [--json]"); process.exit(2); }
const read = (f) => { const j = JSON.parse(readFileSync(f, "utf8")); return Array.isArray(j) ? j : j.result || []; };
const plan = planMove(fromHostinger(read(src), domain), dst ? fromCloudflare(read(dst), domain) : [], domain);
console.log(asJson ? JSON.stringify({ ...plan, bodies: toCloudflare(plan.create) }, null, 2) : planText(plan, domain));
process.exit(plan.ready ? 0 : 1);

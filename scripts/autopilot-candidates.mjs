#!/usr/bin/env node
// What would the new system's planner pick for a site today? (D90). Read-only and free: no AI, no writes.
// Input: a JSON file { siteUrl, search_console, audit, settings? } where search_console and audit are the live system's
// stored reports (site_memory kind 'report'). Prints the candidates and the planner's pick under the site's settings
// (report-only by default). Usage: node scripts/autopilot-candidates.mjs <file.json> [--json]
import { readFileSync } from "node:fs";
import { analyze } from "../src/analysis/search.mjs";
import { findCandidates, pagesInSearch } from "../src/autopilot/candidates.mjs";
import { pickJobs } from "../src/autopilot/planner.mjs";
import { resolveSettings } from "../src/autopilot/settings.mjs";

const file = process.argv[2];
if (!file) { console.error("usage: node scripts/autopilot-candidates.mjs <file.json> [--json]"); process.exit(2); }
const input = JSON.parse(readFileSync(file, "utf8"));
const sc = input.search_console || {};
const rows = (sc.pairs || []).map((x) => ({ query: x.query, page: x.url, clicks: x.clicks || 0, impressions: x.impressions || 0, position: Number(x.position) || 0 }));
const candidates = findCandidates({ siteUrl: input.siteUrl, insights: analyze({ rows }), audit: input.audit || {}, searchPages: pagesInSearch(rows), period: sc.from ? { from: sc.from, to: sc.to } : null });
const plan = pickJobs(candidates, resolveSettings({}, { mode: "report-only", ...(input.settings || {}) }));
if (process.argv.includes("--json")) { console.log(JSON.stringify({ candidates, picked: plan.picked, skipped: plan.skipped.map((s) => ({ type: s.candidate.type, page: s.candidate.pages?.[0], reason: s.reason })) }, null, 2)); process.exit(0); }
console.log(`${input.siteUrl}: ${rows.length} Search Console rows, ${(input.audit?.issues || []).length} crawler findings -> ${candidates.length} candidates, ${plan.picked.length} picked today`);
for (const c of plan.picked) console.log(`  ${c.type.padEnd(16)} ${String(c.score).padStart(6)}  ${c.pages[0]}\n${c.evidence.map((e) => `      ${e.source}: ${e.metric}: ${e.value}`).join("\n")}`);
for (const s of plan.skipped.slice(0, 5)) console.log(`  skipped ${s.candidate.type} ${s.candidate.pages?.[0]}: ${s.reason}`);

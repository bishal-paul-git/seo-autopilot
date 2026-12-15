// Step 5 of topic 2, first half: the code checks every result passes before anything reaches a site. No AI here.
// One failed check drops the change (topic 3, rule 3). The second-model review runs only after these pass.

import { FIELD_LIMITS } from "./catalogue.mjs";
import { briefText } from "./brief.mjs";
import { numbersIn, dataNumbersOf } from "../god/review.mjs";
import { findClaims, jsonStrings } from "../analysis/facts.mjs";
import { checkNode } from "../analysis/schema.mjs";

const INJECTION = /\b(ignore (all |your |previous )?(rules|instructions)|disregard (the )?(above|previous)|you are now|system prompt|run this command|curl\s+http|rm\s+-rf)\b|<script\b|javascript:/i;
const DESTRUCTIVE = /\bno-?index\b|\bnofollow\b|http-equiv\s*=\s*["']?refresh|\bdisallow\s*:/i;
// Topic 1 row 13: prices, legal, medical, financial and testimonial text are never written by the system.
const SENSITIVE = /[£$€¥₹]\s?\d|\b\d[\d,.]*\s?(?:USD|GBP|EUR)\b|\b(?:prices?|pricing|guarantee[ds]?|testimonials?|diagnos\w*|cures?|legal advice|financial advice|refunds?)\b/i;
const URL_FIELDS = new Set(["canonical", "internal_link", "internal_link_add"]);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
const urlsIn = (s) => String(s).match(/https?:\/\/[^\s"'<>)]+/g) || [];

/** { pass, reasons } for one result against its brief. */
export function codeChecks(brief, result) {
  const reasons = [];
  const site = String(brief.site.host).replace(/^www\./, "").toLowerCase();
  const pages = new Map(brief.pages.map((p) => [p.url, p.current || {}]));
  const grounded = briefText(brief).toLowerCase().replace(/(\d),(\d)/g, "$1$2");
  const known = new Set(dataNumbersOf(briefText(brief)));
  const seen = new Set();

  for (const [i, c] of result.changes.entries()) {
    const at = `change ${i + 1} (${c.field} on ${c.url})`;
    if (!pages.has(c.url)) { reasons.push(`${at}: page is not in the brief`); continue; }
    if (!brief.allowedFields.includes(c.field)) { reasons.push(`${at}: field is not allowed for this job`); continue; }
    if (seen.has(`${c.url}|${c.field}`) && c.field !== "internal_link_add") reasons.push(`${at}: the same field is changed twice`);
    seen.add(`${c.url}|${c.field}`);
    const cur = pages.get(c.url)[c.field];
    if (typeof cur === "string" && cur !== c.before) reasons.push(`${at}: "before" does not match the page as read`);
    if (c.after === c.before) reasons.push(`${at}: no change`);
    const lim = FIELD_LIMITS[c.field];
    if (lim && (c.after.length < lim[0] || c.after.length > lim[1])) reasons.push(`${at}: ${c.after.length} characters, allowed ${lim[0]}-${lim[1]}`);

    // Text that is new in this change (JSON-LD is read as its prose strings).
    let texts = [c.after];
    if (c.field === "jsonld") {
      let node;
      try { node = JSON.parse(c.after); } catch { reasons.push(`${at}: JSON-LD does not parse`); continue; }
      if (!node || typeof node !== "object" || !node["@type"]) reasons.push(`${at}: JSON-LD has no @type`);
      else for (const p of checkNode(node, { text: pages.get(c.url).text || "", title: pages.get(c.url).title || "", h1: pages.get(c.url).h1 || "" }).problems)
        if (p.level === "error") reasons.push(`${at}: schema ${p.note}`);
      texts = jsonStrings(node).map((x) => x.text);
    }
    const added = texts.join("\n");
    if (INJECTION.test(added)) reasons.push(`${at}: contains instruction-like or script text`);
    if (DESTRUCTIVE.test(added) && !DESTRUCTIVE.test(c.before)) reasons.push(`${at}: adds noindex, nofollow, a refresh or a robots block`);
    if (SENSITIVE.test(added) && !SENSITIVE.test(c.before)) reasons.push(`${at}: adds price, legal, medical, financial or testimonial text`);
    for (const n of numbersIn(added)) if (!known.has(n.replace(/,/g, ""))) reasons.push(`${at}: number ${n} is not in the brief or on the page`);
    for (const cl of findClaims(added)) if (!grounded.includes(cl.claim.toLowerCase())) reasons.push(`${at}: claim "${cl.claim}" is not in the brief or on the page`);
    const links = URL_FIELDS.has(c.field) ? [...urlsIn(c.after), ...(/^https?:/.test(c.after) ? [] : [c.after].filter((x) => x.startsWith("/")))] : urlsIn(added);
    for (const u of links) if (!u.startsWith("/") && hostOf(u) !== site) reasons.push(`${at}: link outside the site: ${u}`);
    if (c.field === "canonical" && hostOf(c.after) !== site) reasons.push(`${at}: canonical must be a full address on the site`);
  }
  if (!result.evidence.length) reasons.push("no evidence named");
  return { pass: reasons.length === 0, reasons };
}

// Settings of the new system: one global record and one per site (topic 3, D80). Every amount is a setting the owner
// enters; the daily AI amount has no preset value (owner, 2026-12-14: "No 5$ setup for now , just have the system in the
// system to add the amount"). Defaults are safe: a site starts "off", nothing runs until the owner switches it on.

import { validEmail } from "./notices.mjs";

export const MODES = ["off", "report-only", "auto"];

export const DEFAULTS = Object.freeze({
  mode: "off",               // off: nothing runs. report-only: jobs run and are checked, nothing changes on the site. auto: passed changes are applied.
  aiBudgetUsdPerDay: null,   // daily AI amount for the site. null = not set: no daily money cap (the per-job cap and the job count still hold).
  perJobUsd: 0.5,            // per-job cap (D79), enforced by the session budget of each agent session.
  perJobMinutes: 20,         // per-job time cap (D79).
  jobsPerDay: 10,            // jobs started per day, failed ones included. Bounds spend when no daily amount is set.
  changesPerDay: 10,         // page changes applied per day.
  perPagePerWeek: 3,         // changes to the same page in 7 days.
  noticeJobsPerDay: 3,       // Auto + notice jobs per day.
  failuresToPause: 3,        // failed or undone changes in one day that pause the site.
  watchDays: 28,             // how long a change is watched after it goes live.
  disabledJobs: [],          // job types switched off for this site.
  notify: null,              // where notices go: { channel: "email", to } (D81). null = kept in the notice list only.
});

const num = (v, { min = 0, max = Infinity, int = false } = {}) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max && (!int || Number.isInteger(v));

/** Problems in one settings record (global or site). An empty list means valid. Unknown keys are refused. */
export function validateSettings(s = {}) {
  const out = [];
  for (const k of Object.keys(s)) if (!(k in DEFAULTS) && k !== "paused" && k !== "pausedReason") out.push(`unknown setting: ${k}`);
  if ("mode" in s && !MODES.includes(s.mode)) out.push(`mode must be one of ${MODES.join(", ")}`);
  if ("aiBudgetUsdPerDay" in s && s.aiBudgetUsdPerDay !== null && !num(s.aiBudgetUsdPerDay, { min: 0.01, max: 10000 }))
    out.push("aiBudgetUsdPerDay must be empty (not set) or an amount from 0.01 to 10000");
  if ("perJobUsd" in s && !num(s.perJobUsd, { min: 0.01, max: 100 })) out.push("perJobUsd must be from 0.01 to 100");
  if ("perJobMinutes" in s && !num(s.perJobMinutes, { min: 1, max: 240, int: true })) out.push("perJobMinutes must be a whole number from 1 to 240");
  for (const k of ["jobsPerDay", "changesPerDay", "perPagePerWeek", "noticeJobsPerDay", "failuresToPause", "watchDays"])
    if (k in s && !num(s[k], { min: 0, max: 1000, int: true })) out.push(`${k} must be a whole number from 0 to 1000`);
  if ("disabledJobs" in s && !(Array.isArray(s.disabledJobs) && s.disabledJobs.every((x) => typeof x === "string"))) out.push("disabledJobs must be a list of job ids");
  if ("notify" in s && s.notify !== null && !(s.notify && typeof s.notify === "object" && s.notify.channel === "email" && validEmail(s.notify.to)))
    out.push('notify must be empty or { channel: "email", to: an email address }');
  if ("paused" in s && typeof s.paused !== "boolean") out.push("paused must be true or false");
  return out;
}

/**
 * The settings that apply to one site: defaults, then the global record, then the site's own. The global stop switch
 * (global.paused) and a paused site both force mode "off". Throws on invalid input so a typo never runs as a default.
 */
export function resolveSettings(global = {}, site = {}) {
  for (const [name, s] of [["global", global], ["site", site]]) {
    const p = validateSettings(s);
    if (p.length) throw new Error(`invalid ${name} settings: ${p.join("; ")}`);
  }
  const { paused: gp, pausedReason: gr, ...g } = global;
  const { paused: sp, pausedReason: sr, ...own } = site;
  const out = { ...DEFAULTS, ...g, ...own, disabledJobs: [...new Set([...(g.disabledJobs || []), ...(own.disabledJobs || [])])] };
  if (gp) return { ...out, mode: "off", stoppedBy: "global", stoppedReason: gr || "stop switch is on" };
  if (sp) return { ...out, mode: "off", stoppedBy: "site", stoppedReason: sr || "site is paused" };
  return out;
}

/** The most a day can cost when no daily amount is set: every started job hitting its per-job cap. */
export const worstCaseDailyUsd = (s) => Math.round(s.jobsPerDay * s.perJobUsd * 100) / 100;

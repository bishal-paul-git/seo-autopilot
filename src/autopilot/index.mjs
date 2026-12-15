// The new, agent-based system (D74, D75): built beside the live one, sharing only pure helpers. See README.md here.
export { JOBS, TREATMENTS, FIELD_LIMITS, jobType, runnable, isRunnable, needsNotice } from "./catalogue.mjs";
export { DEFAULTS, MODES, validateSettings, resolveSettings, worstCaseDailyUsd } from "./settings.mjs";
export { emptyLedger, canStartJob, allowedPages, shouldPause } from "./limits.mjs";
export { pickJobs } from "./planner.mjs";
export { buildBrief, briefText } from "./brief.mjs";
export { RESULT_SCHEMA, parseResult } from "./result.mjs";
export { codeChecks } from "./gates.mjs";
export { liveCheck, watchVerdict } from "./verify.mjs";
export { runJob, addToLedger } from "./runner.mjs";
export { URGENT, BATCHED, validEmail, recipient, emailsFor, compose } from "./notices.mjs";
export { entryFor, measure, resultLine, firstResultOn, LABELS } from "./results.mjs";
export { reportPeriod, siteWeek, weeklyEmails } from "./report.mjs";
export { findCandidates, pagesInSearch, CANDIDATE_RULES } from "./candidates.mjs";
export { runSite } from "./cycle.mjs";

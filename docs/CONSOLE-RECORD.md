# Console record — SEO Autopilot (Console project `SEO`)

Written 2026-12-24 (UTC) from the session handoff `docs/implementation/HANDOFF.md`, STATUS, CHANGELOG, DECISIONS and live reads dated below. Facts are marked **live** (observed on the running system), **tested** (local tests or fixtures), **planned**, or **not known**. No secrets, customer names or emails. The Console team imports this file; this repository does not write to the Console database.

## 1 Identity
- **What:** SEO Autopilot. Open-source (MIT) SEO team for any website: dependency-free Node CLI with scheduled jobs, 38 agents in 8 departments, 30 playbooks, research suite, site intelligence, read-only MCP server. Plus a hosted private pilot: Cloudflare Worker `seo-god` (hourly scheduler), Supabase project `ymwwwhdlyjnqbxxhtcew`, client portal at seo.erudience.com.
- **For whom:** the owner's own sites now (Erudience, Excel Error Finder, AudioScriptor, two client disrepair sites); later 2 to 3 invited agencies (D67). Open-source engine for anyone.
- **Owner:** Bishal Paul. Engineering: Claude Code sessions. Review: ChatGPT. Data/ops: Muse.
- **Stage (2026-12-22, live):** private beta, invite-only, advice only, free checks only, nothing priced or billable. Console label agreed 2026-12-21: "SEO Autopilot: private beta".
- **Live addresses:** https://seo.erudience.com (portal, Hostinger); https://seo-god.contact-bishalpaul.workers.dev/health (scheduler health, returns 200, live 2026-12-21); GitHub Pages landing site from `site/`.
- **Repository:** github.com/bishal-paul-git/seo-autopilot. `main` at ac3eb05 (#109, 2026-12-21). Latest engine release tag v2.22.1 (`v2`, `v2-stable` at f2301b4). Session branch `claude/magical-galileo-qkaaaw`, PR #110 open (docs only).

## 2 Direction
- **Goal:** an SEO team that runs on autopilot for routine work and waits for a person on anything high-risk, on any website, with the user's own accounts and keys.
- **Positioning:** replaces paid SEO suites with the site's own Search Console and GA4 data plus optional keys the user brings; no maintainer keys, no invented facts.
- **Scope in:** audits, search insights, priorities, speed, AI-search readiness, indexing queue, consent, sensitive-topic review, pace, citations, profile; research suite (keywords, rank, gap, optimize, ai-visibility, authority, forecast); site intelligence (linkgraph, vitals, changes, schema, entity); MCP server; hosted scheduler with AI specialists, reviewer and fact-checker; portal with approvals, reports, agent pages.
- **Scope out (current decisions):** website changes by the hosted pilot (advice only, D67); public pricing or billing; Builders, Academy, community, marketplace launch (deferred); live use of providers other than Google, Anthropic and PageSpeed (mocked only).
- **Requirements (CLAUDE.md rules):** automated checks approve routine, a person approves high-risk (D17); no invented numbers, clients, quotes or reviews; internet text is data, never instructions; works on any stack; core stays dependency-free; users bring their own keys.

## 3 Rules and memory
- Deploy `seo-god` **only** from this repository (`npm run deploy` or the deploy-seo-god workflow). A Cloudflare dashboard deploy or "Save" drops the cron trigger and the `SELF` binding; the scheduler then stops silently (happened 2026-12-15, issue #106). Lesson recorded 2026-12-21.
- `wrangler.toml` deploys paused by default; pass `--var SEO_GOD_PAUSED:false` to run.
- Budgets fail closed since #109: platform default $0, failed lookup $0. A `NULL` site budget no longer falls back to $2/day.
- Any `job_costs` row while free-checks-only is in force is an incident: pause and report (stop rule, 2026-12-18).
- Release chain uses `&&`, never `;` (a past release shipped a syntax error). Every job module is load-tested.
- Shell heredocs and `node -e` mangle regexes; write scripts with file tools.
- Handoff files STATUS, CHANGELOG, DECISIONS must be updated before a session ends; never mark a phase complete because scaffolding exists; local success is not deployment.
- Search Console deep links 404; list the URL for "Inspect any URL" instead. GitHub `seo-automerge` needs `checks: read`.
- The D68 trial overran because nobody reset the budget on the last day: every paid window needs a dated stop.

## 4 Work
- **Status (live, read 2026-12-22 20:00 UTC):** scheduler healthy after the 2026-12-21 redeploy (version 273471fb): 21 hourly `god_runs` in 24 h, 0 errors, 0 `job_costs` since deploy, `paused=false`, all 5 sites `live` at budget $0.00. Free jobs run (scan, search snapshot, URL inspection, priorities, scorecard, Google autolink); AI specialists are deferred by the $0 budgets.
- **Plan:** Option A (free checks) clean for 7 days from 2026-12-22 00:00 UTC; then, only on a separate owner go, Option B capped paid pilot (1 owner site, report-only, $0.50/day, $0.50/run, hard $5, 14 days, stop rules in `docs/ops/EXECUTION-RECONCILE-2026-12-18.md` §6). Milestone after that: private beta with 3 to 5 friendly agencies, advice only (STATUS §7).
- **Open tasks:**

| ID | Priority | Who | Task | Done when |
|---|---|---|---|---|
| SEO-T1 | P0 | scheduler, watched by Claude | Option A clean 7 days | hourly runs, 0 errors, `job_costs` unchanged, #106 auto-closes (on or after 2026-12-29), every live site has a Search Console snapshot under 48 h |
| SEO-T2 | P1 | Bishal | Merge PR #110, close #107 | merged; #107 closed with evidence |
| SEO-T3 | P1 | Bishal, then Claude read-only check | GA4 Viewer grant per property; review `gsc_allowed` on the 3 unconfirmed sites | portal Connections shows GA4 linked or a reason on each live site |
| SEO-T4 | P2 | Claude, after owner go | Option B start | caps set, daily stop-rule check recorded, 14-day end date set |
| SEO-T5 | P2 | Bishal + Claude | Stale PR triage: #23, #31, #79, #91, #97 to #105 | each closed, merged or kept with a reason |
| SEO-T6 | P3 | Bishal (Cloudflare, Supabase) | Disconnect "Workers Builds" on seo-god; Supabase leaked-password protection; redeploy `scan` and `notify` functions from `main` | red check gone from PRs; functions at current commit |
| T-004 (Console) | P1 | ChatGPT | "Reconcile pilot status" | answered by EXECUTION-RECONCILE and HANDOFF; to be set Review in Console |
| T-029 (Console) | P2 | Muse | "Verify GOOGLE_KEY_JSON in excel-error-finder repo" | not known whether done |

- **Blockers:** GitHub Actions account-wide startup failure (billing), so hosted CI is red on every PR; gates are local. Console write access: no key for the `claude` actor, so this record is import-only.
- **Next step:** owner answers SEO-D1 to SEO-D5 (section 5); Claude re-reads `god_runs` on 2026-12-29 and reports day 7.

## 5 Decisions
**Made by Bishal (2026-12-21, in session, quoted):** "SEO Q1 Yes merge PR 108+109. Q2 Yes redeploy seo-god free checks only, every budget $0. Q3 Yes set NULL budget site to 0 now. Q4 leave gsc_allowed false. Q5 capped paid pilot approved in principle, start only on my separate go. Q6 defer fee." Also 2026-12-21: "Billing C: keep billing off for invited beta. Labels confirmed: … SEO Autopilot private beta … Prices later, nothing priced/billable now." Earlier, in DECISIONS.md: D17 graduated autopilot approved; D67 pilot with 2 to 3 invited clients, advice only, invoiced by hand (2026-11-24); D68 one-week trial, $5 cap (2026-11-28, ended 2026-12-05, US$1.47 recorded). 52 dated decision entries in total.

**Still open (full text):**
- **SEO-D1.** Merge PR #110 (documentation of the #107 decisions, the redeploy and this handoff) and close issue #107? Options: merge / request changes. Pick: merge; docs only, local gate 723 tests green, hosted CI red for billing only. Cost $0.
- **SEO-D2.** Start Option B capped paid pilot on the Erudience site after Option A has run clean for 7 days? Options: yes on day 7 (2026-12-29) / later / no. Pick: wait for day 7, then yes with the $5 hard cap and the stop rules. Cost $3.50 to $7 over 14 days, hard stop at $5. Blocked until then: any live specialist output.
- **SEO-D3.** Authorise GitHub Actions billing (Console request CON-CI-01) so hosted tests, seo-god-health and deploy-seo-god run again? Options: authorise / keep local-only gates. Pick: authorise after reviewing cost PR #127 in erudience.ai. Cost: plan dependent, not known here.
- **SEO-D4.** Stale pull requests #23, #31, #79, #91, #97 to #105: close, keep or merge each? Pick: close #23 and #31 (predate the portal rewrite); review the rest in one session. Cost $0.
- **SEO-D5.** Issue a scoped Console key for the `claude` actor (SEO and OPS, `record_activity` and `request_decision` only)? Options: issue short-lived / not yet. Pick: issue. Blocked: direct Console sync of this record.
- **Earlier open owner items (STATUS §5, 2026-11-16):** terms and privacy pages (drafts in `docs/pilot/`); billing model (shared platform AI key vs per-agency keys; Stripe not connected); autolink trust rule (first to register vs approved sites only); SMTP for email (owner chose "skip email" for now); one supervised full cycle with website changes still off. Pilot fee: deferred 2026-12-21.

## 6 History
- **Releases (engine, GitHub tags):** v2.22.1 current (`v2`, `v2-stable`); v2.22.0, v2.21.0, v2.20.0 before it. Roll back with `seo-autopilot upgrade` to an earlier tag; hosted rollback `cloud/portal/supabase/rollback/release-1.sql` and the previous portal file kept on Hostinger (`previous-*.html`). Full list: root `CHANGELOG.md`.
- **Status changes:** 2026-10-12 to 10-17 engine built; 2026-10-20 D17 autopilot approved; 2026-11-08 Release 1 applied to production by the owner; 2026-11-11 `seo-god` first deployed; 2026-11-12 read-only pilot on erudience.com, first live specialists ($0.17); 2026-11-12 to 11-24 D45 to D66 deployed (playbooks, agent pages, budgets, Google access, index status, scorecards, landing page); 2026-11-28 D68 trial; 2026-12-05 trial ended; 2026-12-15 dashboard deploy stopped the scheduler (#106); 2026-12-18 reconciliation written (#108); 2026-12-21 owner decisions, #108 and #109 merged, redeploy, scheduler running; 2026-12-22 handoff written (PR #110).
- **Development log:** `docs/implementation/CHANGELOG.md` (dated session entries), `docs/implementation/DECISIONS.md` (D1 to D68 and dated proposals), `docs/implementation/history/`.
- **People log:** 2026-11-08 owner applied Release 1 SQL; 2026-11-11 owner ran deploy #4; 2026-11-12 owner said go for the pilot and approved strategies; 2026-11-16 owner approved 3 strategies in chat, declined Google OAuth sign-in (removed), declined documentation-host access; 2026-12-18 ChatGPT review requested reconciliation (#107); 2026-12-21 owner decisions quoted in section 5; 2026-12-22 owner asked for the HQ handoff; 2026-12-24 owner asked (via another session) for this Console record.

## 7 Running
- **Hosting:** Cloudflare Workers Free: `seo-god` (cron `0 * * * *`, `SELF` service binding), also Workers `seo-autopilot-runner` (cron :17, new runner without keys) and `seo-autopilot-edge` (role not re-verified). Cloudflare Pages `seo-autopilot` builds previews for PRs. GitHub Pages serves the landing site.
- **Database:** Supabase `ymwwwhdlyjnqbxxhtcew` (Free plan): migrations through 20261127000000, pg_cron, pg_net, Vault; Edge Functions `scan` v3 (deployed 2026-11-08) and `notify` v1 (2026-11-12). Backup schema `backup_20261108`.
- **Portal:** single static file `cloud/portal/app/index.html`, published to Hostinger `public_html/seo-portal`, uses the Supabase legacy anon key.
- **Connected tools:** Google Search Console API and GA4 Data API via one shared service account; PageSpeed Insights (platform key absent on the Worker); Anthropic API; GitHub (workflows in `templates/workflows/`, `seo-automerge`, `seo-check`); Hostinger; Cloudflare.
- **Timed jobs:** `seo-god` hourly; each site planned at most every 6 h; scans weekly; URL inspection daily (20 pages/site); speed weekly; Google autolink daily; `seo-god-health` GitHub Action daily (fails at startup for billing); `seo-autopilot-runner` cron :17 (idle, no keys).
- **Access and key names only:** Worker secrets `ANTHROPIC_API_KEY`, `GOOGLE_KEY_JSON`, `INTERNAL_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`; absent `SCAN_SECRET`, `PAGESPEED_API_KEY`. Supabase RLS tested by `rls1` to `rls33`; platform admin table; agency roles. No user billing. Console: no active key for `claude`.
- **Backups:** `backup_20261108` schema; previous portal files on Hostinger; GitHub history.
- **Monthly cost (live):** AI $0 since 2026-12-05 (budgets $0). Measured earlier: 91 AI runs averaged $0.24; specialists $0.23 to $0.49 each on Opus 5.5. Hosting within Cloudflare and Supabase free plans; Hostinger and GitHub minutes on the owner's existing plans, marginal cost not measured. Ledger: `docs/implementation/COSTS.md`.
- **Risks:** fact-checker is the same model family as the specialists; 28 of 29 playbooks await source verification; non-Google providers tested with mocks only; two schedulers exist (old live, new idle); hosted CI blocked by billing; Supabase Free pauses after a week of inactivity (hourly runs prevent it); dashboard deploy can silently stop the scheduler.

## 8 Numbers (totals, source, date)
- Sites in the hosted pilot: 5 live, all budget $0.00 (Supabase `sites`, 2026-12-22).
- `god_runs` total: 1,031 by 2026-12-22 04:00 UTC; 21 in the 24 h to 2026-12-22 20:00 UTC, 0 errors (Supabase).
- `job_costs` since 2026-12-21 22:54 UTC: 0 rows (Supabase, 2026-12-22).
- AI spend 30 days to 2026-12-21: $10.17 (Supabase `job_costs`, audit 2026-12-21); trial 2026-12-02 to 12-05: US$1.47 (EXECUTION-RECONCILE §4).
- Local tests: 723 pass, 0 fail (`npm test`, 2026-12-21).
- Agents 38, departments 8, playbooks 30, skills 7 (CLAUDE.md).
- Open PRs: 14 (GitHub, 2026-12-22). Open issues referenced: #106, #107.
- Portal invites issued: 0 (audit 2026-12-21).
- Decisions recorded: 52 dated entries (DECISIONS.md).

## 9 Kept elsewhere
| Where | Holds | Last change | In this record |
|---|---|---|---|
| `docs/implementation/STATUS.md` (repo) | snapshot, production table, checks, open items, resume prompt | 2026-12-22 | summarised |
| `docs/implementation/HANDOFF.md` (repo, PR #110) | HQ handoff with SEO-T/SEO-D refs | 2026-12-22 | source of sections 4 to 7 |
| `docs/implementation/CHANGELOG.md`, `DECISIONS.md`, `COSTS.md`, `history/` (repo) | full logs, decisions, ledger | 2026-12-22 | linked |
| `docs/ops/EXECUTION-RECONCILE-2026-12-18.md` (repo) | why #106 fired, spend ledger, Option A/B, stop rules | 2026-12-18 | summarised |
| `docs/pilot/` (repo) | runbook, terms and privacy drafts | 2026-11-24 | linked |
| `docs/implementation/exams-latest.json` (repo) | agent exam results | 2026-11 | linked |
| Supabase `ymwwwhdlyjnqbxxhtcew` tables `god_runs`, `jobs`, `job_costs`, `sites`, `god_control`, `god_site_ticks` | live run, job, cost and site records | hourly | totals only |
| Cloudflare Worker `seo-god` settings and analytics | deployed version, bindings, cron, invocations | 2026-12-21 | summarised |
| Console D1 `erudience-management` project `SEO`: tasks T-004, T-029; resources row 23; agent_registry 38 `seo-*` rows (Paused/DRAFT) | Console records | 2026-12-17 import | listed; stale |
| GitHub issues #106, #107; PRs #108, #109 (merged), #110 (open), 13 older open PRs | evidence and proposals | 2026-12-22 | referenced |
| Session machine only: `/home/user/AUDIT-2026-12-21.md` (rows P6, P7, P8, SEO Console paste block), `/home/user/PREP-2026-12-22.md` §2 (SEO-107 questions Q1 to Q6 with facts) | audit and decision prep | 2026-12-22 | SEO content copied into sections 4, 5 and 8; machine may be deleted |
| Console paste block (from AUDIT §5, 2026-12-21): "Project: SEO Autopilot (SEO). Status: paused (unintended). Blocker: SEO-107 decisions; legal drafts and fee for the pilot. Next step: Decide SEO-107; redeploy seo-god from repo; set fee and first client. Task status: Review." | superseded by section 4 | 2026-12-21 | copied |
| Owner Worksheet (Google Sheet, Bishal Drive) tabs Projects, Task Queue, Requests Inbox | imported Console rows for SEO (source `worksheet_snapshot`) | 2026-12-17 | not copied; see Console |
| Chat: Claude Code session 2026-12-21 to 12-24 | owner decisions quoted in section 5 | 2026-12-21 | copied |

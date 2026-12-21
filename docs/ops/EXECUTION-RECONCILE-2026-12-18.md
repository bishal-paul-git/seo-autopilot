# Execution, expired pilot and budget reconciliation (issue #107)

Date: 2026-12-18 (UTC). Kind: investigation, documentation only. No code, configuration, schedule, database or
website change was made. Every external read was a GET (Cloudflare API) or a `SELECT` / advisor read (Supabase).
Related: #106 (health alert), PR #91 (branch with D68-D105 history), D68 (one-week trial, $5 AI cap, ended 2026-12-02).

Site names, per-site figures and account identifiers are kept out of this public file on purpose. Sites are called
S1-S5 below; the mapping is held privately by the owner's coordinator.

## 1. Answer first

| Question | Answer | Evidence |
|---|---|---|
| Is paid AI execution running now? | **No.** Last recorded AI cost: 2026-12-05 05:02 UTC. Nothing since (13 days). | `public.job_costs` max(`at`) |
| Did spend happen after the trial expired on 2026-12-02? | **Yes, US$1.47 in 4 agent runs (2026-12-02 04:03 to 2026-12-05 05:02 UTC), all on one of the two trial sites.** $1.15 of it is from 2026-12-03 onward. The trial's own cap was not crossed: trial week + overrun is about $3.9, under the $5 cap and the $4.25 stop rule. | `job_costs` rows since 2026-12-02 |
| Is any paid job still scheduled? | **No paid job can run on a schedule today**, but only by accident (see §2). | Cloudflare schedules, Worker secrets, DB settings |
| Is execution "paused"? | **Not by the switches.** The old scheduler's pause flags are both off (`god_control.paused=false`, Worker var `SEO_GOD_PAUSED="false"`). It is stopped because its cron trigger and an internal binding were lost on 2026-12-15. | §2 |

## 2. Why #106 fires ("no run for N minutes")

Verified with the Cloudflare API (GET only) on 2026-12-18:

| Worker | Cron schedule now | Last deployment | Relevant state |
|---|---|---|---|
| `seo-god` (old scheduler) | **none** (`schedules: []`; the repo's `wrangler.toml` says `0 * * * *`) | version 67, **2026-12-15 10:56:56 UTC, source `dash`** (dashboard edit). Previous: version 66, 2026-11-24, wrangler | AI key secret present; pause var `"false"`; per-site default budget var `2` USD/day; **no `SELF` service binding** |
| `seo-autopilot-runner` (new system) | `17 * * * *` (created 2026-12-15 07:17 UTC) | 2026-12-15 11:27:47 UTC, api | **No `ANTHROPIC_API_KEY` and no `SUPABASE_SERVICE_KEY`** secret, so it exits idle every hour; `MAX_SITES=1`, `MAX_JOBS=1` |
| `seo-autopilot-edge` | none (request-driven) | 2026-12-15 11:21 UTC, api | `EDGE_PAUSED="false"`, 0 rows in `autopilot.edge_overrides` (changes nothing) |

Root cause (verified against the code and the run log): the dashboard deployment at 10:56 UTC on 2026-12-15
replaced the Worker's configuration without the `[[services]] SELF` binding and without the cron trigger.
`cloud/worker/src/app.mjs` dispatches every site and job through `env.SELF.fetch(...)`. The next cron run
(`god_runs` id 1026, 11:00:59 UTC) planned 0 sites, ran 0 jobs and recorded exactly
`job: Cannot read properties of undefined (reading 'fetch')`. No cron fired after that, so `god_runs` has had no new
row since, and the health check in #106 keeps reporting the gap. It is not a database or Supabase fault.

`seo-god` is still reachable on its workers.dev name, but every `/internal/*` route requires `INTERNAL_TOKEN`
(`tokenOk` in `app.mjs`), so it cannot be triggered by an outsider.

## 3. Job history since 2026-12-02 (Supabase, `SELECT` only)

- `god_runs`: 324 runs from 2026-12-02 00:00 to 2026-12-15 11:00 UTC, hourly, **1 with an error** (run 1026 above), 0
  paused runs, 280 jobs run.
- Jobs touched since 2026-12-02: free work only after 2026-12-05 (priorities 78, index inspection 54, search snapshot
  40, scan 32, scorecard 27, Search Console 23, Google autolink 15, all completed, $0).
- AI agent jobs: 3 completed with cost (2026-12-02, 03, 05) plus 1 more recorded cost on 2026-12-04 whose job was later
  cancelled. In all, 17 agent jobs that had already cost money (created 2026-11-16 to 2026-12-04) were **cancelled on
  2026-12-13**; their costs were incurred when they ran and are already in the ledger (no new spend).
- Current job states: 633 completed, 36 cancelled, 2 escalated (scans), 1 rejected, **1 awaiting approval** (a strategy
  proposal for the site resumed on 2026-12-15). Nothing is queued or running.
- `autopilot.jobs`, `notices`, `edge_overrides`, `results`, `reports`, `runtime`: 0 rows. The new system has never
  run a job.
- `cron.job`: 0 rows (no database-side scheduling).

Unexplained, $0: four sites got a new `site_snapshots` row on 2026-12-16 ~16:06-16:10 UTC, after the scheduler stopped
and without a matching `jobs` row or audit entry. The scan function is free (Supabase Edge Function) but the caller is
not identified; Edge Function logs for that day are outside the 24-hour log window. Owner/coordinator to confirm who
called it.

## 4. Spend ledger

All figures are from `public.job_costs` (what the Worker recorded per AI call). The Anthropic Console's own usage
was **not** checked (no access from here); it is the source of truth for the bill.

| Window | AI spend recorded | Runs |
|---|---|---|
| All time (since 2026-11-12) | $22.24 | 91 |
| Trial week 2026-11-25 to 2026-12-01 | about $2.4 (includes runs before the D68 budget change took effect on 11-25) | 8 |
| 2026-12-02 to 2026-12-05 (after expiry) | **$1.47** | 4 |
| 2026-12-06 to 2026-12-18 | **$0.00** | 0 |

Budget counters now (`public.sites.daily_budget_usd`): four sites at `0.00` (free work only). **One site (S5, resumed
2026-12-15) has `NULL`, which the old scheduler reads as the Worker default of US$2/day** (`god_site_ticks` shows
`budgetUsd: 2` for it). It has not spent because its strategy is still awaiting approval.

New system (`autopilot.settings`): every site is `report-only`, `ai_budget_usd_per_day` is `NULL` on all rows. In
`src/autopilot/settings.mjs` (PR #91 branch) `NULL` means **no daily money cap**; only the per-job cap ($0.50) and the
job count (10/day per site; the runner's `MAX_JOBS=1` per hourly tick bounds it to 24/day) apply. If the two runner
secrets were added today, the runner could spend up to about 24 x $0.50 = $12/day plus session runtime with no daily
stop. This is the main latent risk.

## 5. Per-site permissions, Google connections, pending changes

| Site | Old system status / budget | Search Console bound | GA4 bound | `gsc_allowed` | New system mode / edge | Pending |
|---|---|---|---|---|---|---|
| S1 | live / 0 | yes (auto) | **no** | true | report-only / edge on | one redirect-guardian alert on 2026-12-15 (1 important page returns an error) |
| S2 | live / 0 | yes | yes | true | report-only / edge on | none |
| S3 | live / 0 (trial site) | yes | yes | **false** | report-only / edge on | none |
| S4 | live / 0 | yes | yes | **false** | report-only / edge **off** | 2 jobs waiting (from the last tick) |
| S5 | live / **NULL = $2 default** | yes (auto, 2026-12-15) | yes (auto, 2026-12-15) | **false** | report-only / edge off | strategy proposal awaiting approval |

Notes: `integrations.last_ok_at` is empty for every Google row, so "connected" there is a label, not a recent proof.
`gsc_allowed=false` on three sites with a bound property needs a decision (it is the platform-admin confirmation from
D47). Website changes: 0 edge overrides, 0 applied changes in the new system; the old system's hosted PR route is
held for a person (D55). No website change is pending execution.

Advisors (security, read 2026-12-18): no error-level findings; WARN: 76 `SECURITY DEFINER` RPCs callable by signed-in
users (by design per migrations, each checks membership; worth a sweep), 3 callable by anon (`autopilot_edge_overrides`,
`request_invite`, `shared_site`, all intended public), `pg_net` in `public`, leaked-password protection off (already on
the owner list in STATUS §5).

## 6. Options

Prices read 2026-12-18:
- Anthropic API: https://platform.claude.com/docs/en/about-claude/pricing (Opus 5.5 $4/$20 per MTok in/out, Sonnet 5.5
  $2/$10, Haiku 5.5 $0.10/$0.50 up to 100k-token prompts; Batch API -50%; cache reads 0.05x on Opus/Sonnet 5.5;
  Managed Agents session runtime $0.08 per session-hour, no batch discount).
- Cloudflare Workers: https://developers.cloudflare.com/workers/platform/pricing/ (Free: 100,000 requests/day, 10 ms CPU
  per invocation; Paid: $5/month minimum, 10M requests and 30M CPU-ms included).
- Supabase: https://supabase.com/pricing (Free: 500 MB database, 500,000 Edge Function invocations/month, 5 GB egress,
  paused after 1 week of inactivity; Pro from $25/month).
- Google Search Console API, GA4 Data API, PageSpeed Insights API: no charge per Google's quota model; **not re-verified
  today** (Google documentation not fetched).

Measured cost basis (this project's ledger, not an estimate): 91 AI runs averaged about $0.24 each; specialist runs in
the trial were $0.23-$0.49 each on Opus 5.5 at medium effort.

### Option A: free checks only (recommended next step)

- What runs: crawl/scan, Search Console snapshot, URL inspection (20 pages/day/site), GA4 read, speed check (weekly),
  priorities, scorecard, Google autolink. All are `$0` job kinds today (`daily_budget_usd = 0` defers every agent job,
  as `god_site_ticks.deferredForBudget` shows).
- Cadence: the scheduler hourly (as before), each site planned at most every 6 h (`SITE_MIN_AGE_HOURS=6`); scans
  weekly; URL inspection daily.
- Cost: $0 AI. Platform usage stays inside Workers Free (24 cron runs/day x a few dozen invocations) and Supabase Free
  (the project is active hourly, so it is not paused for inactivity).
- Preconditions: restore the `seo-god` cron and `SELF` binding by a wrangler deploy from the repo (not a dashboard
  edit), and set S5's budget to `0` first so `NULL` cannot fall back to $2.
- Stop rule: any `job_costs` row while Option A is in force is an incident: set `god_control.paused=true` and report.
- Acceptance: 7 consecutive days with hourly `god_runs` rows and 0 errors; #106 closes itself; every live site shows a
  fresh Search Console snapshot (< 48 h) and GA4 bound or a reason; `job_costs` unchanged.

### Option B: capped paid pilot (only after Option A has run clean for 7 days)

- Scope: 1 site (the owner's own), report-only (no website change), old scheduler only; the new runner stays without
  keys.
- Caps: $0.50/day for that site (`set_site_budget`), $0.50 per run (`SEO_GOD_AGENT_RUN_USD`), **hard total $5** for the
  pilot, 14 days maximum. Every other site stays at `0`.
- Expected spend: about 1 specialist run/day at the measured $0.23-$0.49, so $3.50-$7 over 14 days before the stop
  rule; the $5 total stops it earlier if needed.
- Stop rules (checked daily by a read-only SQL query, action by the owner or an approved session):
  1. Cumulative pilot spend reaches $4.25: set the site budget to `0`.
  2. Any spend on a site other than the pilot site: pause globally (`set_god_paused(true, ...)`).
  3. Any run error two hours running, or a fact-check failure on published-style advice: pause.
  4. Day 14 reached: set the budget to `0`, whatever the spend (the D68 overrun happened because nobody reset it).
- Acceptance metrics: cost per completed specialist run <= $0.50 (median); >= 80% of runs pass the reviewer gate first
  time; 0 invented facts in a manual read of every output; 0 runs on non-pilot sites; daily spend never above the cap;
  each output cites Search Console data for the site. Search results effect is **not** an acceptance metric at 14 days
  (click-rate changes need about 28 days, D68).
- Option B2 (cheaper, needs a small code change and its own approval): run routine specialists with Batch API or
  Sonnet 5.5 for half the token price, keep Opus 5.5 for the strategist only.

## 7. Proposed changes (none made; each needs the owner's go)

1. Redeploy `seo-god` from the repository with wrangler (restores `SELF` and the hourly cron). Never edit it in the
   dashboard; record that rule in `cloud/worker/README.md`.
2. Set S5's `daily_budget_usd` to `0` (fail closed) before (1).
3. Make the old scheduler treat `NULL` site budgets as `0`, not the Worker default; and make the new runner treat
   `ai_budget_usd_per_day = NULL` as "no AI" rather than "no daily cap" (code + tests, PR on its own branch).
4. Decide `gsc_allowed` for the three sites where it is false; fix the missing GA4 link on S1.
5. Add a daily read-only spend check (SQL in this file) that comments on #107 if any `job_costs` row appears while the
   owner has not approved paid work.
6. Identify the 2026-12-16 scan caller.
7. Close #106 once 24 h of clean hourly runs follow (1).

Spend check (read-only):

```sql
select date_trunc('day', at)::date as day, count(*) as runs, round(sum(usd), 4) as usd
from public.job_costs where at >= now() - interval '7 days' group by 1 order by 1;
```

## 8. Not verified

- Anthropic Console billing and usage (no access). Recorded costs are the Worker's own ledger.
- GitHub Actions `seo-*` workflows in the site repositories (re-enabled 2026-12-13 per D75): they run with the site
  repository's own keys and are outside this project's ledger. Whether any of them calls a paid AI or search API was not
  checked (those repositories were not in scope).
- Cloudflare Workers observability/analytics for the runner's hourly invocations (POST query endpoint not used, to stay
  GET-only). Idle state is inferred from the missing secrets plus the code path in `runner-worker/worker.mjs`.
- Google API pricing pages (not fetched).

# System map: start here

Last updated 2026-12-14. This page lists what exists, where it lives and what state it is in. Details are in the linked pages. Every source file has one owning module in [`docs/architecture/modules.json`](../architecture/modules.json), and `test/modules.test.mjs` enforces that.

## Two systems side by side (D75)

| | Live system | New, agent-based system (D74) |
|---|---|---|
| What it is | The scheduled engine that serves the connected sites today: scans, Search Console reads, planner, agents through the Messages API, portal | Claude Managed Agents do the SEO work. Automatic gates, limits, live checks and undo replace per-change approval. |
| Code | `src/god/`, `src/hosted/`, `cloud/worker/` (Worker `seo-god`), `cloud/portal/` | `src/autopilot/` (core, no dependencies), `cloud/autopilot/` (Managed Agents adapter, reviewer, schema) |
| Data | Supabase `public` tables and `private` functions (`cloud/portal/supabase/migrations`) | Its own `autopilot` schema (`cloud/autopilot/supabase/`). It only reads `public.sites`. |
| State | **Running.** Changed only to fix things, each fix recorded with a rollback | **Built and tested offline. Not set up, applied or deployed.** |
| Moves a site | n/a | Only by a per-site cutover the owner agrees to |

## The new system, by topic

| Topic | Agreed | Where in code | Built | Tested |
|---|---|---|---|---|
| 1 The work (13 job types) | yes, D78 | `src/autopilot/catalogue.mjs` | yes | unit |
| 2 How one job runs | yes, D79 ($0.50 and 20 minutes per job) | `candidates` (D90), `cycle` (D90), `planner`, `brief`, `result`, `gates`, `runner` in `src/autopilot/`; `cloud/autopilot/src/managed-agent.mjs`, `review.mjs` | yes | unit, with fake agent and fake API client |
| 3 Safety without approvals | yes, with the daily AI amount as a setting and no preset value (D80). Notices by email (D81). | `settings`, `limits`, `verify`, `notices` in `src/autopilot/`; stop switch and amount functions in `cloud/autopilot/supabase/` | yes | unit; SQL on local Postgres |
| 4 How changes reach erudience.com | yes, D83: Cloudflare in front of the site | `src/autopilot/edge.mjs`, `cloud/autopilot/edge-worker/`, `cloud/autopilot/src/edge-applier.mjs`, `cloud/autopilot/supabase/0002_edge_overrides.sql` | yes; schema applied, Worker deployed with no route (2026-12-15); proxy off | unit; SQL on local Postgres; guard script in Chromium |
| 5 Results and reports | drafted, D89 (waiting for agreement) | `src/autopilot/results.mjs` (per-change scorecard), `src/autopilot/report.mjs` (weekly email), `cloud/autopilot/supabase/0004_results.sql` (not applied) | yes, not sending | unit; SQL on local Postgres |
| 6 Users and agencies | not started | the portal has no screen for the new system yet | no | no |
| 7 Cost | not started | per-job cost is recorded on every job; pricing and plans are not decided | partly | unit |

A job's path through the system:

1. The planner picks a job from existing data.
2. The brief is built.
3. One Managed Agents session runs, capped by a session budget and a timer.
4. The agent returns a fixed result through `submit_change`.
5. Code gates check it, then the second model.
6. If an applier and `auto` mode are set: the before state is stored, the change is applied, and the page is read back live. If the read-back is wrong, the change is undone automatically.
7. The job is recorded with its cost.
8. The change is watched for 28 days.

## Product and planning documents

- [`PLAN-TOPICS.md`](PLAN-TOPICS.md): the topic-by-topic plan. This is the current source of truth for the new system.
- [`MASTER-PLAN.md`](MASTER-PLAN.md): the overall product plan: modules, phases and rules. Aligned with D74.
- [`../implementation/DECISIONS.md`](../implementation/DECISIONS.md): every decision with its reasons. The newest are D74 to D80.
- [`../implementation/STATUS.md`](../implementation/STATUS.md): the current snapshot and the next steps.
- [`../system-architecture.md`](../system-architecture.md) and [`../deployment-status.md`](../deployment-status.md): the live system's components and what is deployed. Both describe the live system only.
- [`../design/erudience-alignment/`](../design/erudience-alignment/): the Family look (D77), now live on seo.erudience.com.
- Older plans are kept in `docs/archive/` for reference only.

## Still to decide before the new system touches a site

1. Edge route steps 1-5 done for erudience.com, excelerrorfinder.com and audioscriptor.com (D84, D87, D88): proxied, route live, `edge_enabled` in report-only mode.
2. The email address for notices, entered as a setting when the schema is applied (D81).
3. The owner's go to apply the `autopilot` schema and to create the agent and environment. Creating them needs an Anthropic API key, stored as a secret.
4. The first real jobs in `report-only` mode, to measure the actual cost per job.

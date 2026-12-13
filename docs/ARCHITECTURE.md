# Architecture (one page)

The plan of record is [product/MASTER-PLAN.md](product/MASTER-PLAN.md). This page shows how today's code maps onto the plan's modules and what state each module is in. The file-by-file owner list is [architecture/modules.json](architecture/modules.json); `test/modules.test.mjs` fails if a source file has no owner, so new code always lands inside a module (D72).

## How a site flows through the system
```
Connections ─► Site Model ─► Watch ─► Brain ─► Team ─► Ship ─► Prove
 (read/write)   (knowledge)  (daily)  (decide) (AI)   (apply)  (measure)
                                  ▲                                  │
                                  └──────────── results ─────────────┘
Surfaces (app, client view, email, site) read from all of them. Platform runs them.
```

## Runtime today
| Piece | Where | Notes |
|---|---|---|
| Engine | Cloudflare Worker `seo-god` (`cloud/worker`, logic in `src/god`), cron once an hour | Deployed with Wrangler (`.github/workflows/deploy-seo-god.yml`). Kill switch: `public.set_god_paused`. |
| Database and sign-in | Supabase `ymwwwhdlyjnqbxxhtcew` (`cloud/portal/supabase`) | Row-level security; 30 isolation test suites |
| Crawl, email | Supabase Edge Functions `scan`, `notify`, `ingest` | `scan` woken by pg_cron |
| App | Single HTML file at seo.erudience.com (`cloud/portal/app`) | Replaced in phase 3 |
| AI | Claude API from the Worker (`src/god/agent-runner.mjs`) | Per-site daily budget |

## Modules: what exists and what's missing
| Module | Main code today | State | Missing (phase) |
|---|---|---|---|
| Accounts | Tables and permission functions in `cloud/portal/supabase/migrations` | Partial: agencies, members, sites, invites, share links | Clients, user workspaces, plans, billing (3, 5) |
| Connections | `src/god/google-access.mjs`, `search-console.mjs`, `github.mjs`, `src/hosted/safe-fetch.mjs`, `src/lib/*` | Read works: crawl, Search Console, GA4, PageSpeed. Write: GitHub only, switched off | Cloudflare edge (2), GitHub App (2), WordPress and Shopify (4), plug-in slot for tools (1) |
| Site Model | `src/god/onboarding.mjs`, `src/hosted/scan.mjs`, `src/audit/crawl.mjs`, `src/analysis/site-profile.mjs` and others | Partial: business facts, 60-page crawl, Search Console totals | Full page inventory, query-to-page map, link graph, conversions per page (1) |
| Watch | `src/god/inspect.mjs`, `speed.mjs`, `insights.mjs`, `src/analysis/alerts.mjs`, `src/audit/rules.mjs` | Works: daily Search Console, index checks, weekly speed, alerts | Thresholds reviewed with the owner (1) |
| Brain | `src/god/tick.mjs`, `planner.mjs`, `strategy.mjs`, `src/analysis/priorities.mjs`, `agent-router.mjs` | Works: approved strategies, priority order, budget gate | Run policy: AI only on change, not on schedule (1) |
| Team | `departments/`, `knowledge/`, `src/god/agent-runner.mjs`, `src/analysis/exams.mjs` | Works: 38 specialists, playbooks, exams | Output as exact change sets, prompt caching, small-model reviews (1) |
| Ship | `src/god/review.mjs`, `src/analysis/autonomy.mjs`, `facts.mjs`, `quality.mjs` | Partial: review, fact check, risk, approvals | Apply, verify live, undo, autonomy levels (2) |
| Prove | `src/god/scorecard.mjs`, `learning.mjs`, `src/analysis/scorecard.mjs` | Works: 14/28-day scorecards, learning from refusals | Learning from wins across sites (2–3) |
| Surfaces | `cloud/portal/app`, `functions/notify`, `site/`, `cloud/connector` (not deployed) | Partial: one-page portal, daily email | New app, onboarding, branding, reports (3), marketing site (5) |
| Platform | `cloud/worker`, `src/god/worker.mjs`, `stores.mjs`, `handlers.mjs`, migrations, `test/` | Works | Queues for long jobs, R2 for files (1–2) |
| CLI (open source) | `bin/`, `src/cli`, `src/jobs`, `src/mcp`, `templates/`, `engines/` | Works for developers; not used by the hosted product | Kept as a library; no new product work |

## Rules for changing the structure
- New code goes in the module that owns its job. Add its path to `architecture/modules.json` in the same commit.
- Pure logic (no network, no writes) stays in `src/analysis` or `src/audit`, so it is tested directly and shared with the CLI.
- Folders are not moved for their own sake. A module moves to its own top-level folder when it is rebuilt in its phase, with tests green and the Worker deploy checked in the same change.

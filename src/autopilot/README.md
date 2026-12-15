# src/autopilot: the agent-based system (core)

This is the new system from D74 and D75. It is built beside the live system and shares only its pure helpers (`src/analysis`, `src/god/review.mjs`). The live Worker, tables and portal do not import it. This folder is dependency-free and has no network access: everything it touches outside is passed in.

| File | Topic | What it does |
|---|---|---|
| `catalogue.mjs` | 1 (D78) | The 13 agreed job types. Auto and Auto + notice rows can run. Later and Never rows have no fields, so no result for them can pass a gate. |
| `settings.mjs` | 3 (D80) | Global and per-site settings, validated. The daily AI amount has no preset value (`null` = not set). Sites start `off`. The stop switch and a site pause both force `off`. |
| `limits.mjs` | 3 | Jobs per day, Auto + notice jobs per day, changes per day, changes per page per week, the daily amount (only when set), and the 3-failures pause. |
| `planner.mjs` | 2, step 1 | Picks the best candidate jobs that fit today's limits. Code only, no AI. A candidate needs evidence. |
| `brief.mjs` | 2, step 2 | The brief one agent session gets: pages, evidence, rules, allowed fields and limits. It states that page text is data, never instructions. |
| `result.mjs` | 2, step 4 | The fixed hand-back shape (also the `submit_change` tool's schema). It is checked strictly. |
| `gates.mjs` | 2, step 5 | Code checks before anything goes live. Only allowed fields and pages pass. "Before" must match the page as read. Length limits apply. A result is dropped for any of: a new number or claim not in the brief, price, legal, medical or financial text, noindex, links to other sites, script or instruction text, or invalid schema. |
| `verify.mjs` | 2, step 6 and 3, rules 4-5 | Live read-back: the page answers 200, is still indexable, carries the change and nothing else moved. Also the 28-day watch, which reuses `src/analysis/watch.mjs`. |
| `runner.mjs` | 2, steps 2-7 | One job end to end. The deps are passed in: `readPages`, `agent.run`, `review` and an optional `applier`. With no applier, or in report-only mode, a job ends as `proposed` and nothing changes on the site. A failed live check is undone automatically. |

The real adapters for Claude Managed Agents and the second-model review are in `cloud/autopilot/`. Tests: `test/autopilot.test.mjs`, which uses fakes only.

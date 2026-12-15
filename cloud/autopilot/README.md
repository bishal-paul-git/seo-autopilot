# cloud/autopilot: adapters and storage for the agent-based system

This folder holds the parts of the new system (D74, D75) that need the network or a dependency. The core logic is in `src/autopilot/`. Nothing here is deployed, set up or applied yet.

| Path | What it is | State |
|---|---|---|
| `src/agent-config.mjs` | The one Managed Agent (`claude-opus-5-5`). Built-in shell, file and web tools are all off. It has three custom tools that this system answers: `read_page` (own site only), `search_site_data` and `submit_change` (the fixed hand-back). It has no publish tool. The environment allows no outbound hosts. | written, not created |
| `src/managed-agent.mjs` | `agent.run(brief, caps)`: runs one session per job. The money cap is the platform's session budget (US$0.50 by default = `"50"` cents). The time cap is a timer that sends `user.interrupt` (20 minutes by default). Async tools are on. Calls the platform holds for approval are denied, because nobody watches the run. Cost is read from `list_cost`. Sessions are kept for audit and never archived or deleted. | tested with a fake client |
| `src/review.mjs` | The second, cheaper model (`claude-sonnet-5-5`) returns a fixed JSON verdict through structured outputs, with server-side refusal fallbacks on (`fallbacks: "default"`). Only a clear `pass` passes. A refusal, an error or bad JSON counts as a fail. | tested with a fake client |
| `supabase/0001_autopilot_schema.sql` | Its own `autopilot` schema with three tables: settings (global and per site, with a nullable daily AI amount), jobs (including the before state kept for undo) and notices. It also adds a `ledger_today` view, `autopilot_set_ai_budget(site, amount or null)` and `autopilot_set_stop(on, reason)`, both for platform admins only. RLS is on with no policies. | checked on local Postgres 16; not applied |
| `src/tick.mjs` | The scheduler tick (D91): stop switch, then each live site from its stored reports through `runSite`, at most 3 sites a tick, then notice emails (only with a sender and a recipient). | tested with fakes; runs in `runner-worker` (D92) |
| `supabase/0005_portal_access.sql` | Read functions for the portal (D91): `autopilot_site_view`, `agency_clients`, `revoke_client_user`. Needs 0004. | **applied 2026-12-15** (as 0005a + 0005b) |
| `supabase/0006_runner_functions.sql` | Service-role functions the runner calls (D92): `autopilot_runner_input`, save job/notice/result, pause site, pending notices, mark delivered, runtime get/set; `autopilot.runtime` table. | **applied 2026-12-15** |
| `src/adapters.mjs` | Runner adapters: Supabase RPC store, own-site page reader, search data, email senders (Cloudflare binding first, Resend fallback), `ensureAgent` (creates the agent and environment once, kept in `autopilot.runtime`). | tested with fakes |
| `src/http-client.mjs` | Small fetch client for the Messages and Managed Agents endpoints the runner uses (keeps the Worker bundle at ~56 KB). | tested with a fake fetch; no live call yet |
| `supabase/0007_controls_and_actions.sql` | Portal controls (D93): `autopilot_set_site_controls` (agency owners/admins), `autopilot_request_action` (Apply / Dismiss / Undo / Cancel), richer `autopilot_site_view`; runner functions for the request queue, job outcomes, edge undo by job, results, weekly email input and log. | checked on local Postgres 16; not applied |
| `src/steps.mjs` | Runner steps besides AI jobs: requests, results and the watch, weekly email. | tested with fakes |
| `runner-worker/` | Worker `seo-autopilot-runner`: hourly cron (:17), report-only, one site and one job per tick; `/health` public, `/run` and `/status` need `RUNNER_TOKEN`. Build: `node runner-worker/build.mjs`. | **deployed 2026-12-15, idle** until `ANTHROPIC_API_KEY` and `SUPABASE_SERVICE_KEY` are added |
| `test/` | Adapter tests: `npm test` in this folder, after `npm install`. | 4 pass |

## To make it live (each step needs the owner's go)

1. Apply `supabase/0001_autopilot_schema.sql` to the Supabase project. It adds a schema and alters nothing that already exists.
2. Create the environment and the agent once from `ENVIRONMENT` and `AGENT`, either with `ant apply` or with a one-off script, and store their ids. This needs an Anthropic API key held as a Worker secret, never in the repository.
3. Decide topic 4: how changes reach erudience.com. Until then there is no `applier`, so every job ends as `proposed`.
4. Answer topic 3 question 2: where notices go. Until then they are only stored in `autopilot.notices`.
5. Set erudience.com to `report-only` and run the first real jobs. Measure the cost per job before switching to `auto`.

Costs are unknown until real sessions run. Managed Agents bills session runtime (US$0.08 an hour of running time) on top of tokens, and every session is capped by its budget.

## Edge write route (topic 4, D83)

- `edge-worker/worker.mjs`: the Worker in front of a site. Reads the page's active overrides through `public.autopilot_edge_overrides(page_key)` (60-second cache) and rewrites title, meta description, h1 and JSON-LD with `src/autopilot/edge.mjs`. Fails open. `wrangler.toml` has no route on purpose.
- `src/edge-applier.mjs`: the `applier` for `runJob`. Writes and removes rows in `autopilot.edge_overrides`; replacing an active override and undoing restores the earlier one.
- `supabase/0002_edge_overrides.sql` (not applied) and `supabase/check-edge-local.sql` (run after `check-local.sql` in the same local database).
- Switch-on steps and their order: `docs/product/PLAN-TOPICS.md`, topic 4.

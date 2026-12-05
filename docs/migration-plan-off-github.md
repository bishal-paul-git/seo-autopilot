# Moving off GitHub — migration plan (DRAFT)

**Repo:** `bishal-paul-git/seo-autopilot`
**Branch:** `muse/system-audit-and-development` (do NOT merge to main without Bishal's approval)
**Date:** 2026-12-04
**Status:** DRAFT plan. Every phase below needs Bishal's explicit go before it starts.
**Decision (Bishal, 5 Dec 2026):** the Cloudflare work is writing this plan down
only. No Phase 0, no building, no moving anything.
**Author:** Muse (main agent), at Bishal's request.

## 1. Why we are moving

- GitHub Actions minutes run out. November 2026: ~6,300 minutes used, $13.67 overage billed.
  Free plan gives ~2,000 minutes/month for private repos; Pro ($4/user/mo) gives 3,000.
- Scheduled runs are the burn: November 2026 saw ~6,300 Actions minutes and a
  $13.67 overage, and scheduled Actions runs can be delayed or dropped under load.
  Correction (verified 5 Dec 2026): the ~24 runs a day are the SEO God Worker's
  hourly cron on Cloudflare, not Actions. The only scheduled Actions workflow in
  this repo is god-health, once a day. Plane A schedules live in the site repos.
  The November burn needs a per-repo breakdown before the move is sized.
- Code + CI sit on one metered vendor. The goal: hosted everywhere, **nothing kept
  locally** — no self-hosted runners, no own VPS, no mini-PC.
- The audit (3 Dec 2026) found two execution planes: a live GitHub-Actions plane and a
  hosted "SEO God" plane, with no single execution lifecycle. This move collapses them
  into one hosted plane (see §4).

## 2. Target architecture (decided)

| Job | Target | Price | Notes |
|---|---|---|---|
| Code (primary) | GitLab.com (SaaS) | $0 | Unlimited private repos. Do NOT use its CI on Free (only 400 min/mo). |
| Code backup / mirror | Azure DevOps Repos | $0 | First 5 users free. Mirror of every repo (see §3). |
| CI (build/test on PRs) | CircleCI Cloud | $0 | Free plan: 6,000 build min/mo, 5 active users, no card. Connects to GitLab repos. |
| Scheduled jobs | Cloudflare Cron Triggers + Workflows | $5/mo | Workers Paid plan. No minutes at all. Replaces all Actions `schedule` workflows. Trigger limit verified 5 Dec 2026 from Cloudflare's own docs: Free 5 per account, Paid 1,000 per account. |
| Hosting / domains | Stay on Hostinger (Bishal, 5 Dec 2026) | $0 change | No website hosting or domain moves. Cloudflare is autopilot runtime only, not website hosting. Email sending stays with SES/Resend. |
| Database | Supabase (unchanged) | as now | Cloudflare reaches it via Hyperdrive. |
| Secrets / team vault | Infisical | $0 | Free up to 5 identities. Agent Vault proxy keeps keys out of model view. MCP server for Claude/ChatGPT/Muse. |
| Projects, tasks, team, reporting | ClickUp Free Forever (undecided) | $0 | Unlimited members + tasks. 100 automation uses/mo. 60–100 MB storage on free. Bishal doubted ClickUp (no permission control on free); alternatives are Plane or Azure Boards. Decision open. |
| Agent runtime (decision §4) | Cloudflare Workers + Agents SDK | incl. above | Durable Objects for state, Realtime for voice, Vectorize for RAG. |

**Monthly total for the new stack: ~$5.** Model tokens (Claude/Gemini) are billed
separately by the model provider and are the real cost, not the platform.

## 3. Azure DevOps as backup — and what it gives vs GitHub

Yes, Azure DevOps can hold the backup. Every GitHub repo is imported (Azure Repos →
Import repository) or mirrored with a push mirror, so Azure always holds a second copy
of the code. It is the backup, not the primary — GitLab is primary because its repo
workflow is closest to GitHub's.

Parity — what Azure DevOps gives you that GitHub gave you:

| GitHub feature | Azure DevOps equivalent | Gap? |
|---|---|---|
| Repositories, pull requests, branch policies | Azure Repos | No — same job. |
| Actions (CI/CD) | Azure Pipelines | Partly — no Actions marketplace; tasks/extensions instead. Pipelines YAML must be written per repo. |
| Issues / Projects | Azure Boards | No — Boards is stronger for team planning. |
| Packages | Azure Artifacts | No. |
| Wiki | Azure Wiki | No. |
| Pages (static hosting) | — | **Gap.** Use Cloudflare Pages (or Azure Static Web Apps) instead. |
| Codespaces | — | **Gap.** No cloud dev environment; code locally in VS Code / Cursor / Claude Code as now. |
| Discussions | — | **Gap.** Use ClickUp / a repo wiki page instead. |
| Community (stars, followers, sponsors) | — | **Gap.** Azure is private-team tooling, not a public profile. Public presence stays on GitHub for public repos. |
| Copilot | — | **No gap in practice.** Copilot in VS Code works against any local git checkout, whatever the remote is. |

Rule: public/open repos keep a GitHub presence (community + free public Actions
minutes). Private/client repos move to GitLab primary + Azure mirror.

## 4. DECISION: where the agents host and run

**Decision: Cloudflare. All agents run on Cloudflare Workers + Agents SDK, scheduled by
Cron Triggers and orchestrated by Workflows.**

- Kills the two-plane problem from the audit: one hosted execution plane, not Actions
  plus a hosted plane.
- Scheduled work (the ~24 SEO runs/day, daily builds, morning reviews) becomes cron
  triggers — no runner minutes, no dropped schedules, retries built into Workflows.
- Agents SDK gives streaming chat, tools, human-approval steps and scheduling on
  Durable Objects (stateful, survives restarts).
- Voice: Cloudflare Realtime (audio/video, SFU/TURN) for the voice-AI path later.
- State stays in Supabase (via Hyperdrive); secrets in Infisical; the Google Sheet
  ("Muse" sheet) and the All Work Overview space stay as the **registry/dashboard only**
  — they record what agents are and what they did, they do not run them.
- AWS Bedrock AgentCore is the later step if an agent needs managed memory, a browser
  or identity at scale. Not now — Cloudflare first, prove it on one agent.
- GitHub Actions stops being a runtime entirely once the move finishes.

## 5. Free agentic tools (hosted, no local — verified 4 Dec 2026)

These are genuinely free hosted tiers, not trials. Model tokens are usually extra
unless stated.

| Tool | Free tier | Best for |
|---|---|---|
| Make (AI Agents) | 1,000 credits/mo, hosted | Visual automation + agents, no server. |
| Zapier Agents | 400 activities/mo, hosted | Simple agents on Zapier apps. |
| Activepieces Cloud | 1,000 credits/mo, 5 users, hosted | Automation + agents + MCP, open-source core. |
| Dify Cloud (Sandbox) | 200 message credits, 5 apps | Agent apps, chatflows, RAG/knowledge. |
| MindStudio | 1 agent, 1,000 runs/mo, hosted | One no-code agent fast. |
| Sim | 1,000 one-time credits, hosted | Visual agent builder, Apache-2.0 core. |

Code frameworks (free open source — you pay only model tokens):
Google ADK, AWS Strands Agents SDK, LangGraph, CrewAI, Hugging Face smolagents,
Microsoft Agent Framework. These are what the real agents are built with; the hosted
tools above are for quick automations.

Avoid: n8n Cloud (trial only — Community Edition is self-hosted, which breaks the
no-local rule); Flowise (end-of-life 31 Aug 2026).

## 6. Phased moving plan

### Phase 0 — Inventory (no moves, no risk)
- [ ] List every repo (owner `bishal-paul-git` + orgs), visibility, default branch.
- [ ] List every Actions workflow per repo: `schedule` jobs vs PR CI, minutes each.
- [ ] Record current GitHub bill/minutes baseline (Nov: ~6,300 min, $13.67).
- [ ] Create accounts: GitLab.com group, Azure DevOps org, CircleCI org, ClickUp
      workspace, Infisical org. (Accounts only — no code moved yet.)
- [ ] Cloudflare access: Bishal adds Muse as a member (Dashboard → Manage account →
      Members) or work proceeds through the browser while Bishal is signed in.
- **Gate:** Bishal confirms the inventory + the account names.

### Phase 1 — Backup first (Azure DevOps mirror)
- [ ] Import/mirror every repo into Azure Repos. Verify: same HEAD SHA, same branches.
- [ ] Mirror every repo into GitLab.com (import from GitHub URL).
- [ ] Re-run the mirror check weekly until cutover; log SHAs.
- [ ] Nothing changes on GitHub yet. GitHub stays primary.
- **Gate:** Bishal confirms a spot-check (2–3 repos, HEAD SHAs match).

### Phase 2 — Pilot: scheduled jobs → Cloudflare (this repo first)
- [ ] FIRST: find which Cloudflare account holds the live `seo-god` Worker
      (see §9). Nothing is deployed to any account until that is settled —
      two Workers ticking the same database would double-spend the budget.
- [ ] Pick the pilot: **seo-autopilot** (this repo) — its own scheduled jobs move first.
- [ ] Rewrite ONE scheduled job as a Cloudflare Worker + Cron Trigger + Workflow.
      Keep the GitHub schedule running in parallel for 7 days; compare outputs.
- [ ] Then move the remaining schedules one by one, same parallel-run rule.
- [ ] Scheduled jobs on GitHub are disabled only after the Cloudflare version proves
      itself on real runs.
- **Gate per job:** Bishal's go. No job is switched off without a proven replacement.

### Phase 3 — Pilot: PR CI → CircleCI (one repo)
- [ ] Pick one small repo. Write `.circleci/config.yml` mirroring its Actions CI
      (build + test). Run both CIs in parallel on PRs for 1 week.
- [ ] Measure: minutes used on CircleCI vs Actions.
- [ ] Roll out repo by repo, smallest first. Each workflow file is rewritten by hand —
      there is no automatic converter.
- **Gate per repo:** Bishal's go.

### Phase 4 — Code primary → GitLab
- [ ] After Phases 2–3 prove out on the pilot repos, flip the primary remote to GitLab
      repo by repo. GitHub repos become read-only mirrors during transition.
- [ ] Update deploy targets (Cloudflare Pages/Workers build from GitLab) and the
      All Work Overview space + Muse sheet repo links.
- [ ] Public repos: keep the GitHub copy public for community; private work lives on
      GitLab.
- **Gate:** Bishal's go per repo batch.

### Phase 5 — Decommission
- [ ] Disable remaining Actions workflows. Confirm GitHub bill is $0 (or public-only).
- [ ] Azure DevOps stays as the permanent backup mirror (weekly mirror check).
- [ ] Archive this plan with the outcome + final monthly cost.
- **Gate:** Bishal confirms the GitHub bill + that nothing still depends on Actions.

## 7. Decisions needed from Bishal (checklist)

- [ ] Pilot repo for Phase 2: seo-autopilot (proposed) — confirm or pick another.
- [ ] GitLab.com group name.
- [ ] Azure DevOps organisation name.
- [ ] CircleCI organisation (connects to the GitLab account).
- [ ] ClickUp workspace name + who is on the team.
- [ ] Cloudflare access route: member invite, or browser session while signed in.
      Browser session verified working 5 Dec 2026 (device browser, already
      signed in, no Tap Yes needed).
- [ ] Which Cloudflare account holds the live `seo-god` Worker?
- [ ] Plane decision: is the hosted plane the future with Plane A retiring job
      by job, or do both run indefinitely with a reconciliation rule?
- [ ] Project tracking: ClickUp vs Plane vs Azure Boards.
- [ ] Infisical organisation name + first 5 identities (who/what gets access).

## 8. Risks and honest notes

- GitLab Free CI is 400 min/mo — never use it; CI lives on CircleCI only.
- CircleCI free is 6,000 min/mo. It only fits because Phase 2 removes the scheduled
  jobs first. If CI alone ever passes 6,000, Performance is $15/user/mo.
- Every workflow file is rewritten by hand. Budget real time per repo; do not
  bulk-migrate.
- Cloudflare cron runs in UTC only; schedules must be converted from Dhaka time.
- GitHub's postponed $0.002/min self-hosted-runner fee is irrelevant here — nothing
  is self-hosted in this plan.
- Two Workers, one database: deploying a second `seo-god` Worker to any
  account while the live one runs elsewhere would double-tick the same
  Supabase and double-spend the budget. Find the live Worker's account first.
- Hosting and domains do not move (Bishal, 5 Dec 2026). Cloudflare Pages,
  Registrar, and Email Routing are out of scope for this plan.
- Keep GitHub as a mirror until cutover is proven. Deleting too early is the one
  mistake that cannot be undone cheaply.

## 9. Current state — verified 5 Dec 2026

- Cloudflare account erudienceit@gmail.com (Free plan): 0 Workers, 0 Cron
  Triggers, Secrets Store empty (0/100), one R2 bucket (`oneos-recordings`,
  6 objects, 2.62 MB, $0.00). Workers Free active; R2 Paid renews 21 Dec 2026.
  Inventory done read-only in the device browser; nothing changed.
- SEO God is not paused, not dead, not keyless: `god_paused()` is false,
  13 jobs completed 4 Dec, 233 since 24 Nov, spend $21.86 total. Volume fell
  after 24 Nov (~$3/day to ~$0.35/day); cause unknown.
- 9 jobs await human approval since 12–25 Nov (Erudience 3, AudioScriptor 3,
  Manchester 1, Birmingham 1, Excel 1). Only Bishal can clear them, in the
  portal. Nothing new has needed approval since 25 Nov.
- The live `seo-god` Worker is NOT on the erudienceit account. Open question
  which account holds it.
- The `god-health` monitor cannot see paused state, output, or approvals.
  Fixing it is the P0 before any move.
- Supabase project `ymwwwhdlyjnqbxxhtcew` (seo-autopilot, eu-west-3). Read
  via the custom connector `custom.supabase` (Management API query endpoint).
- The `seo-god` Worker needs 6 secrets: `SUPABASE_SERVICE_ROLE_KEY`,
  `INTERNAL_TOKEN`, `SCAN_SECRET`, `ANTHROPIC_API_KEY`, `GOOGLE_KEY_JSON`,
  `PAGESPEED_API_KEY`. They belong in Secrets Store, never in code, chat,
  or sheets. The service-role key should be replaced by a least-privilege
  `seo_worker` Postgres role before relying on it long term (audit P0-2).
- CPU matters more than trigger count. Free gives 10 ms CPU per scheduled
  invocation; Paid gives 30 s (sub-hourly) or 15 min (hourly or longer). The
  Worker plans up to 5 sites and 4 jobs per run, and the 10 ms Free budget is
  unverified live. Expect Paid $5/mo for the real workload.
- Cron runs in UTC only. Dhaka schedules convert: 08:45 Dhaka = 02:45 UTC,
  12:39 Dhaka = 06:39 UTC, 20:00 Dhaka = 14:00 UTC.

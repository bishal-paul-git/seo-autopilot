# Project handoff — SEO Autopilot

Dated, concise status handoff for HQ (Erudience Console project **SEO**). Written against the HQ handoff specification in erudience.ai PR #131 (`docs/engineering/HQ-PROJECT-HANDOFF-2026-12-23.md`). Update this file in place; history stays in [CHANGELOG.md](CHANGELOG.md) and decisions in [DECISIONS.md](DECISIONS.md). Resume entry point remains [STATUS.md](STATUS.md).

## 2026-12-22 handoff (HQ ref `HANDOFF-SEO-2026-12-22`)

### 1. Identity
- Repository `bishal-paul-git/seo-autopilot`; `main` at ac3eb05 (#109). Session branch `claude/magical-galileo-qkaaaw`, head 18ac428 plus this commit; PR #110 (docs only, open).
- Product: open-source SEO team (38 agents, 8 departments, dependency-free Node core) plus a hosted pilot: Cloudflare Worker `seo-god`, Supabase project `ymwwwhdlyjnqbxxhtcew`, portal seo.erudience.com (Hostinger). Console project ID `SEO` (mapping per the HQ spec; verified in the Console resources table, repo row id 23).
- Live: `https://seo-god.contact-bishalpaul.workers.dev/health`, `https://seo.erudience.com`. Staging: none (local fixtures, workerd and Postgres only).
- Team: owner Bishal Paul; Claude Code (this session) engineering; ChatGPT review; Muse data/ops.

### 2. Scope and decisions
- **Approved (2026-12-21, in session):** #108 and #109 merged; `seo-god` redeployed with free checks only, every site budget $0; Birmingham NULL budget set to 0; `gsc_allowed` left false on the three unconfirmed sites; Option B capped paid pilot approved **in principle only**, starts on a separate go; pilot fee deferred. Label: "SEO Autopilot: private beta". Nothing priced or billable. Billing stays off for invited beta.
- **Earlier decisions in force:** D17 graduated autopilot (automated checks approve routine, a person approves high risk); D67 pilot 2 to 3 invited clients, advice only, invoiced by hand; D68 one-week trial ended 2026-12-05 (spend recorded US$1.47).
- **Deferred:** pilot fee; Builders, Academy, community, marketplace launch; B2 cheaper model routing (needs code change and approval).
- **Contradiction to note:** STATUS §1 (2026-11) says Birmingham paused; the `sites` table today shows all 5 sites `live` with budget `0.00`. Observed state wins; the Birmingham strategy is still unapproved.

### 3. What exists (state, evidence)
| Item | State | Evidence |
|---|---|---|
| CLI engine, jobs, research suite, site intelligence, MCP server | released (`v2`), 723 tests pass locally | `npm test` 2026-12-21: 723 pass, 0 fail |
| `seo-god` scheduler (free jobs: scan, search_snapshot, index_inspect, priorities, scorecard, google_autolink) | **production verified** | version 273471fb deployed 2026-12-21 22:54 UTC; `god_runs` 21 rows in the last 24 h, last 2026-12-22 20:00 UTC, 0 errors; `job_costs` 0 rows since deploy; `god_control.paused=false` |
| Budgets fail closed (default $0, failed lookup $0) | production (in ac3eb05) | #109 |
| AI specialists (38 agents, reviewer, fact-checker) | built, previously ran live (D45 to D68), **currently deferred by $0 budgets** | `deferredForBudget` in `god_site_ticks`; last paid run 2026-12-05 |
| Portal (landing, portfolio, agent pages, approvals, reports) | deployed up to D66/D67 build of 2026-11-24; D58 to D63 portal parts shipped then | STATUS §1b |
| Google access: service account, Search Console snapshot, GA4 autolink | deployed; GA4 Viewer on properties **not verified**; `gsc_allowed` false on 3 sites | STATUS §5 item 1, EXECUTION-RECONCILE §5 |
| Hosted PR implementation (website changes) | built, **off** in the pilot (advice only) | D55, D62 |
| Terms and privacy pages, SMTP email, Stripe | drafts only / not set / not connected | docs/pilot/*, STATUS §5 item 4 |
| Agent exams | 3 runs (last 12/14), paid, not re-run | exams-latest.json |
| Providers other than Google, Anthropic, PageSpeed | mocked tests only | CLAUDE.md working notes |

### 4. In flight and remaining
- **PR #110** (this branch): documentation of the #107 decisions and this handoff. CI red for billing only (account-wide Actions `startup_failure`); local gate green. Needs owner merge.
- **Issue #106** "SEO God health" still open: closes itself after 7 clean days (from 2026-12-22 00:00 UTC, so on or after 2026-12-29 if runs stay clean). Issue #107 open until the owner closes it.
- 13 older open PRs (#23 to #105): engine improvements and D68/D69 proposals; none touched this session; several are stale and need a keep/close decision (#23, #31 predate the portal rewrite).
- **Next tasks (priority):**
  - P0 `SEO-T1` Keep Option A clean for 7 days. Acceptance: hourly `god_runs` rows, 0 errors, `job_costs` unchanged, #106 auto-closes, every live site has a Search Console snapshot under 48 h.
  - P1 `SEO-T2` Merge PR #110, close #107 with the evidence (owner).
  - P1 `SEO-T3` GA4 Viewer grant on each property and `gsc_allowed` review for the 3 unconfirmed sites (owner; read-only check afterwards from the portal Connections page).
  - P2 `SEO-T4` Option B start, only on the owner's separate go, following EXECUTION-RECONCILE §6 caps and stop rules. Acceptance in that section.
  - P2 `SEO-T5` Stale PR triage: decide keep or close for #23, #31, #79, #91, #97 to #105.
  - P3 `SEO-T6` Cloudflare "Workers Builds" disconnect (red check on every PR), Supabase leaked-password protection, redeploy `scan`/`notify` functions from `main`.
- Stale Console tasks under SEO: `T-004` "Reconcile pilot status" (Ready, ChatGPT) is answered by EXECUTION-RECONCILE and this handoff; `T-029` "Verify GOOGLE_KEY_JSON in excel-error-finder repo" still open.

### 5. Owner input required
| Ref | Question | Options | Recommendation | Cost / impact | Blocked |
|---|---|---|---|---|---|
| `SEO-D1` | Merge PR #110 and close #107? | merge / request changes | merge (docs only, local tests green) | $0 | handoff not on `main` |
| `SEO-D2` | Start Option B capped paid pilot on the Erudience site after 7 clean days? | yes on day 7 / later / no | wait for day 7 (2026-12-29), then yes with the $5 hard cap | $3.50 to $7 over 14 days, hard stop $5 | any live specialist output |
| `SEO-D3` | GitHub Actions billing (CON-CI-01) | authorise / keep local-only gates | authorise; review cost PR #127 first | plan dependent | hosted CI on every repo |
| `SEO-D4` | Stale PRs #23, #31, #79, #91, #97 to #105 | close / keep / merge individually | close #23 and #31; review the rest in one session | $0 | repo hygiene only |
| `SEO-D5` | Console key for Claude (scoped SEO/OPS, record_activity + request_decision) | issue / not yet | issue, short-lived | $0 | HQ sync of this handoff |
Evidence for all: this file, CHANGELOG 2026-12-21 entry, PR #110, `god_runs` query 2026-12-22 20:00 UTC. Silence is not approval.

### 6. Operations
- Hosting: Cloudflare Workers Free (`seo-god`, hourly cron, `SELF` binding), Supabase Free (`ymwwwhdlyjnqbxxhtcew`, pg_cron, Vault, Edge Functions `scan` v3 and `notify` v1), Hostinger (portal static file). Deploy `seo-god` **only** from this repository (`npm run deploy` or the deploy-seo-god workflow); a dashboard deploy drops the cron and `SELF` (#106).
- Models: Anthropic (Opus 5.5 at medium effort for specialists in the trial); measured $0.23 to $0.49 per specialist run, ledger average $0.24 over 91 runs; total project AI spend to date in COSTS.md. Current AI spend $0 (budgets 0).
- Secrets on the Worker (names only): `ANTHROPIC_API_KEY`, `GOOGLE_KEY_JSON`, `INTERNAL_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`. Absent: `SCAN_SECRET`, `PAGESPEED_API_KEY`.
- Access: Supabase RLS (rls1 to rls33 tests), platform admin table, agency roles; portal anon key is the legacy key. No user-facing billing.
- Monitoring: #106 health issue from the seo-god-health workflow; `god_runs.errors`; Cloudflare analytics. Backups: schema `backup_20261108`; rollback `cloud/portal/supabase/rollback/release-1.sql`.
- CI: hosted Actions fail at startup (billing); gate is local `npm test`, `cloud/portal/supabase/test/run.sh`, `scripts/cf-local-e2e.mjs`.
- Technical debt: fact-checker is the same model family as the specialists; 28 of 29 playbooks await source verification (KNOWLEDGE-REVIEW-2026-11); non-Google providers untested live; portal is one large HTML file; two schedulers exist (old `seo-god` path live, new runner without keys).

### 7. HQ synchronisation
**Pending.** Console MCP at console.erudience.ai answers with a Cloudflare Access redirect and `console_keys` holds no active key for `claude` (Console audit 2026-12-22). No raw SQL, D1 token or Access bypass used. When a scoped key exists: `whoami`, `get_project SEO`, then one `record_activity` with ref `HANDOFF-SEO-2026-12-22` and this file's URL, and `request_decision` for `SEO-D1` to `SEO-D5` with those refs as idempotency keys; read back and mark `T-004` for review (never Verified by this session).

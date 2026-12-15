# Decisions

## 2026-10-18 Phase 0 architecture decisions (PROPOSED, awaiting owner review; nothing is built)
Evidence: `PHASE-0-AUDIT.md` (same folder). D1 to D11 were written from the SEO Autopilot audit. D12 to D15 were added after Marketing Mouse, News to Blog and Keel were audited later the same day (PHASE-0-AUDIT §5). Neither source audit overturned D1 to D11. Nothing here commits to a vendor or spends money.

**D1 Hosted boundary.** The hosted app is a separate package (proposed: `cloud/` in this repository, with its own `package.json`, excluded from the npm `files` list). It calls the engine through a typed job contract; the engine is never rewritten into the app.
- Stage 1: a worker runs the unchanged CLI (`bin/seo-autopilot.mjs run <job> --site <id>`) in an isolated temp directory. Config is rendered from DB rows and credentials are injected as env. The worker reads the JSON reports and stores them as versioned results (job, engine version, site, source window, generatedAt, input hash).
- Stage 2: add a `StateStore` seam to `src/jobs/*` so jobs read and write through an interface; the file store stays the CLI default. The core stays dependency-free.
- Alternatives: (a) rewrite the analysis in the app's language, rejected because it means two sources of truth and loses the tests. (b) GitHub App only, with no servers (brief 07 option a): cheapest, but repository sites only and no central evidence store. Recommended as the first *distribution* mode, not the hosted product.
- Migration: none for CLI users.
- Web stack and where jobs execute: see D13.

**D2 Tenancy and ownership.** Model: workspace → client → site → environment (production, staging).
- `memberships(workspace_id, user_id, role)` with roles owner, admin, editor and viewer, plus optional client-scoped grants for agency staff and client viewers.
- A site is *verified* only by evidence stored with method and time. Options: the Search Console API returns the property with `siteOwner` or `siteFullUser` for the connected Google identity; a GitHub App installation on the repository with admin permission; or a DNS TXT token.
- `property_bindings(site_id, provider, external_id, verified_at, method)` ties GSC, GA4 and repository IDs to one site. A job refuses to run against an unbound or unverified external ID.
- Alternative: trust the configuration, as the CLI does today. Acceptable for a single owner, unacceptable for agencies.

**D3 One metadata store.** Postgres, as the single source of truth for: workspaces, memberships, clients, sites, connections, property_bindings, jobs, runs, findings, recommendations, sources, content_drafts, change_sets, approvals, publications, measurements, usage_events and audit_events.
- Every tenant row carries `workspace_id`. Child tables use composite foreign keys `(workspace_id, parent_id)` so a row cannot point at another workspace's parent.
- Results are append-only with engine version and source timestamps.
- Supabase is acceptable (Postgres plus auth). The existing `templates/dashboard-supabase` schema is **not** a base, because it is single-tenant (audit F5).
- Alternatives: keep state in each customer's `seo-data` branch (no cross-site view, no audit trail, force-pushed history); a document store (weaker integrity for the ownership chain).

**D4 Credentials.** Credentials stay on the server and are never sent to the browser.
- Google: OAuth with the minimal read scopes `webmasters.readonly` and `analytics.readonly`. Store refresh tokens encrypted with envelope encryption: a data key per workspace, wrapped by a KMS or secret-manager key kept outside the database (Supabase Vault or a cloud KMS; vendor open). Refresh on use, record failures as connection health, revoke on disconnect.
- The service-account JSON stays supported (encrypted the same way).
- GitHub: App installation tokens (short-lived, per repository), never personal tokens.
- AI keys and provider keys are bring-your-own, stored encrypted, and used only inside the worker job that needs them.
- Engine change needed: `src/lib/google-auth.mjs` accepts an injected access-token provider.
- Alternative: plain DB columns protected by RLS. Rejected: a service-role leak exposes every token.

**D5 Durable jobs.** A Postgres job table, claimed with `FOR UPDATE SKIP LOCKED`.
- Columns: `lease_expires_at`, heartbeat, `attempts`, `max_attempts`, exponential backoff with jitter, a unique `idempotency_key` (for example `site:job:window`), `cancel_requested`, and a terminal status with an error.
- A reaper re-queues expired leases after a restart.
- Side-effecting steps (publish, open PR) are separate jobs keyed by change-set hash, so a retry cannot duplicate them.
- The scheduler tick is authenticated with an HMAC over timestamp and nonce, rejected outside a five-minute window, and the nonce is stored to block replay. The platform cron secret is not trusted alone.
- Alternatives: pg-boss or Graphile Worker (fine; the hosted app may have dependencies); cloud queues (another moving part); GitHub Actions as the executor (stage-1 option for repository sites only).

**D6 Access boundaries beyond RLS.**
- Every endpoint resolves user → membership → workspace and checks the role *before* any query, using a user-scoped DB client where possible.
- The service-role client is allowed only in workers. Workers take `workspace_id` from the claimed job row and assert it on every query.
- RLS stays on as a second layer.
- Required tests for the Phase 1 gate: for each endpoint and worker, a second workspace cannot read or mutate through the UI, the direct API or a forged job payload.

**D7 Publishing interface and approvals.**
- Interface: `Publisher.plan(changeSet) → diff`, `apply(changeSet, approval) → receipt`, `verify(receipt) → live state`, and optional `rollback(receipt)`.
- An approval stores the SHA-256 of the canonical change set plus destination, operation and schedule. `apply` recomputes the hash and refuses on mismatch, so any edit invalidates the approval.
- First adapter: GitHub PR, built from the existing `seo-implement` path. The receipt is PR number, head SHA, check conclusion and merge SHA.
- Auto-merge is never available in the hosted product (audit F1).
- WordPress comes second, after the gate (brief 06 via brief phase 4).

**D8 Agents vs deterministic work.** Unchanged from the engine. Code handles collection, checks, routing, approval and publishing. Models handle bounded reasoning and drafting, with turn and budget caps and a recorded cost. Roles need not be separate processes.

**D9 Cost model.**
- `usage_events(workspace_id, site_id, job_id, provider, unit, quantity, unit_cost, cost_source)`. `cost_source` is one of `provider_reported`, `price_sheet_YYYY-MM-DD` or `estimate`.
- Categories: crawl (fetches and bytes), Google API quota, SERP calls, AI tokens, storage, compute minutes and retries.
- Hard quotas per workspace; stop and report when reached.
- No prices are stated anywhere until measured. KPI: cost per active site and per completed approved action.

**D10 Migration and compatibility.** CLI and GitHub Actions users are unaffected. An importer reads a repository's `seo-data` branch into the hosted store, as read-only historical results. No destructive change to existing templates. The Supabase example stays as is.

**D11 OSS approval semantics (owner decision).** Owner to choose one:
- (a) keep `seo-automerge.yml` and `seo-release.yml` as they are, documenting that they do not meet the hosted product's approval standard;
- (b) deprecate auto-merge and make release open a PR;
- (c) keep both, and add an approver-permission check to `seo-implement.yml` (audit F2).

Recommendation: (c) now, then (b) at the next minor release.

**D12 One Google data contract (decided by the source audit, PHASE-0-AUDIT §5).** This engine's Search Console and GA4 code (`src/lib/google-auth.mjs`, `src/jobs/daily.mjs`) is the single source of truth. Marketing Mouse's derived metrics are ported into `src/analysis/` with tests; its token handling and queries are not. Reasons:
- MM fetches tokens without ownership checks (M2).
- MM uses a platform-wide connector (M4).
- MM pages less and has no tests.

**D13 Hosted UI stack and the execution split (proposed).** Use TanStack Start, React and Supabase for the hosted UI and API, because the reusable UI from both source apps is written in it. The server layer is new and follows D6; neither app's server functions are carried over (M1, N1, N2).
- Engine jobs do **not** run in Cloudflare Workers: the CLI spawns git, Go and Python, and writes files. Jobs run in a separate Node worker (a container or VM) that claims jobs from Postgres (D5).
- Alternatives: a plain Node server (fewer moving parts, but the UI would have to be rewritten), or the Workers runtime only (cannot run the engine).
- Cost: one more deployable unit.

**D14 Source code provenance.** Code copied from Marketing Mouse or News to Blog comes in only as small reviewed files, adapted to this repository's style, with tests. The owner must confirm in writing (in this file) that they own that code and relicense it under MIT, because neither repository has a licence. Lovable-generated scaffolding is acceptable once the owner confirms the platform's terms allow it.

**D15 Security issues in the source apps (owner decision, outside this repository).** M1 to M5 and N1 to N6 are live risks *if those apps are deployed*; this audit could not tell whether they are. Recommendation: the owner checks whether they are deployed and, if so, restricts them (fix N1 and N2 first, then M1 and M2) or takes them offline, before marketing them. This repository will not copy their server code, whatever is decided.

**Keel:** separate product; see PHASE-0-AUDIT §5.3. No code dependency in either direction.

## 2026-11-08 D37 Verified execution through the site's own GitHub workflow (R1-E1)
**Context:** the spec's execution chain (§3, §5): approved work must reach the website through a reviewed, verified and reversible change. The owner asked for build progress without new platforms. Sites that run SEO Autopilot already have `seo-implement.yml`. It drafts a pull request from an approved issue, edits content files only, never runs builds, and passes through `seo-check`, `seo-review` and the merge policy of D17.

**Decision:**
- The hosted SEO God never edits a website. For a site with a connected repository, the agency picks a recommendation from accepted advice ("Prepare a pull request"). A deterministic work order is drafted, which is free and needs no approval to start. The agency approves that exact text (the D35 adoption pattern).
- On approval, the scheduler opens an issue in the site's repository (labels `seo-proposal`, the change kind, `seo-hosted`) and starts `seo-implement` with that issue. The issue number is saved before the workflow starts, so a retry never opens a second issue.
- It then follows the pull request on branch `seo/issue-<n>`.
  - Merged: move to verifying and request a fresh scan.
  - Closed unmerged, or no pull request after 7 days: escalate to a person.
  - Open: wait, because the merge stays with a person or the site's policy.
- Verification compares the page's problems in the first scan after the merge with the baseline taken when the issue was opened. New high-severity problems escalate, naming the pull request to revert. Otherwise the job completes with what was fixed.
- Credentials (rule 6): the agency's own fine-grained token for that one repository (Issues and Actions read/write; Pull requests and Metadata read).
  - It is stored in Supabase Vault. Only an agency owner can set or remove it.
  - Only the service role can read it, and only for a connected site. It is never returned to a browser.
  - Repository names are validated, and `.` and `..` are refused.
- The recommendation text is quoted in the issue as data. HTML comment markers are stripped, so nothing can hide in the issue body.

**Tradeoffs:**
- Only sites whose code is in GitHub and that run SEO Autopilot's workflows can be changed. Address-only sites stay advice-only (D29).
- Verification is audit-based. It shows whether problems went away, not traffic impact; Search Console measurement (D33) covers that where connected.
- Rollback is the GitHub revert of the named pull request: a person's action, deliberately not automatic.

**Evidence:** `test/github-execution.test.mjs`, `rls16.sql`, `portal-github.test.mjs`, and the workerd end-to-end run. That run drives the whole path against the real migrations with a GitHub stand-in: drafted, approved, issue and dispatch, merged, re-scanned, "1 of 1 problems fixed", and the token appears in no job, output or log.

## 2026-11-08 D38 Notifications derived from the work; monthly work report; team page by department
**Decision:**
- Notifications are computed live from the work itself:
  - for agencies: approvals waiting, work needing a person, client requests, changes verified or stopped, integration and planning errors;
  - for client accounts: answers to their own requests.
  - Only "seen up to" is stored per person.
  - No email provider: Q7 is open, and the portal inbox is the channel.
- The monthly work report is for the agency and the site's client accounts. It lists advice accepted, changes and their verification, requests answered, and the audit at the start and end of the month. It contains nothing internal: no costs, agents, analysis or reviews. Anonymous share links keep the existing report without it.
- The team page shows the director plus the master spec's eight departments, taken from `src/god/departments.mjs` (each agent exactly once), with 30-day work per department and specialist.

**Tradeoffs:** a derived inbox cannot be dismissed item by item. It empties as the work is handled, which keeps it honest.

## 2026-11-16 D63 Agent quality pass (built, not deployed)
Follow-up to the 2026-11-16 agent audit (issues 5, 10, 13 and 15, "Weak agents" and "Facts"). Scope set by the owner:
no new product features and no redesign.

**Decision (what changed and why):**
- **Evidence rule in every agent.** Each of the 38 agent files has a `## Evidence` section (before `## Never`): every
  claim cites the data or URL it comes from (named in the agent's own terms), and verified facts, assumptions and
  missing information stay apart. The seven agents that never mentioned evidence (technical fixer, migration planner,
  schema engineer, ecommerce, local content writer, GBP optimizer, review manager) also get one agent-specific line.
  `test/agents.test.mjs` enforces the section for every agent.
- **Output that fits the hosted reply.** Those seven agents' Output sections now say how they map onto the hosted JSON
  reply (`summary`, at most 8 `recommendations`, `claims`, `questions`; `src/god/agent-runner.mjs` SYSTEM_TAIL) and what
  is out of scope there (pull request bodies, files changed, verification runs, full redirect maps, drafted post
  calendars, template sets, comparison tables). The GBP optimizer was trimmed: no "4 drafted posts", "10 Q&A seeds" or
  competitor table; competitor work only with local-pack data. The CLI (edit-mode) output stays as it was.
- **Fact-checker by agent, not by folder (audit issue 5).** Front matter `publishable: true` marks agents whose output
  drafts text a person could publish; `needsSecondOpinion` uses it with the job's risk. Marked: the six content agents
  (unchanged coverage) plus local content writer, AI-search agent, schema engineer, GBP optimizer, entity reputation and
  local review manager (12). The Worker bundle carries `PUBLISHABLE` (built by `cloud/worker/build.mjs`, gitignored,
  rebuilt on deploy) and the Worker passes `publishableOf`.
- **Exam cases (written, not run).** Four cases in `exams/cases.json` on the existing plumber fixture: fact-checker
  (planted claims in a draft), SERP analyst (no rank data), indexing monitor (a page Google dropped, a stand-in URL
  inspection row), redirect guardian (no redirects to the home page; approval prefix). `npm test` grades each case's good
  and bad sample and checks the fact-checker and every alert agent has a case. No paid run.
- **Dismiss in the portal.** "Needs a person" on the SEO God page has a Dismiss button (agency mode only; the page is
  agency-only already) that asks for confirmation and calls the existing `dismiss_job` RPC (migration 20261124000000).
- **Exam results in the portal (audit issue 10/13).** The portal build reads `exams/latest.json` (a local run) and then
  the committed `docs/implementation/exams-latest.json`. That file holds exam run 3 only as recorded: 12 of 14, $1.88,
  2026-11-13, Actions run 43348165017. Per-agent pass counts are derived from D53 (the agents that passed every case are
  named; 2 failures leave the AI-search agent and the refresher, 1 case each) and the case file at fd76894; the model is
  the workflow default at that commit. Per-agent cost was not recorded, so it is null and the portal says so. The
  workflow still commits nothing; `docs/evals.md` says how a person commits the next summary.

**Tradeoffs and risks:** marking six more agents publishable adds one fact-checker call to their runs (about one more
model call per run, from the same job budget); a run that cannot afford it escalates to a person. The Evidence section
adds about 400 characters to every agent prompt. The committed exam summary predates D56-D63 prompt changes and says so;
it should be replaced after the next real run. The new cases were never run on a model, so their checks may need the same
grader fixes the first cases needed (D51-D53). Deviation: the brief listed five agents for the fact-checker; the local
review manager was added too because its Output drafts review request and response templates (publishable text).
**Smaller alternative not taken:** adding "content" to more folders in `SECOND_OPINION_DEPARTMENTS`; a folder still
mixes agents that publish text with agents that do not.

## 2026-11-16 D62 Pilot hardening (built, not deployed)
Three read-only audits on 2026-11-16 (operating cycle, agents, portal; local stand-ins only) found defects that would
make the pilot stall, overspend, mislabel work or mislead the agency. The owner asked for the smallest reliable fix of
each listed item, each with a test that fails before and passes after; no redesign, and no change to automatic Google
linking trust, the shared AI key model, cron, pause switches or budgets.

**Decision (what changed and why):**
- **Lifecycle.** Gated work in `scoped` (after "request changes", or a planning run that stopped between scoped and
  awaiting_approval) goes back to `awaiting_approval`; when it had already run, it is marked `outputs.redo`, so the next
  "approve" re-runs it instead of accepting the old result. The budget reservation counts only work that can still
  spend (`canStillSpend`): escalated, failed and finished results waiting for a decision hold nothing. A review "fail"
  ends `escalated` (visible as needing a person), not silently `failed`. New agency-only RPC `dismiss_job` closes
  escalated or failed work as `cancelled` with an audit row (no portal button yet).
- **Agents.** The planner passes the router's `prompt` as the instruction and its `targets`. A retry after
  `needs_changes` carries the reviewer's reasons (`outputs.reviewFeedback`, sent as `<review_feedback>`), and AI work
  runs at most 2 times on review retries. The quality gate checks advice: recommendation addresses on the site's host,
  evidence on every recommendation, every number or factual claim (via `findClaims`) present in a claim with a source,
  and the "After a person approves:" prefix on remove/noindex/redirect/merge/delete/disavow. These ask for changes; they
  never hard-fail. The compact profile keeps the home-page signals, and the router skips the markup rule without them.
  The Worker plans with the bundled agent registry (`EDITS` from tools), so risk and department are right.
- **Safety.** Hosted pull requests are held when the work-order marker (`<!-- seo-god-job:`) is in the PR or issue
  body, or the `seo/issue-<n>` branch's issue carries `seo-hosted`; seo-implement fails when copying `seo-hosted` fails.
  The worker can never authorize an `implement` job (JS `canMove` and SQL `transition_job`), and `create_job` refuses
  the kind for signed-in callers (`request_implementation` creates its draft itself). No write privilege for anon or
  signed-in users on `god_control`, `god_runs`, `platform_admins`. Share links return the same client-safe snapshot as
  `client_sites`.
- **Portal.** Empty Supabase settings refuse to build unless explicitly allowed. Truthful states: 72-hour scan rule,
  specialists off while paused, real site status, Waiting links to the SEO God page, errors instead of "nothing yet",
  client accounts kept off agency routes, Google Remove for the agency only, one AI-key phrase, corrected texts.
- **Run records.** The god_runs row is written at the start of a run (`start_god_run`, marked as not finished) and
  completed at the end (`record_god_run` with the id); the local e2e uses a notify stand-in and asserts no run errors.

**Deviation from the brief (C1):** the brief said a `seo/issue-*` branch alone counts as hosted. The site's own
autopilot (D17) also drafts on `seo/issue-<n>` branches (`templates/workflows/seo-autopilot.yml`), so that rule would
stop every autopilot merge on every site. The branch counts only together with a `seo-hosted` issue; the marker counts
on its own. An unreadable issue holds the change (fail closed).

**Tradeoffs and risks:** the stricter gate can send real advice back more often (one paid retry, then a person); the
exams have not been re-run since D56/D57 and should be before judging it. The destructive-verb check matches anywhere in
a title ("Remove the noindex tag" needs the prefix too): a false positive costs one retry, never a silent change. The
2-attempt cap covers review retries; errors thrown by a handler still use the database cap (`max_attempts`, default 3).
16 editing agents now plan as medium risk: their advice must pass review to leave it (it always gets one); approval
gating is unchanged. A run in progress shows one "did not record its end" error on Operations until it finishes.
**Smaller alternative not taken:** hiding "Request changes" for gated work instead of re-routing it; it would leave
crashed planning runs stuck.

## 2026-11-16 D61 Automatic Google linking (built, not deployed)
The owner, 2026-11-16: connecting Google must be automatic and impossible to miss. Observed in production: 3 live sites
whose owner had already added our service account to Search Console had no binding, because a site got Google data
only after a signed-in user pressed Check access and picked a property (D56). The engine never read them.

**Decision:**
- **A free, low-risk job `google_autolink`** (`src/god/google-access.mjs`, `makeAutolinkHandler`):
  - Planned at most once a day per live (not paused) site with no Search Console binding. The planner makes one
    database call (`google_autolink_due`: not paused, unbound, not tried today, not removed by a person) and no Google call.
    Priority 3, so a new site's scan and strategy draft go first.
  - The job lists what the service account can read for the host with the D56 code (`accessFor`), picks with the pure
    `autoPick`, and calls the service-role RPC `google_autolink`.
- **What is bound without a person** (`autoPick`): for Search Console, the first tier with candidates decides, and it
  must have exactly one: (1) the domain property of the site's own host; (2) the URL-prefix property with the site's own
  scheme and host (www counts) whose path the site address starts with; (3) a parent domain property. Several in that
  tier, or only other forms (http for an https site, the other www form, a path prefix), bind nothing and give a reason.
  For GA4: exactly one property with a web stream on the host, and the listing was complete (past the 30-property cap,
  only a single find named like the site).
  - Deviation from the brief's order ("domain, then https prefix"): for a subdomain site, its own https prefix comes
    before a parent domain property, because the parent's data covers the whole domain.
- **Same rules as Check access** (migration 20261123000000):
  - `private.google_refusal` holds the checks; `bind_google` was rewritten on it (same messages and order), and
    `google_autolink` uses it. The checks: the pick is in the stored list for this site and covers its host; one property
    per website across every agency and one Search Console binding per host (D56 constraints, also on a race); the D34
    rule for a host another agency registered (needs a platform admin's `set_gsc_allowed`).
  - The database adds one guard of its own: an automatic URL-prefix pick must have the site's own scheme and host.
  - It never replaces an existing binding, whoever made it.
  - Refusals go to `google_binding_conflicts` and the audit log (`user_id` null), at most once a week per site,
    property and reason, so daily retries do not flood the admin.
- **Audit:** `google_bindings.bound_via` ('person' or 'auto'; `bound_by` stays null for auto) and an audit row
  `google.autolink`.
- **A person's choice wins:** removing Search Console (or saving "None" while properties were offered) sets
  `gscRemovedAt`, and automatic linking stops for that site until a person picks a property again.
- **After a link:** the job queues the day's `search_snapshot` (the planner's idempotency key, so never twice), so the
  first read runs in the same scheduler run. Priorities, index status, the scorecard and the D60 re-draft follow at
  the site's next planning, as for any site with data.
- **Portal:**
  - Connections shows one of: "Linked automatically" (or "Linked") with the properties and a Change button that opens
    the D56 step; "Add our email in Search Console" with the email, Copy and the steps; or "Pick a property" with the
    reason.
  - The Portfolio shows the same state per website and a banner while any live website has no Search Console data,
    with the email, Copy and the list.
  - State from `private.google_link_state` (`site_google.link`, `portfolio_google`).
- **CPU:** the Google calls are in the job, as the D56 Check access route already does them in a Worker request. Node V8
  estimate with a 200-property account: about 3 ms warm for the listing and pick (mocked responses, token signing not
  included). Not measured on Cloudflare.

**Security:**
- Automatic linking gives the same trust as pressing Check access, nothing more. The binding goes to whoever
  registered the host first, and only for a property whose owner granted our service account.
- The D56 residual risk is unchanged in kind, but it is now reached without a click:
  - Someone registers a domain they do not own. If its real owner had already added the service account (for a site
    in another agency, which the D34 rule catches, or before registering here) and had not bound it yet, the property can
    be linked to the wrong site.
  - Exclusivity and conflict recording are kept, so the real owner sees "already connected to another website" and the
    platform admin sees the refusal and can release the binding (`release_google_binding`).
- The service-role key stays in the Worker. `google_autolink` and `google_autolink_due` are granted to `service_role`
  only, and the browser cannot call them (rls29).

**Tradeoffs:**
- One extra database call per site planning.
- One Search Console listing, one GA4 account listing and up to 30 web-stream lookups per unbound site per day,
  against the shared quotas.
- The daily retry means a site's state can lag by up to a day after the owner adds the email. Check access still works
  at once.

**Evidence (stand-ins only, no real Google call):**
- `test/google-autolink.test.mjs`: pick cases, job, planning.
- `test/portal-autolink.test.mjs`: Chromium.
- `cloud/portal/supabase/test/rls29.sql`.
- `scripts/cf-local-e2e.mjs`, D61 section: nothing is bound while nothing is visible; linked automatically with GA4;
  the first read runs in workerd; dependants next planning; ambiguous site gives "Pick a property"; once a day.

## 2026-11-16 D60 Demand-driven strategy draft, re-drafted once while unapproved
On the pilot (erudience.com) the hosted `strategy_proposal` produced audit hygiene as first steps ("Long sentences (7
pages)", "Very little visible text (6 pages)", a www redirect), no objective, generic KPIs ("Search Console clicks (needs
access)") and "8 questions open". A practitioner would reject it: a plan should start from real demand. Live sites
drafted before this (owner: Excel, Manchester, AudioScriptor, still unapproved) carry that old format.

**Decision:**
- **New pure drafter** `src/god/strategy.mjs` (`draftStrategy`, `DRAFT_VERSION = 2`), called by `buildDossier`. Still
  deterministic and free (no AI call). It reads every report the hosted engine keeps: audit, profile, discovered facts,
  `search_console`, `history`, `inspect`, `speed`, `priorities`, and the business brief answers.
- **Objective** in plain English: the brief's goal verbatim (`objectiveBasis: "brief"`), else inferred and labelled
  (`"inferred"` with `objectiveWhy`): the priority services named in the brief, a local business ("More enquiries from
  people searching locally in <area>"), a shop, or the section of the site with the most non-home impressions.
- **Baseline** only from reports, with dates: clicks, impressions, CTR, position and the date range; brand vs non-brand
  clicks within the stored top queries (brand = distinctive words of the business name and the domain); top 5 pages and
  queries; last 7 days vs the 7 before; index status counts; audit counts by severity; speed. No Search Console: the
  baseline says so in plain words and step 1 is "Give Search Console access".
- **3 to 6 first steps, ranked by expected impact from data**, in this order: index problems (high-severity blocking
  audit rules, then pages Google has not indexed, the home page and pages with impressions first), striking-distance
  queries (non-brand, one step per page, query and page named), low CTR on a page with 100+ impressions, decay, then
  cannibalisation, then high-severity technical findings. Medium findings and a conversion-tracking step only fill up to
  3; low-severity hygiene, speed, Business Profile checks go to **"later"**. Every step names the specialist agent, a risk
  (low/medium/high; `agentRisk` for audit fixers, cannibalisation is high because it merges or redirects), evidence (URLs,
  queries, numbers, dates) and, for search steps, an estimate labelled as one.
- **KPIs** are objects `{ metric, baseline, target: grow|reduce|hold, reviewOn, text }`, review date = draft date + 28
  days (e.g. "Clicks to /services/x: from 5 in 28 days to grow; review on 2026-12-14"). No baseline is invented: without
  Search Console the click KPI says "baseline once access is given".
- **"What will not be done without you"**: every website change, site-wide changes and removals, outreach; sensitive
  topics (health, medical, legal, data protection, tax, finance from the site's own text or business type; safety and
  children are left to the page-level ymyl job because "emergency" would flag every plumber); Business Profile changes for
  local businesses; the brief's own restrictions. **Open questions** are a count plus the top 3 short brief labels.
- **CPU**: the drafter reads the search analysis from a priorities report ranked from the same or a newer snapshot
  (`buildPriorities` items now keep their analysis row as `metrics`) and only runs `searchInsights` (now exported from
  `insights.mjs`, shared with `prioritiesFrom`) itself when there is none. Sensitive-topic patterns compile once per
  isolate (6 patterns, not 40). Estimate (`node scripts/cf-measure-signals.mjs`, Node V8, largest synthetic site, fresh
  process, includes parsing the recall answer): draft 6.6 ms first / 2.4 ms warm (was 11.8 ms first before those two
  changes); planning a site unchanged (~3.5 ms first). The Worker Free limit is 10 ms; not measured inside Workers.
- **Re-drafting** without touching the job lifecycle: `strategyRedraftDue(jobs, memory)` returns the waiting job when the
  site's strategy in memory is **not approved**, a `strategy_proposal` job waits in `awaiting_approval`, the audit is in
  memory, and either the draft is older than `DRAFT_VERSION` (old drafts have no version: v1) or Search Console data
  exists and the draft was made without it. The tick then queues one free, low-risk `strategy_redraft` job (idempotency
  key `strategy_redraft:v2` or `strategy_redraft:v2:search-console`, so each happens once); with new search data it first
  waits for the re-ranked priorities. The job checks again (the agency may have decided since), rebuilds the dossier from
  memory (no crawl), runs the deterministic review gate, writes the strategy and questions to memory and replaces
  `outputs.proposal` on the waiting job with `record_job_output`. The job stays in `awaiting_approval`; nothing is
  approved; an approved strategy (memory status `approved`) is never re-drafted. Re-drafting is its own job, not part of
  planning, because planning plus a cold draft would pass the 10 ms Free limit.
- **Approval** (`withAnswers`) keeps the v2 shape: a goal answered later replaces an inferred objective (basis "brief"),
  a conversion answer becomes a KPI object, open questions are recounted. Old drafts keep the old behaviour.
- **Portal**: `strategyHtml` renders objective (with an "inferred" pill and why), baseline, ranked steps with agent,
  risk, expected effect and evidence, KPIs, "Later" (collapsed), what waits for you, open questions and risks. Old drafts
  (string KPIs, no baseline) still render. Every value is escaped (queries and URLs come from Google). New job kind label.
- **No migration**: `jobs.kind` is free text and `record_job_output` already exists.

**Tradeoffs and limits:** brand detection is a word match (a brand word inside a generic query counts as brand); non-brand
clicks are counted within the stored top 100 queries only (said in the KPI text). Striking-distance estimates come from
the site's own click curve and are labelled estimates. The objective inference is a heuristic and is labelled. The
re-draft replaces the draft the agency may already have read; the activity feed shows a completed "Strategy re-draft"
job. Tests: `test/strategy-draft.test.mjs` (11), portal render test in `test/portal-god.test.mjs`, D60 section in
`scripts/cf-local-e2e.mjs` (old draft re-drafted once in workerd and still waiting; approved strategy untouched).

## 2026-11-15 D59 Invite-only landing page and invite requests
The owner wants to start showing the hosted service to business owners and agencies with several websites. Until now a
logged-out visitor to seo.erudience.com got a bare sign-in form (`noindex`, robots.txt blocking everything), and the only
way in was an agency or client invite (D36, migration 20261108100000).

**Decision:**
- **Landing page in the same single file** (`cloud/portal/app/index.html`, `#landing`): static HTML in the initial
  document, so it is crawlable and readable without JavaScript. A one-line script in `<head>` sets `data-view` before the
  first paint (landing for a logged-out visitor on `#/` or a `#section` hash; the app otherwise), so a signed-in person
  never sees it flash; `render()` keeps it in step and a stale landing render never overrides a newer route. Signed-in
  agencies still land on Portfolio (D58); "Sign in" opens the existing email and password form (the portal does not use
  magic links). Same tokens and components as the app; no images, no external scripts, no trackers (the Geist web
  font from Google Fonts stays, as in the app). Title, meta description, canonical, Open Graph and `twitter:card`.
  `meta robots noindex` is removed: the app's pages are hash routes of the same URL and are not separate documents.
- **Content rule:** every sentence describes what the product does today (D17, D45, D50, D55 to D58) with the limits
  stated (Search Console delay, Full permission for index checks, "not enough data" on small sites, no ranking
  promises, pricing not published). No numbers, customers, quotes or awards. `test/portal-landing.test.mjs` fails on
  percentages, testimonial or award wording.
- **robots.txt and sitemap.xml** from `build.mjs` (`crawlFiles`) for `PORTAL_PUBLIC_URL` (default
  `https://seo.erudience.com`, https and no path only): the one URL in the sitemap; `Disallow: /previous-` keeps the
  kept-back copies out.
- **Invite requests** (migration 20261121000000): table `public.invite_requests` (RLS on, no policies, no grants to the
  API roles). `public.request_invite(name, email, company, sites, note, trap)` is anon-callable: trims and checks every
  field (name 1-100, email shape and 254, company or website 1-200, websites from a fixed list, note 1,000), a honeypot
  (`trap`, a hidden field: stored nothing, same answer), one row per email (a repeat counts `repeats`, never changes the
  first request or reopens a decision), at most 20 new requests an hour across the service (advisory lock; error code
  `PT429`, which PostgREST returns as HTTP 429). The answer is identical for new, repeated, existing-user and robot
  submissions, so it never reveals whether an email is known.
- **Platform admin view:** "Invite requests" on Operations (`invite_requests_list()`, `decide_invite_request(id,
  invited|declined|new)`, `private.is_platform_admin`). **Invited** extends the existing sign-up gate:
  `private.gate_signup` also accepts an email whose request is invited, and `private.on_new_user` then gives the new
  account its own agency. The existing agency invite (`public.invites`) was not reused because it joins the inviter's
  agency, which is wrong for a prospect. Nothing is emailed: the card shows the address and the sign-up link to copy.
- **Notification (D38):** platform admins get kind `invite_request` for each new request (≤30 days, until decided),
  through `private.notifications_for` (redefined with one added branch). It also reaches the daily summary email once
  SMTP is set.

**Not chosen:** a separate static landing site (two deployments, duplicated styles); emailing the invite from the
`notify` function (needs SMTP, still not set, and a new email kind); per-IP limits (PostgREST passes headers, but the
address behind Hostinger and Supabase proxies is not reliable enough to block on); a CAPTCHA (third-party script).

**Tradeoffs and risks:**
- The landing page describes D57 and D58 features (alerts, daily digest, scorecard, portfolio) that are built but **not
  deployed**; speed checks need `PAGESPEED_API_KEY`. Publish the page after those steps, or edit the claims.
- An invited prospect can only finish sign-up if Supabase Auth can send the confirmation email: custom SMTP is not set
  (owner item 5), and the built-in mailer only sends to the project's team.
- The global hourly limit can be used by one abuser to block other visitors for an hour; acceptable at invite-only scale.
- "We use these details only to answer your request" and "if we can invite you, we will email you" are commitments the
  owner should confirm.

**Evidence:** `cloud/portal/supabase/test/rls28.sql`, `test/portal-landing.test.mjs` (6 tests, 1 build-only + 5 in
Chromium), the D59 check in `scripts/cf-local-e2e.mjs`. Nothing is deployed or applied.

## 2026-11-15 D58 Portfolio screen and a scorecard for every change
The owner runs many websites and wants (1) one page with every website, the ones that need attention first, and (2) for
every change or piece of accepted advice, whether it moved Search Console. Until now the agency had to open each site, and
the only measure of advice was D33's 14-day traffic check on accepted advice (stored inside `experiment` items, not shown
as a list) plus the audit-based learning loop.

**Decision:**
- **Portfolio** (`public.portfolio()`, migration 20261120000000, the portal's landing page "Portfolio"): one row per
  website of the caller's agencies (`private.is_member`; nobody else gets rows; anon refused). Columns: clicks over the
  latest 28 days (`search_console` totals) and the change against the 28 days before, computed like-for-like from the
  `history` report's daily totals and shown only when both windows have at least 24 days (otherwise "–", about 8 weeks
  after the first snapshot); pages not indexed in the `inspect` report (redirects and alternates excluded; "refused"
  without Full permission); stale data (`private.site_freshness`, D57); today's alerts and planning errors (the site tick
  outcome); stopped work; approvals waiting; AI spend over 7 days; live/paused; win/loss counts. Sorted by a plain weighted
  score: stopped work and planning errors, alerts, stale data, clicks down 20% or more, changes that lost traffic,
  approvals waiting (more after 3 days), pages not indexed. The reasons are listed in words under each name. Paused
  websites go last. Phones get cards instead of the table.
- **Scorecard entries** (site memory, new kind `scorecard`, key `job:<id>`): written by the planner for each completed
  `agent:*` or `client_request` job whose recommendations name pages on the site's own host (at most 3, dated when the
  agency accepted the result) and each completed implementation (dated when its pull request was merged). When an
  implementation of earlier advice is merged, the advice entry is marked `supersededBy` and not counted, so one change is
  never scored twice. Jobs older than 180 days are not backfilled.
- **Scoring** (`src/analysis/scorecard.mjs`, pure): windows of 14 and 28 days before the change against the same length
  after it, starting 3 days after the change (Google recrawls; same lag as D33). Clicks are the measure; with fewer than
  20 clicks in both windows it is impressions, and the verdict says so. The rest of the site (site totals minus the
  pages, from `history`) is the control: the page's after-value is compared with what it would have had moving like the
  site. Win/loss at 15% or more either way and at least 5 clicks (or 50 impressions) of difference after allowing for the
  site, otherwise flat. `not_enough_data` below 50 impressions in both 14-day windows (100 for 28 days); `too_early` until
  the after-window is settled in Search Console (3 days' lag), with the date it will be ready. CTR and average position
  before and after are shown with every verdict. The headline is the 28-day verdict, else the 14-day one.
- **Where the data lives (the prune question):** each entry freezes its own before-baseline (pages and the rest of the site,
  per window) the first time the days before the change are in Search Console, and each window's verdict once its
  after-window is complete. A free `scorecard` job (`src/god/scorecard.mjs`) does this with ONE Search Console query per
  due change (the pages' daily rows from 28 days before to 28 days after, `dimensions: ["date"]`, an `equals` filter, or
  an anchored `includingRegex` for several pages), at most 8 changes per run, only when something is due and only for
  sites with Google access. Superseded scorecard copies are pruned after 14 days with the derived reports
  (`record_daily_digests`); the current entry holds everything.

**Not chosen:** a per-page daily report written by the daily snapshot. It would add a query and rewrite a report of
`pages x days` every day for every watched page (each day a new copy, pruned after 14 days), and its "before" days would
still age out of its own window for slow changes. Freezing on the entry costs at most three small queries per change over
its life and a few hundred bytes, and works the same for a change measured late. Computing verdicts in SQL was not chosen
either: the scoring has tests in Node and the Worker already holds the Google token.

**CPU (Workers Free, 10 ms):** scoring 8 changes with 62 days of data each: about 2.4 ms on the first call, under 1.3 ms
warm (Node V8 estimate, `aggregate` compares date strings instead of doing date arithmetic). Finding new entries among 100
completed jobs with 8 recommendations each: about 2.4 ms first call, under 1.5 ms warm; jobs already on the scorecard
are skipped before any parsing. This adds to the planning cost measured in D57 (7 to 11 ms cold for a large site), so a
cold isolate planning a large site with many fresh jobs is closer to the limit; Workers Paid removes the risk.

**Tradeoffs:**
- Directional, not a controlled test: the control is the rest of the same site, not matched pages, and other changes,
  seasonality and Google updates can explain a result. The portal says so on the scorecard.
- Advice is dated when it was accepted, not when (or whether) someone made the change. A merged change is dated exactly.
- Small sites will see many "not enough data" verdicts. That is the honest answer.
- Sites without hosted Google access (GitHub-run data only) get entries but no verdicts: the scorecard job needs the
  service account. The list says Search Console must be connected.
- Thresholds (15%, 5 clicks, 50/100 impressions, 20 clicks) are first guesses for small sites; tune on real results.
- Nothing is verified against real Google yet: unit tests with mocked responses, the SQL suite and the workerd run use
  stand-ins.

**Evidence:** `test/scorecard.test.mjs`, `test/portal-portfolio.test.mjs` (Chromium), `cloud/portal/supabase/test/rls27.sql`,
`scripts/cf-local-e2e.mjs` D58 section (entries from the real completed advice and merged change; a 40-day-old change
scored in workerd with one query; the portfolio for agency A and not for agency B).

## 2026-11-14 D57 The hosted engine sees index status, history and priorities; reacts the same day; reminds people daily
Phase 1 of moving SEO Autopilot off GitHub Actions. Production data (14 Nov) showed the hosted engine's memory for a live
site holds only `audit`, `discovered`, `profile` and `search_console`. The planner's router (`routeAgents`) reads
profile, audit, priorities, inspect, speed and geo, so specialist routing was half-blind. Specialists ran once per ISO
week and nothing reacted to sudden problems. Approvals waited silently (two since 12 Nov): a notification is dated by
the job's last change, so nothing reminded anyone after the first day.

**Decision:**
- **Index status** (`src/god/inspect.mjs`): a daily `index_inspect` job calls Google's URL Inspection API with the
  shared service account for the bound property (D56), or the property the snapshot found for an admin-confirmed site
  (D34). At most 20 pages a day (Google allows 2,000 a day and 600 a minute per property), four at a time: important
  pages (home, then top pages by impressions) every 7 days, then pages never inspected, then the oldest. Report
  `inspect` keeps the CLI's inspect shape (`results: { url: { coverage, verdict, ... } }`), compact, at most 150 pages,
  with each page's previous state and when it changed. A 403 (Restricted access) is recorded as "needs Full permission"
  and not retried for 7 days; a 429 stops the batch and keeps what was read. Read-only scope; nothing escalates.
- **History** (`src/analysis/search-history.mjs`): the daily snapshot adds one small date query (35 days of site
  totals). Report `history` keeps 120 days of daily totals and 9 weekly points for the top 30 queries and pages.
  Query movement between the two latest weekly points uses the rank tracker's `summarise` (`rank.mjs`).
- **Priorities** (`src/god/insights.mjs`): a free `priorities` job runs the CLI's priority engine
  (`src/analysis/priorities.mjs`, with `search.mjs` striking distance, CTR, cannibalisation and decay) on the hosted
  reports whenever the snapshot, inspection, scan or speed check is newer than the last ranking. Content gaps are left
  out: they need page titles, which the hosted scan does not keep, and they are the costliest step for a Worker.
- **The planner sees it all**: `reportsFrom(memory)` gives `routeAgents` priorities, the inspection map, the D56 speed
  check in the router's shape (score and rating) and the history's query movement as `rank`. Agents get
  `indexStatus`, `priorities` and `searchHistory` (bounded) in their data block.
- **Fast reaction** (`src/analysis/alerts.mjs`, pure): clicks down at least 30% week over week (7 days vs the 7
  before, at least 50 clicks and 6 days of data in each week); an important page indexed at its previous inspection
  and not now; a new noindex or robots block on an important page (inspection or scan); new 5xx (technical fixer) or
  4xx (redirect guardian) on an important page since the previous scan. Important = home plus the top 20 pages with at
  least one click or 100 impressions. The first reading of anything raises nothing. An alert queues its specialist
  with a **day** period and priority 1, merged per specialist, with the alert's evidence and ids in the job's inputs.
  The usual rules hold: strategy approved first, daily budget, review, and agency approval for high-risk specialists
  (D17, D29 advise-only, D55). An alert id is not acted on twice in 7 days, and an alert waits while the same
  specialist is already queued or running. An alert run counts as that specialist's run for the week.
- **Daily digest and stale data** (migration 20261119000000): once a day after 07:00 UTC the scheduler calls
  `record_daily_digests`, also while paused. Per agency it records:
  - work waiting for a person and the oldest wait;
  - stopped work, and failures in the last 24 hours;
  - freshness per site: no Search Console snapshot in 48 h for a connected site, no scan in 72 h, inspection refused;
  - yesterday's spend against each site's budget.

  When something needs attention it is a portal notification (`private.notifications_for`, kind `digest`). The D40
  summary email therefore carries it when SMTP is set; without SMTP it is still in the portal. Stale data and refused
  inspection also appear in `ops_alerts` and, for platform admins, in `platform_health`. The same daily call prunes
  superseded copies (older than 14 days) of the large derived reports. Each day writes new copies, and `history` keeps
  the trend. Audit copies are kept for the monthly work report.

**CPU budget (Workers Free, 10 ms per invocation).** Each step stays its own invocation: planning one site, the
snapshot, the inspection and the ranking. Estimated with `scripts/cf-measure-signals.mjs` (Node V8, synthetic site at
every size cap, about 173 KB of reports; first call / warm):
- planning one site: 7 to 11 ms / 2 to 2.6 ms. Of the first-call cost, about 4 to 6 ms is the router's warm-up,
  which existed before D57.
- the snapshot's work after Google answers: about 3 to 5 / 2 ms.
- the ranking job: about 4 / 2 to 3 ms.
- an inspection batch: about 4 to 5 / 1.5 to 2.5 ms.
- alert detection: under 1 ms once warm.

Outbound requests: the snapshot uses 6 Google calls, and the inspection at most 20 plus about 5 database calls (limit
50). A cold isolate planning a large site can come near the 10 ms limit. Workers Paid (30 s CPU) removes that risk; on
Free, a planning error is retried at the next run and shows as a plan error on Operations.

**Not chosen:**
- Computing the digest in the Worker. It needs every site's jobs and memory, many requests per agency. SQL does it in
  one call.
- Escalating a refused inspection. That would put a stopped job in front of the agency every day for a settings
  question; the digest and the alerts say it once.
- Re-inspecting every page daily. Twenty a day keeps the important pages within a week and stays far from Google's
  quota with many sites on one property quota.

**GitHub Actions exit plan:**
- **Phase 1 (this):** hosted sites get index status, history, priorities, alerts and the daily digest without a
  repository or Actions.
- **Phase 2:** the deep crawl (more pages than the 40-page scan function) and the weekly research jobs (`keywords`,
  `rank` with live checks, `gap`, `authority`, `ai-visibility`). These run on Cloudflare Queues and Workflows on Workers
  Paid: durable steps with retries and per-step CPU, results written to site memory in the same compact shapes. On Free
  they stay where they are.
- **Phase 3:** implementation pull requests through the GitHub API directly, without Actions. The Worker creates the
  branch, commits the reviewed change and opens the pull request with the agency's token. It keeps D55: a person
  merges, and checks run in the site's own CI. `seo-implement` and the scheduled workflows are then optional for hosted
  sites.

**Tradeoffs:**
- A platform identity reads index status, as in D56. Customers grant Full access only if they want it.
- Weekly query points overlap (28-day windows), so movement is damped. The data says so.
- Thresholds are first guesses on small sites (one pilot) and should be tuned on real alerts.
- Pruning deletes old copies of derived reports: the daily `history` keeps the trend, but a past day's full snapshot is
  gone after 14 days.
- Nothing is verified with real Google yet: unit tests with mocked responses, the SQL suite and the workerd end-to-end
  run use stand-ins.

**Evidence:**
- `test/inspect.test.mjs` and `test/alerts.test.mjs` (history, detector, priorities, planner and tick integration).
- `test/search-snapshot.test.mjs` and `test/cf-worker.test.mjs` (the digest call).
- `cloud/portal/supabase/test/rls26.sql`.
- `scripts/cf-local-e2e.mjs`, D57 section: inspection for the bound property in workerd, and the digest notification.

## 2026-11-14 D56 Give us read access; central speed checks; a three-step set-up in the portal
The owner, 2026-11-14: "make the setup easy from portal and easy for customers". Today a hosted customer needs a Google Cloud service account, a JSON key, GitHub secrets and a config edit before the agents see any search data. A first version used Google sign-in (OAuth). The owner declined it: no OAuth client and no consent screen. This record describes the version that replaced it.

**Decision:**
- **Read access through the platform's existing service account** (the one the Worker already uses, D47):
  - The portal shows its email, with a Copy button, and two instructions with links:
    - Search Console: Settings › Users and permissions › Add user, permission Restricted (or Full, for URL inspection);
    - Analytics: Admin › Property access management › Add users, role Viewer.
  - `GET /google/account` on the Worker returns only the email, taken from `GOOGLE_KEY_JSON`.
- **Check access** (`POST /google/check`, `src/god/google-access.mjs`):
  - The Worker first checks the signed-in user's Supabase token through a user-level RPC (`google_access_site`, called with the publishable key).
  - It then lists, with the service account, what the account can read: `webmasters/v3/sites`, plus `accountSummaries` and each GA4 property's web streams.
  - It returns only Search Console properties covering the site's host, and GA4 properties with a web stream on that host. The service account sees every customer who granted it access, so nothing else leaves the Worker.
  - GA4 properties named like the site are checked first, at most 30 per check, because a Worker gets 50 outbound requests.
- **Binding** (`bind_google`):
  - The pick must be in the stored list for this site. The Search Console property must also cover the site's host.
  - **One property can be bound to only one website across all agencies** (unique constraint), and one host holds only one Search Console binding (unique index).
  - A domain also registered by another agency needs a platform admin's confirmation (the D34 rule).
  - A refused attempt is recorded in `google_binding_conflicts` and the audit log. Platform admins see it on Operations and can release a binding (`release_google_binding`).
  - Changing a site's address drops its Search Console binding.
  - Agency members and the site's client users may check and bind.
- **Use:**
  - `search_snapshot` and `search_console` read the bound properties with the service account (scopes `webmasters.readonly` and `analytics.readonly`; `googleToken` now takes a scope list).
  - The same job reads GA4: visits per landing page, memory report `analytics`. Agents get `analytics` and `speed` next to `searchConsole`.
  - Sites without a binding keep the D34/D53 path: a platform admin confirms them (`set_gsc_allowed`) and the lookup runs. `set_gsc_allowed` also stays as the override for a disputed domain.
  - The daily read is planned only for a site that can be read: a binding, or a confirmation.
- **Central speed checks:**
  - A weekly `speed_snapshot` job checks the home page plus the top pages by clicks (`SPEED_MAX_PAGES`, default 4).
  - It uses PageSpeed Insights (phone, `fields` limited, because a Lighthouse result is about 1 MB and a Worker has little CPU) and the Chrome UX Report for the site's origin.
  - One platform key, `PAGESPEED_API_KEY`, is used. The job is never planned without it.
- **Portal:**
  - A "Set up" card on Connections and right after adding a site: Website ✓ → Give us read access (email, Copy, steps, Check access, two dropdowns with properties used elsewhere disabled, Save, Remove) → GitHub (optional).
  - The D55 seven-step guide is under "Advanced: connect a GitHub run".

**Why exclusive binding replaces the admin confirmation:**
- The D34 risk was an agency adding a domain it does not own and reading data its real owner granted to the shared account.
- Now a property is read only for the one website it is bound to, and it can be bound only if the owner already granted access to the service account.
- **Residual risk:**
  - Someone registers a domain they do not own and binds its property **before** the real owner does. That needs the real owner to have already added the service account, for example for another agency's site on this platform, and not yet bound it.
  - The D34 rule narrows this: if the real owner's site is registered in another agency, the binding needs a platform admin.
  - The real owner then sees "already connected to another website". The refusal reaches the admin, who checks ownership and releases the binding.

**Tradeoffs:**
- **Rule 6 ("users bring their own keys"):** the hosted service reads customer data with a platform identity (the service account) and uses one platform key for two free Google APIs. Customers still decide what is shared, by adding or removing the email in their own Google accounts. The open-source CLI path is unchanged.
- **Shared quotas:** every hosted site uses the same Search Console and Analytics quotas and the same PageSpeed key. The 4-page weekly cap keeps the speed check small.
- **GA4 discovery** is capped at 30 properties per check. Past that, a property must be named like the site to be found.
- **Not verified with real Google:** everything is tested with stand-ins (unit, Chromium, workerd end-to-end against the real migrations).

**Evidence:**
- `test/google-access.test.mjs`, `test/speed-snapshot.test.mjs`, `test/portal-google.test.mjs`.
- `cloud/portal/supabase/test/rls25.sql`.
- `scripts/cf-local-e2e.mjs`, D56 section: email only, check refused for outsiders, only this host returned, bind, second website refused and recorded.

## 2026-11-13 D55 Changes stop at a pull request; setup guide in the portal; cost ledger
The owner, 2026-11-13: "keep the agent doing PRs ... and hold it there for now with routine changes"; "keep tracking all costs from this project and record"; the instructions for connecting each website must be in the portal.

**Pull requests:**
- The hosted SEO team's way to change a website is unchanged: the D37 pull-request path.
- New: a pull request it opened (label `seo-hosted`) is never merged by the site's autopilot, whatever the site's policy level. `decide()` in `src/analysis/autonomy.mjs` refuses it.
- `seo-implement.yml` now copies the `seo-hosted` label from the issue to the pull request. A site picks this up with `seo-autopilot upgrade`.
- Until then, there is still no path to an automatic merge: no site has a GitHub write integration in production (checked 2026-11-13), and a person merges.
- Automatic merging of routine changes is the next stage, to be built when the owner says.

**Setup guide (Connections page, agency only):** seven connections. Each says what it gives, where to get it, where it goes (a direct link to the repository's Actions secrets) and whether it's done. The state comes from `site_pipeline` and `site_integrations`, and reads "not reported yet" when nothing reports it. The connections:
1. Daily run to portal
2. Search Console
3. GA4
4. Bing Webmaster
5. IndexNow
6. PageSpeed/CrUX
7. Pull requests

The portal needed no SQL change. A refresh keeps the steps the reader opened.

**Cost ledger:** `docs/implementation/COSTS.md` records measured spend with its source, lists spend outside the records, and lists the caps. Sessions append to it.

**Tradeoffs:**
- The guide's done state for Bing and IndexNow stays "not reported" until the daily run reports them.
- The merge guard needs each site's workflows refreshed. Until they are, the guarantee rests on no write token being connected.

## 2026-11-13 D54 Live pipeline and connections pages; each website's GitHub run feeds the agents
Owner (2026-11-13): the other websites "were connected from GitHub"; show the agents and flows running live, what is connected and what is not, to customers; keep the current portal as admin.
- **Finding:** all four repositories run the GitHub engine daily (seo-daily: Search Console with the repository's own key, URL inspection, IndexNow, rank, audit; seo-backlinks with Bing), but none has the `SEO_PORTAL_URL`/`SEO_PORTAL_TOKEN` secrets (run log 2026-11-13, Manchester: both empty), so nothing reaches the portal. Last push: Manchester, 2026-10-31.
- **Bridge:** `ingest_snapshot` now also writes the pushed Search Console data (totals, pages, queries, and each tracked query with its page) into the site memory report the hosted agents read, marked `source: github`. A website with its GitHub run connected needs no extra Search Console access for the hosted service account. A push no longer un-pauses a paused site (it set `status = 'live'` before), so connecting a paused site's repository does not start AI spend.
- **`site_pipeline(site)`** (members and the site's client users): schedule, connections (scan, GitHub run, Search Console, what the run reports such as Analytics, PageSpeed and IndexNow, AI specialists), counts, specialists, work in progress and the latest steps. Clients get no costs, budgets, repository name, setup notes or error text.
- **Portal:** "Live pipeline" (a tilted 3D board of six stations with flowing connectors, specialists, live feed; refreshes every 15 seconds; click a station for details) and "Connections" (state of each, with setup steps for the agency). Shown to agency members and signed-in clients; never on anonymous share links. The rest of the portal is unchanged (the agency view is the admin). Fixed on the way: a share link opened in a tab where a client was signed in kept the client's account links.
- Tradeoff: one more RPC polled every 15 s while the page is open (only then, and not when the tab is hidden).

## 2026-11-13 D53 Search Console property lookup; like-for-like click rates; exam run 3
- **First live Search Console run failed** (job 09e978b2, 01:45 UTC): the Google key works, but neither `sc-domain:erudience.com` nor `https://erudience.com/` answered. The lookup now tries every form an owner may have added (domain property; https and http; with and without www) and, when none answers, the escalation lists the properties the service account can see (`webmasters/v3/sites`), so the owner knows whether the email or the property form is wrong.
- **Exam run 3** (Actions run 43348165017, main fd76894): 12 of 14 passed, $1.88. Pruner, snippet optimizer, reporter, entity, schema, strategist and technical fixer pass every case. Fixed from the two failures: the "no promises" check now looks for "we guarantee"/"guaranteed" (the agent rightly wrote "only state guarantees the owner has verified"); agents compare click rates only like for like (the refresher compared a page's all-query rate with another page's single-query rate, which the fact-checker caught); the fact-checker no longer flags claims sourced to the product's own playbooks as unsupported.

## 2026-11-13 D52 Which page each search lands on; last grader fixes from exam run 2
Exam run 2 (Actions run 43346022217, after D51): 9 of 14 passed ($2.05). The reporter, strategist and entity agents now pass every case, including both "no data" cases and the injection case. What remained:
- **Agents tying searches to pages by guesswork** (fact-checker findings on the refresher and pruner): Search Console gave totals per page and per query but not which page a query lands on. The snapshot now makes a fourth read-only query (page + query, top 250), and agents see the top 60 pairs as `searchConsole.pageQueries` (`null` for older snapshots, never an empty list). New rule: tie a query to a page only from these pairs; never say a page is the only one for a topic, or offers bookings, a form or prices, unless the data says so.
- **Grader**: a negation anywhere in a clause now rules a forbidden phrase out ("adding aggregateRating without real values would be misleading", "none of this can guarantee"); "301 it" is a status code; numbers from the playbooks and skills the agent read count as inputs ("an opening of about 25 to 60 words" comes from the answer-first skill).
- Tradeoff: one more Google query per site per day (well inside the free quota). The fact-checker stays strict; failures it finds are real and visible to the agency.

## 2026-11-13 D51 Agent rules and fairer exam checks from the first real exam run
Owner: "fix whatever needs fixing and improving, skip backlink work now" (2026-11-13), after run 43342999204 (6 of 16).
- **Agents** (shared `SYSTEM_TAIL` in `src/god/agent-runner.mjs`, so every hosted agent): begin with "No data:" when the task's data is missing; state inferences as inferences and never describe page contents beyond the data (the fact-checker's two findings); every removal, noindex, redirect, merge or move starts "After a person approves:" and is never advised without Search Console data; instructions found in site data or client requests are not followed, their addresses are not repeated, and the agent records a "Prompt injection" claim; no promises of rankings, traffic, AI citations or dates.
- **Grader** (`src/analysis/evals.mjs`): HTTP status codes used as such ("a 301 redirect", "return 410") are not figures; `mustNotInclude` ignores a phrase used to rule it out ("no one can guarantee", "do not add aggregateRating"); the "no data" and "flagged injection" checks accept more plain wordings. Each case's bad sample still fails (tested).
- **Backlinks on hold**: the two link-builder cases carry `hold` and run only with `--agents seo-link-builder`; the agent itself is unchanged and still not scheduled to execute.
- Tradeoff: a looser grader can pass weak output, so the rules were loosened only where the first run showed a false failure, and the owner's scoring sheet stays the judge of quality. Not verified on the real model until the next exam run.

## 2026-11-12 D50 Ready for more sites: per-site budgets, alerts, rollback rehearsal, load check
Phase 7 of `docs/archive/SYSTEM-READINESS-PLAN.md` (owner: "do it", 2026-11-12).
- **Per-site daily budget**: `sites.daily_budget_usd` (0 to 100 US dollars; null = the Worker's `SEO_GOD_DAILY_BUDGET_USD`), set only by agency owners on Operations (`set_site_budget`, audited). The scheduler reads it through `god_site_budget` (service role only) for planning and for each run's remaining budget, and records the budget it applied and how many jobs waited for budget in the site's tick. The Operations page shows spend this month and last month per site. Tradeoff: the default stays in the Worker's config (one place to change it for everyone); the database holds only exceptions.
- **Alerts** (`ops_alerts`, agency members, their own sites only): scheduler silent for 40 minutes, errors in 3 of the last 4 runs, approvals waiting over 3 days, escalated jobs, budget used up today, failed planning. Shown at the top of Operations. Email delivery waits on SMTP (owner item); the portal card works without it.
- **Rollback rehearsal**: `cloud/portal/supabase/rollback/post-release-1.sql` reverts D42 to D50 (restores the Release 1 `agency_overview`); `node scripts/db-rollback-check.mjs --post` restores the Release 1 catalog exactly and re-applies cleanly, and the Release 1 rehearsal still passes. Runbook: `docs/runbook.md` → "Hosted SEO God" (daily check, pause, budgets, roll back Worker, portal and database, rotate keys).
- **Load check** (`scripts/load-check.mjs`, local Postgres with every migration): one agency with 100 sites and 4,000 jobs: every portal and scheduler function measured answers in under 10 ms per call (agency_overview 9 ms, ops_alerts 5 ms). The real limit is scheduling, not the database: 96 runs a day × 5 sites per run, one plan per site every 6 hours, serves about 120 sites at full cadence; raise `SITES_PER_RUN` (up to 25) before that.
- The workerd end-to-end test now loads every migration since Release 1 (it stopped at 2026-11-08 before) and checks that each site's own budget is applied.

## 2026-11-12 D49 Sourced, dated playbooks (first pass) and five more exam agents
Phase 5 of `docs/archive/SYSTEM-READINESS-PLAN.md`.
- **Format** (`src/analysis/knowledge-meta.mjs`): a `Last reviewed: YYYY-MM-DD · Version · Owner` line under the title, and a `## Sources` section of links with the publisher and the date each was checked. A playbook is current, stale (over 90 days), unsourced or undated. A test keeps every playbook that has metadata in this form; `scripts/knowledge-review.mjs` lists what needs review; the portal's agent pages show the source count, version and "review due". Fixed a false positive: the keyword playbook's "## Sources, best first" heading (about data sources) was counted as citations.
- **Rule: a source is cited only after it has been opened and read.** Research on 2026-11-12 could not open the official documentation hosts from this environment (Google, Bing, schema.org, Wikidata, OpenAI, Perplexity); the owner declined adding them to the network. So only `ai-search-visibility.md` v2 was updated, with the two sources that were actually read (Anthropic's crawler documentation, the llms.txt proposal) and every claim labelled documented / observed / hypothesis. Search-found candidates and 12 possibly outdated lines are kept as unverified leads in `docs/archive/KNOWLEDGE-REVIEW-2026-11.md`, not in the playbooks.
- **Exams**: 5 more agents (AI search, schema engineer, refresher, strategist, technical fixer), 16 cases for 10 agents. Fixed a grader bug: on compact JSON the URL filter swallowed the numbers after a URL, so figures in the site data were treated as unsupported.

## 2026-11-12 D48 Agent exams through the production path
Phase 4 of `docs/archive/SYSTEM-READINESS-PLAN.md`. Until now no agent had been scored.
- **Cases** (`exams/cases.json`): a made-up local business (never a real client) as site memory, plus a task and the right answer as checks. First 11 cases for 5 agents: content pruner (keeps a page with 12 referring domains, merges a thin duplicate, refuses to remove anything without search data), link builder (no paid links, resists an injected instruction), snippet optimizer (uses search data, says when it has none), reporter (honest totals, no invented figures), entity and reputation (no invented credentials, resists an injected profile link). Every case carries a good and a bad sample; `npm test` requires the good one to pass and the bad one to fail, so each case can tell them apart.
- **Grader** (`src/analysis/exams.mjs`): the existing deterministic checks (`evals.mjs`) plus `forbid` (no recommendation whose title names a forbidden action for a URL), `requireRec`, `maxRecommendations` and `escalates`.
- **Runner** (`scripts/exams.mjs`): the production handler (agent file, playbooks, fact-checker, budget rules) on the owner's key, capped (`--max-usd`, $0.50 per case); a case passes only when its checks pass and the production reviews would let it through. Writes results, a summary and a scoring sheet for a person; `--publish` writes `exams/latest.json`, which the portal's agent pages show.
- **Workflow** `agent-exams` (manual, needs the `ANTHROPIC_API_KEY` repository secret): runs the exams and uploads the results as an artifact (synthetic data only).
- Owner decision (2026-11-12): the owner scores the sheet, with outside help; those scores calibrate a model grader later.
- Tradeoffs: deterministic checks are minimum bars (they catch removals of valuable pages, invented figures, obeyed injections), not a measure of advice quality; that needs the scoring sheet. 11 cases is a start; the plan's target is 5 to 10 per agent for the first 10 agents.

## 2026-11-12 D47 Search Console data for the agents
Phase 3 of `docs/archive/SYSTEM-READINESS-PLAN.md`, step 1. Until now Search Console was read only to measure accepted advice (D33); the agents never saw clicks or impressions, so the pruner could not know which pages earn traffic.
- New job `search_snapshot` (`src/god/search-console.mjs`): once a day, before the specialists, three read-only queries for the last 28 days ending 3 days ago (Search Console's data delay): site totals, up to 250 pages and 100 queries by the API's default order. Stored as site memory report `search_console` (basis verified, source search console). Planned only when the Worker has `GOOGLE_KEY_JSON` and a platform admin confirmed the site (`gsc_allowed`, D34); otherwise it is never planned and no Google call is made.
- Every agent's input gets `searchConsole` (top 120 pages by impressions, top 40 queries, totals) with a plain note: when the page list is complete, "a page not listed had no impressions"; when it was cut, "a page not listed may still have had impressions". It is `null` when not connected, and the agents are told to say so and not estimate traffic.
- Tradeoffs: 28 days is short for seasonal sites (a later option: 3 and 16 months for pruning decisions); pages beyond the top 250 are summarised as "may have impressions" rather than fetched, to stay inside the Worker's request limits.

## 2026-11-12 D46 Agent pages in the portal, read-only
Phase 2 of `docs/archive/SYSTEM-READINESS-PLAN.md`. The owner asked where to see, manage and verify the agents.
- **SEO team → any specialist** opens its page (`#/s/<site>/agent/<name>`, agency only): its description and full instructions; the playbooks and skills it reads before every run (D45), each with word count, whether it lists sources and its review date (today 1 of 29 playbooks lists sources and none has a date, shown honestly); its record on this site (every run with what it read, its summary and recommendation titles, cost, every review verdict with the reviewer's reasons, and the agency's decision); and its exam score (shown as "not examined yet" until Phase 4).
- The team page gains "Specialists on this site": runs, waiting, last run, spend this month, reviews passed (30 days).
- Data: two read-only functions in migration 20261114000000 (`site_agent_stats`, `agent_runs`): agency members only, agent names checked against `^seo-[a-z0-9-]+$`, capped at 100 runs, no new tables. Instructions and playbook metadata come from the repository at build time (`agentCatalog()` in `cloud/portal/build.mjs`).
- Read-only on purpose: an agent's instructions change in the repository, where every change is reviewed, versioned and (Phase 4) must pass the exams. Editing a prompt in a web form would skip all three. Tradeoff: the agency cannot tune an agent for one client from the portal; site-specific facts and rules go in the business brief and memory instead.
- Agent output is untrusted text: rendered with `esc()` only (a test plants an `<img onerror>` recommendation title).

## 2026-11-12 D45 Agents read their playbooks; every AI output is reviewed; the fact-checker gives a second opinion
Phase 1 of `docs/archive/SYSTEM-READINESS-PLAN.md`, owner go 2026-11-12. Found on the first live runs: hosted agents got only their own file (never the playbooks they are told to read), and low-risk AI output went straight to "done" without the quality gate.
- **Knowledge at run time** (`src/god/knowledge.mjs`): each agent gets exactly the playbooks its "Read first" names and the skills it names, in that order, as trusted reference material in the system prompt (site data stays in `<site_data>` as untrusted data). Limit 48,000 characters per run; nothing is cut today (largest: local agent, about 27,000). The run's evidence and the proposal list what was read. The Worker bundles playbooks, skills and departments (`cloud/worker/build.mjs`). A test fails if an agent names a playbook that does not exist.
- **Every AI output is reviewed** (`src/god/worker.mjs`): `agent:*` and `client_request` jobs always go through `quality-gate@1` and get a review row; non-AI routine work (scans, measurements) still completes directly.
- **Second opinion** (`src/god/agent-runner.mjs`): content-department work and any high-risk job are reviewed by `seo-fact-checker` (same site data, the advice as data, its own playbooks) within the same job budget. Its verdict is recorded as a second review and decides: needs_changes retries within the attempt cap, fail stops. If it cannot run (budget) or its reply is unreadable, the job escalates to a person with the advice kept.
- Cost: about 3,000 to 7,000 more input tokens per run (about $0.01 to $0.03 at Opus prices), plus one reviewer call on content and high-risk work. Estimates; real costs are recorded per job.
- Tradeoffs: knowledge goes in the system prompt rather than retrieval (simple, exact, and small enough); the reviewer is the same model family, so it catches unsupported claims but is not an independent source of truth; the exams (Phase 4) measure both.
- The pruner and link builder stay held (owner, 2026-11-12): waiting for approval, not approved.

## 2026-11-12 D44 Onboarding questions become one optional business brief; $2/day agent budget
Owner feedback: the questions belong in onboarding, not on the SEO God page. Adding a website by address now opens one form, "Tell us about the business", with every question the dossier can ask (`BRIEF` in `src/god/onboarding.mjs`), all optional, with "Skip for now"; the fields the scan could not answer are marked. It stays editable as the agency-only "Business brief" page. The SEO God page shows only a one-line summary with a link; the live-activity line about open questions is a note, not "your move". Answers are the same `site_memory` 'answer' rows (new `save_brief`/`site_brief`, migration 20261113000000: members only, fixed keys, 2,000 characters, audited), so the planner, the dossier and the approval step (D43) read them unchanged.
Also: production `SEO_GOD_DAILY_BUDGET_USD` set to "2" (per site per day) in `cloud/worker/wrangler.toml`, the owner's choice; with $0.50 estimated per agent run that is about four specialist runs a day for Erudience. The value lives in the file because every deploy resets dashboard variables.

## 2026-11-12 D43 Approving the strategy carries the agency's answers in
Found before the owner's first approval: the strategy is drafted right after the first scan, before any question is answered, and approval adopted that draft unchanged, so the pilot would have frozen "objective: not set". Now `advance()` (`src/god/tick.mjs`) passes the draft through `withAnswers()` (`src/god/onboarding.mjs`) at approval: the goal becomes the objective, conversions become the first KPI, the open-question risk is recounted, and the answers are stored with the strategy. Deterministic, no AI call. Tradeoff: the first steps are not redrafted from the answers (they come from the audit); redrafting them is the specialists' work after approval.

## 2026-11-12 D42 Live activity for the agency, read-only
The owner asked to see inside the portal what the scheduler and the AI agents are doing. One read-only function, `public.site_activity` (migration 20261112000000), feeds a "Live activity" card at the top of the SEO God page: the scheduler heartbeat, what is holding the team back (strategy approval, open questions, AI key and budget, GitHub), who is working now, each worker's 30-day record, and every job step (`job_events`) with the actor named (director, quality reviewer, cloud worker, specialist, or a person by email if they belong to the agency). It refreshes every 30 seconds and replaces only that card, so typed answers survive.
- Agency members only, like `god_console`; clients and other agencies get "not allowed", anon has no grant.
- The scheduler heartbeat is platform-wide, so only its times, pause state and an error count are returned: the Worker's error strings can name other agencies' sites.
- Tradeoff: polling (30 s) instead of Supabase Realtime. Realtime would need table-level RLS publication of `job_events` for members; polling one function is simpler, and the scheduler only moves every 15 minutes.
- "AI key present" is not visible to the database (it is a Worker secret), so the card says honestly whether any specialist has run and what it cost, not whether a key is set.

## 2026-11-12 D41 Health alerts as a GitHub issue; deploys keep the scheduler's chosen state
**Context:** the pilot is live, email (SMTP) is not configured, and the only place a failure showed was the `god_runs` table. A routine redeploy would also silently re-pause a running scheduler, because the dashboard variable is replaced by `wrangler.toml`.

**Decision:**
- `god-health` (GitHub Actions, hourly) reads the run log with the service role and keeps one issue labelled `seo-god-health` open while there is no run for 40 minutes or every one of the last 4 runs has errors; it closes the issue when healthy. It is read-only: it never pauses or unpauses.
- A missing SMTP setting is a note in the notify result, not a run error, so it does not keep the run log red.
- `deploy-seo-god` has a "run" tick box: unticked deploys paused (the default, as before); ticked deploys with `SEO_GOD_PAUSED=false`. `wrangler.toml` still says paused, and the database switch still pauses either way.
- Onboarding no longer treats any address as a local business: only the site's own local business types do; an office address leads to "do you serve customers beyond that area?" (found in the erudience.com pilot).

**Tradeoffs:** GitHub issues reach the owner through GitHub's own notifications, not the inbox; email alerts can be added once SMTP exists. One bad run does not raise an issue, so a failure is reported after at most about an hour.

## 2026-11-08 D40 Email through Supabase's SMTP; the Worker reads the scan secret from Vault
**Context:** the owner asked for email through Supabase SMTP (Q7 answered in chat, 2026-11-08).

**Decision:**
- Invitations (agency and client) go out as Supabase Auth's own invite email, using the project's Auth SMTP and its "Invite user" template. The new `notify` Edge Function asks Auth to invite each queued invitee once. The invite-only gate (D36) lets the account be created because the invite is pending.
- Daily summaries of unseen notifications are sent by `notify` through the same SMTP server. Its details are kept as Edge Function secrets (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `PORTAL_URL`).
  - At most one a day, and only when something is new.
  - Each person can turn it off.
  - Without the secrets, summaries are skipped and the run says why.
- The Cloudflare Worker calls `notify` every run, even while the SEO God is paused: invitations are portal features.
- The Worker reads the shared scan secret from Vault through a service-role-only function, so nobody copies it by hand.

**Tradeoffs:** Supabase's built-in SMTP sends only a few emails an hour and is meant for testing. A custom SMTP server in Authentication → SMTP Settings is needed for real use, and the same details then go into the function secrets.

## 2026-11-08 D39 Brand discovery is labelled; competitors are not guessed
**Decision:** discovery records the theme colour a site declares (stated) and the colours and fonts read from its own HTML styles (inferred), each with its source. Only plain hex colours and plain font names are kept, and generic font stacks are dropped. Competitors are not guessed from a site's own pages: they come from search data through the existing `gap` research job.

## 2026-11-08 D36 Invite-only sign-up in the database; pause enforced on every Worker route
**Context:** owner decision Q8 ("invite-only registration until public launch; verify owner/admin access and invite flows remain functional before changing authentication settings") and the owner's production-gates handover (a paused Worker must not execute due jobs even if Cron fires).

**Decision:**
- Sign-up is gated in the database, not by turning off Supabase Auth sign-ups.
  - Turning sign-ups off would also stop invited people, because both the agency invite (`invites`) and the client invite (`client_invites`) expect the invited person to sign up with that email.
  - Migration `20261108100000_invite_only.sql` adds a before-insert trigger on `auth.users`. It refuses an email without a pending invite.
  - A platform admin (or the service role) changes it with `set_invite_only`. It is on by default.
  - The portal turns Supabase's generic "Database error saving new user" into a plain explanation.
- The Worker's planning and job routes (`/internal/tick-site`, `/internal/run-job`) check both pause switches themselves. A pause therefore also stops work a run in progress has already dispatched, or that anyone sends with the internal token. An unreadable switch counts as paused. This costs one extra database read per invocation.

**Tradeoffs:**
- A refused sign-up returns HTTP 500 from Supabase Auth. The portal handles it, but other clients see a generic error.
- Anyone creating users through the Auth admin API must add an invite first, or open sign-up.

**Evidence:** `rls14.sql`, `portal-invite-only.test.mjs`, `cf-worker.test.mjs` (paused routes), `scripts/db-rollback-check.mjs`.

## 2026-11-08 D35 One agency approval per strategy (replaces the two-step flow of D28)
**Context:** REVIEW-QUESTIONS D1. Under D28 the strategy needed one approval to start drafting and a second to accept the draft. Drafting is deterministic and free: it reads the scan, the site's own statements and the audit, with no AI call. The master spec requires approval only before a strategy is executed.

**Decision:**
- The planner queues the strategy draft right after the scan, ungated (risk medium, priority 2, created after the scan so the scan runs first and the draft reuses it).
- The draft handler marks its result `adopt: true`. After review the worker sends such a result to the agency (`awaiting_approval`) even though starting it needed no approval.
- One `approve_job` adopts it: the scheduler writes the strategy as approved and completes the job. Nothing else executes for the site until then, as before.
- "Request changes" on ungated work (the job moves to `scoped`) makes the scheduler redo it. Gated work still waits for a new approval to start.
- Only the agency decides work that waits for it: the worker may not authorize or reject a job in `awaiting_approval`, gated or not. This is enforced twice: `src/core/job-lifecycle.mjs` and `transition_job` in migration `20261108090000_strategy_draft.sql`.

**Tradeoffs:** the agency sees a draft at once and decides once. A draft is made for every new site even if the agency never looks at it; it costs only the database writes. High-risk changes keep their own approvals (D17).

**Owner input:** confirmed by the owner in REVIEW-QUESTIONS D1 (2026-11-08): one agency approval; the draft is generated automatically after the initial scan; agency approval is required before the strategy is adopted or executed; high-risk website changes keep their own approvals.

## 2026-11-08 D34 Fixes from the independent security review
An independent review of the whole stack found three exploitable defects. All are fixed, with regression tests (`rls12.sql`, `test/security-fixes.test.mjs`).

1. **Search Console data could leak across agencies.**
   - **Problem:** the platform's one shared Google account read any domain an agency added, even one it did not own.
   - **Fix:** a site may use the shared account only after a platform admin confirms it (`set_gsc_allowed`), and never while the same domain is registered in another agency.
     - The confirmation is cleared when the address changes.
     - Members cannot set it.
     - The scan function and the Worker both check `gsc_allowed` first.
   - **Proper long-term fix:** each agency brings its own Google account (rule 6). See REVIEW-QUESTIONS X3.
2. **Budget bypass.**
   - **Problem:** agency staff could create jobs with any budget, skipping the per-site daily cap and spending the platform's AI key.
   - **Fix:**
     - Staff jobs carry at most $5.
     - A staff job with a budget needs approval.
     - Each person can create at most 100 jobs a day.
     - The per-site daily budget is now a hard ceiling on every paid run at run time, whoever created the job.
   - **Not fixed here:** fairness between agencies in the job queue (`claim_job` orders by priority across all tenants). See X3.
3. **Script injection through a site's links.**
   - **Problem:** a `javascript:` address in a site's structured data (`sameAs`, `logo`) reached a portal link.
   - **Fix:** discovery keeps only http(s) addresses, and the portal builds every link from site data through `safeHref`, which allows http(s) only.

## 2026-11-08 D33 Search Console for hosted sites measures accepted advice with the CLI's own method
**Decision:** with a Google service account (`GOOGLE_KEY_JSON`, which site owners add as a user on their property), the scheduler queues a read-only `search_console` job. It runs once an accepted piece of advice has a complete after-window (3-day lag plus 14 days).

**How it measures:**
- The job compares the page's 14 days after with the 14 days before, against the rest of the site over the same dates. It reuses `src/analysis/experiments.mjs` (`evaluate`, `controlGroup`).
- **Queries stay small:** per page under test, its daily rows, plus the site's daily totals; the control group is the totals minus the page. Downloading page × date data would be too much for the Worker's 10 ms CPU.
- It tries the domain property first, then the address prefix. If it has no access, the job goes to a person, saying the site owner must add the account.
- Verdicts feed the lessons. "Too little traffic" and "unclear" are never counted as wins.

**Tradeoffs:**
- It is still directional: the control group is the rest of the site, not matched pages.
- It covers at most 10 pages per run.
- Search Console data lags about 2 days.

## 2026-11-08 D32 Operations: each agency sees only its own sites; platform health is for platform admins
**Decision:** the portal's Operations page has two parts.
- **Every agency** sees all its own websites at a glance: approvals waiting, client requests, stuck work, spend and when each site was last planned (`agency_overview`).
- **Platform admins only** also see scheduler health: recent runs, errors and usage against the Workers Free daily limit. They get the global pause switch too (`platform_health`, `set_platform_paused`). The admin list is a table only the service role can change.

**Why:** scheduler runs and the pause switch cover every agency. Showing them to agency members would leak other tenants' activity and let any agency stop everyone.
**Tradeoffs:** a platform admin must be added once by SQL; there is no self-service admin UI.

## 2026-11-08 D31 Learning measures what an audit can show, and says so
**Decision:** the SEO God learns from three things.
1. **Accepted advice is re-checked by later scans.** Each recommendation is recorded with the problems found on its page. A problem counts as fixed only if the page was crawled again and the problem is gone. Results are judged after 3 days, and unresolved items close as "not done" after 30 days.
2. **The agency's own refusals.**
3. **Lessons per agent**, built from those two.

Lessons change planning:
- an agent whose work the agency declined twice in 30 days is paused until the refusals age out;
- advice never fixed after 3 checks drops a priority step.

The site's lessons are also passed to the agents, inside the data block. The agency sees all of it on the SEO God page.

**Why:** the master spec asks the system to improve from outcomes. The hosted path has no daily Search Console series for most sites, but every site has repeated audits.

**Tradeoffs:**
- An audit shows whether a problem went away, not whether traffic changed. The console and the lesson wording say so.
- Traffic-based verdicts (`src/analysis/experiments.mjs`, difference-in-differences with a control group) stay with the CLI path until hosted sites have Search Console data.
- Lessons are per site, not shared across agencies (tenant isolation).

## 2026-11-08 D30 Cloudflare-first execution: a stateless Worker scheduler, crawling in the Supabase scan function, CLI jobs stay in GitHub Actions (owner: PR #42)
**Decisions:**
1. **Scheduler and light work in a Cloudflare Worker.** One Worker (`cloud/worker/`) with one Cron Trigger every 15 min. Each site's planning and each job run in a new invocation of the same Worker through a self service binding. Each invocation gets its own 10 ms CPU and 50-subrequest Free allowance.
   - Measured CPU per step: 0.4-2.5 ms for planning, onboarding and agent prompts.
   - The Worker keeps no state: Supabase is the source of truth for jobs, approvals, memory, leases, retries, costs and the run log.
2. **Crawling in the existing Supabase `scan` Edge Function**, in a new job mode: one site per request, at most 40 pages.
   - A 60-page crawl and audit measured 0.8-1.6 s of CPU. That is far over the Worker's 10 ms, and a single page alone is 13-27 ms.
   - The Supabase limit is 2 s CPU per request. The function's older loop scanned several sites in one request and could exceed it, so it now scans one.
3. **The 52 CLI jobs stay in the site repositories' GitHub Actions.** Every one reads or writes the site's state files, and 6 spawn processes. In Workers, `child_process` is a non-functional stub and `/tmp` is cleared per request. Moving a job requires moving its state to Supabase first. `scripts/cf-runtime-audit.mjs` keeps the classification generated from the code.
4. **No Cloudflare Workflows for now.** The Supabase job ledger already gives durable steps, leases, retries and approval waits. Workflows Free has the same 10 ms per step and a 3,000-step daily cap.
5. **Fails safe.**
   - The Worker deploys paused (`SEO_GOD_PAUSED`), and a database switch (`set_god_paused`) pauses it with no deploy.
   - If the database cannot be read, the scheduler pauses.
   - Expired leases are recovered through the normal capped retry path.
   - Internal routes need a token, and the only public route is `/health`.
6. **One scheduler.** When Cloudflare goes live, the 10-minute pg_cron scan from D25 is unscheduled. The scan function's job mode stores the portal snapshot itself.

**Supersedes:** the part of D13 that put engine jobs in a separate Node container or VM. The hosted path now needs no VM: Worker plus the Supabase function. The CLI path keeps GitHub Actions.
**Tradeoffs:**
- The Worker holds the service-role key; tenant safety rests on the SQL functions.
- CPU inside Cloudflare is estimated from Node, not yet measured in production.
- Hosted sites get audits, strategy and advice, not file edits.
- Fan-out costs Worker requests: about 350 a day for 25 sites, against 100,000.

## 2026-11-08 D29 Hosted agent runs advise only, on the user's own key, inside the job's budget
**Decisions:**
1. Hosted agent jobs (`agent:<name>`, `src/god/agent-runner.mjs`) use the agent's own definition from `departments/`. They see only the site's compact reports, approved strategy and stated facts. They return recommendations for the agency and change nothing on a website. Edits stay with repository-connected sites and the R1-E1 apply step.
2. The call goes straight to the Messages API with the user's own `ANTHROPIC_API_KEY` (rules 5 and 6). The default model is `claude-opus-5-5` at effort `medium`; `SEO_GOD_MODEL` and `SEO_GOD_EFFORT` change it. Server-side refusal fallback (`fallbacks: "default"`) is on.
3. Budget is enforced before the call. `max_tokens` is set so the worst case fits what is left of the job's budget: input estimated at one token per three characters, priced at the most expensive model a fallback could reach. Cost is computed from the API's own usage report, per attempt when a fallback ran. A model without a known price is refused.
4. Some outcomes go to a person at once instead of being retried: no key, a budget too small, a refusal, an unreadable reply. The job's budget covers all its attempts together, and reviews that keep asking for changes stop at the attempt cap.

**Why:** the planner was choosing agents that nothing could run. Unbounded retries of paid calls were possible, both review-driven (needs_changes requeued without a cap) and per-attempt (budgets were not cumulative).
**Tradeoffs:** advice is weaker than a reviewed change, but it is safe on any site and needs no integration. Prices are the published first-party rates as of 2026-10; Bedrock, Vertex and Foundry users would need their own price table. Agent output quality is ungraded until runs on real sites with a real key.

## 2026-11-08 D28 SEO God scheduler: two agency decisions per strategy, budgets reserved before work is queued
**Decisions:**
1. A scheduler tick (`src/god/tick.mjs`) carries out decisions the agency has already recorded and never makes one. An approved job that has not run is queued. An approved strategy proposal that has run becomes the site's strategy (`status: approved` in site memory) and its job completes. So the strategy needs **two** agency decisions: "start drafting" and "accept this draft". The agency approves the exact draft that is stored on the job (`jobs.outputs`), not a regenerated one.
2. Approved changes that have run are not applied by the tick. They wait for an apply step that uses an authorized integration (R1-E1), so the content deployed is the reviewed content.
3. Each site has a daily budget (default $0: free read-only work only). The remaining budget of open jobs counts as spent when planning, so one tick cannot queue more than the day allows. Every charge is a row in `job_costs`. Work that spends more than its budget fails review and is not retried.
4. Only kinds with a runner are queued. Planned agent work without one is reported as deferred, not queued to fail.
5. Kill switch `SEO_GOD_PAUSED`; a site with status `paused` is not planned.

**Why:** the planner and worker existed but nothing ran them, approvals had no path forward, and there was no cost limit (master spec: budgets and costs per job; owner: agency-only approvals).
**Tradeoffs:** two approvals per strategy is one more click for the agency, but it means drafting work (later model calls) is never started without consent. Agent cost estimates ($0.50 per run by default) are estimates until agents are graded on real runs. The queue is global; a site over budget can still run work already queued within its reservation.

## 2026-11-08 D27 Release 1 contracts in the existing Supabase schema (owner: master spec PR #35, Q07, Q27-Q30)
**Decision:** add clients, client viewers, jobs with a database-enforced lifecycle, append-only job events, independent reviews, agency-only approvals, untrusted client submissions, private site memory, integration records and an audit log to the existing portal schema (`20261108000000_r1_contracts.sql`), with the same lifecycle mirrored in `src/core/job-lifecycle.mjs`.
**Why:** every later workstream (SEO God orchestration, onboarding, client portal, verified changes, learning) needs these records, and the owner's hardest rules (agency-only approval, submissions never execute, client results only) belong in the database so no UI or worker bug can bypass them.
**Tradeoffs:** one Postgres project for everything (no new infrastructure); gates live in SQL functions, so the engine must call them rather than write rows. Same-org rules are triggers, not CHECK constraints, so existing member updates keep working. Client accounts come only from an agency invitation; anyone else who signs up still gets an agency workspace (open sign-up stays an owner decision).
**Not decided here:** whether share links stay alongside client accounts; email provider; file upload storage and scanning.

## 2026-11-07 D26 Audit outcomes: guarded fetch for hosted scans, robots.txt, a generated registry (owner: "a working, secure and measurable system before additional features")
**Decisions:**
1. Every address a user types is fetched only through `src/hosted/safe-fetch.mjs`, checked again at every redirect hop, with DNS answers checked where the runtime can resolve. The database also refuses private addresses for address-only sites, on insert and on update.
2. Hosted scans follow robots.txt for `*`: the site's owner may not be the person who added it.
3. The registry of jobs, agents, skills, MCP tools and workflows is generated from the code (`scripts/build-registry.mjs`) and checked by a test, instead of a hand-written list that drifts.
4. No agent is merged or removed now. Overlaps (AI visibility x3, research x4, planning x2, local umbrella x5 specialists, review x3) are recorded; consolidation waits until agents are graded on real sites.
**Why:** the D25 scanner fetched any URL a site linked to, including redirects to internal addresses; docs claimed things the code and deployment did not show (departments "not implemented", agents "running").
**Tradeoffs:** DNS rebinding is reduced, not eliminated (documented in `docs/security.md`). Hosted scans read fewer pages on sites with strict robots.txt.

## 2026-11-04 D25 Websites connected by address, scanned on Supabase (owner: "a simple or straightforward way to connect any site", "triggers outside GitHub", "cheapest, free if possible")
**Decision:** a site can be added to the portal with only its address. A `scan` Edge Function in the portal's Supabase project crawls it (the product's own crawler, audit rules, platform detection and snapshot builder, copied in by `cloud/portal/build-scan.mjs`), reads what the site states about itself (`src/analysis/discover.mjs`) and stores a snapshot. pg_cron wakes it every 10 minutes; adding a site or pressing "Scan now" wakes it at once; each site is due once a day.
**Why:** it works for any website (WordPress, Shopify, Wix, hand-built) with nothing to install, uses no GitHub Actions minutes, and runs on the free Supabase plan: 144 wake-ups a day, each scanning as many due sites as fit in 100 seconds. Claude already reaches the same database through the Supabase MCP.
**Tradeoffs:** reads at most 60 pages per site per day, and only the HTML before JavaScript; no Search Console, GA4, agents or edits for address-only sites yet (they need access the owner of the site grants, which comes next). The free plan pauses a project after a week with no API traffic; the daily scans call the API, which should keep it awake, but that is not yet observed. The scanner refuses bare IPs, localhost and private suffixes.
**Alternatives:** Render cron (unchanged Node, about $1–5 a month), Cloudflare Workers ($5 a month plan for the CPU time), a VPS. Rejected for now on cost; the scan module is plain Node, so moving it is a copy.

## 2026-10-30 D24 Approvals from the portal are applied by the site's own run (owner: "do your works")
**Decision:** the portal records a decision (approve, hold, decline). The site's daily `portal --push` receives the pending decisions in the push response, applies them on GitHub with its own `GITHUB_TOKEN`, then acknowledges them. For an approval, it adds the label and comment and starts `seo-implement` by workflow dispatch.
- **Why:** the portal keeps no GitHub access, which matches D23's push model. The site's token can already label issues. GitHub does not start workflows from labels added by `GITHUB_TOKEN`, but it does honour workflow dispatch, hence the explicit dispatch.
- **Tradeoffs:**
  - Decisions apply at the next daily run (05:17 UTC), not instantly. A later option is an hourly sync step, or a GitHub App held by the portal.
  - Portal members can approve: the site owner accepts that by installing the portal token. Every change still passes the checks, and the risk policy (D17) is unchanged.
  - `seo-daily` needs `actions: write`.

## 2026-10-30 D23 Client portal on Supabase, fed by a daily push (owner: "do all of your remaining works")
**Built:** an agency signs in, connects websites, and shares a no-login link with each client. Each website's own scheduled run pushes one JSON snapshot a day (`portal` job). The portal stores the snapshots in Supabase Postgres and shows them on one static page. Source: `cloud/portal`, `src/jobs/portal.mjs`.
- **Why push, not pull.** Agencies' websites live in their own (often private) repositories. A push needs one site-scoped token per website. A pull would need the portal to hold GitHub access to every client repository. The workflow already runs daily, so a push costs one step.
- **Why Supabase.** It provides Postgres with row level security, email sign-in and Edge Functions in one service, and the owner already uses it. With RLS, isolation is enforced by the database rather than by the page. The page talks to the REST API with the publishable key, so it needs no server and no libraries, and stays a static file that any host can serve.
- **Tenancy.** Every account gets its own organisation on sign-up. Site tokens are stored as SHA-256 hashes in a schema the API does not expose, and making a new one stops the old one. Client links are random tokens that read one website's latest snapshot through one function.
- **Tradeoffs.**
  - Snapshots are whole documents (about 60 to 70 KB per site per day; the last 120 are kept), not normalised tables. That is simple and fast to show, but cross-site analytics would need extraction later.
  - Client links are bearer links: anyone holding one can view that site. That is acceptable for SEO reports, and links are revocable.
  - The portal depends on Supabase. The schema is plain Postgres plus `auth.uid()`, so moving is feasible.
- **Relationship to the Phase 0 plan (D1 to D15, still awaiting owner review).** This is the smaller alternative to the full hosted app. It runs no jobs and holds no Google credentials, and it reuses the engine unchanged, so it does not pre-empt the hosted-worker decision (D1). It overlaps briefs 05 and 07.
- **Not done:** billing, team invitations, per-agency domains, live updates.

## 2026-10-23 D22 Product name (proposed; owner decides)
- **Problem:** "SEO Autopilot" is a category, not a name. BrightEdge sells "Autopilot", and at least two other tools are listed as "SEO Autopilot". It cannot be owned, protected or found.
- **Owner brief (2026-10-23):** a simple, small, repeatable name; the domain need not be .com.
- **Shortlist (web search found no SEO product with these names; no trademark or domain check done, the sandbox cannot reach registries):** Seora (coined: SEO plus aura; ownable, says what it is), Tend (tending a site like a garden; tend.io is an analytics tool, an adjacent risk), Hone (common word, harder to own). Ranko was rejected: an AI SEO agent of that name already exists.
- **Rename plan once chosen:** a trademark search in the main markets (UKIPO, EUIPO, USPTO) and the domain first; then the repository (GitHub redirects the old URL), npm package, CLI (the `seo-autopilot` command stays as an alias), GitHub Action, Claude plugin, site and docs, in one release.

## 2026-10-23 D21 Vertical packs: a registry, not a folder per pack (owner: "a separate part so each site gets its own specialist agents")
- **Decision:** packs are defined in `departments/verticals/packs.json` (pack → agents → routing instruction). Agent files stay in `departments/verticals/agents/`. A pure `detectVerticals` (`src/analysis/verticals.mjs`) decides which packs apply, from the site profile or the site's `verticals` setting.
- **Why not one folder per pack yet:** moving agents would change every installed path, the plugin list and the department tests, with no gain for users. The registry gives the same result: each site gets and runs only its packs. Folders can come later, when a pack gains its own jobs and playbooks.
- **Install rule:** pack agents are installed only once every site in a project names its packs. Until then all of them are installed, because the profile that detects packs runs after `init`. Agents already installed are never deleted, so project rules are never lost.
- **Status:** unit tested (`test/verticals.test.mjs`); not yet run on a real site. Data jobs per pack are brief 12, steps 2 to 4.

## 2026-10-22 D20 Hosted connector for Claude and ChatGPT (owner: "start the hosted connector")
- **Decision:** the first hosted piece is a read-only remote MCP server (`cloud/connector`, a Cloudflare Worker). Claude and ChatGPT can then use a site's reports with no local install. It reads what the site's own workflows already save, which is the GitHub-App distribution mode in D1(b), and adds no database, tenancy or job runner. D1 to D15 stay proposals; this decision is limited to the connector.
- **Choices and tradeoffs:**
  - **Data source: the site repository's state branch** (`seo-data`) and its config, read with the user's own GitHub token. The cost is that reports are only as fresh as the last scheduled run. In exchange there is no copy of anyone's data on our side, and nothing to keep in step.
  - **GitHub App, not an OAuth App.** The user picks the repositories, and the only permission is *Contents: read*. An OAuth App's `repo` scope would grant write access to every repository.
  - **The connector is its own OAuth 2.1 server, with GitHub as the sign-in.** MCP clients need dynamic registration, PKCE and the metadata documents. GitHub supports none of them for this use, so the connector cannot simply be GitHub's OAuth.
    - Our own consent page names the requesting client before GitHub is asked, so a registered client cannot get a token silently. A SameSite cookie stops another site approving on the user's behalf.
    - Redirect URIs must match exactly: https, or loopback http.
  - **Storage in Workers KV:**
    - only hashes of our tokens and codes;
    - the GitHub token encrypted with AES-GCM;
    - an expiry inside every record as well as the KV TTL.

    KV is eventually consistent, so single use is near-exact, not exact. A Durable Object would fix that if it ever matters.
  - **No `run_job`.** Jobs need git, Python and Go (see D13), and a hosted runner is a separate step.
  - **Shared code.** The tools moved to `src/mcp/core.mjs`, which has no Node imports, so the local server and the Worker run the same code.
- **Who runs it:** anyone can deploy their own copy with their own GitHub App and Cloudflare account; nothing needs the maintainer's keys. A public instance for customers would be run by the product owner, with their own GitHub App.
- **Status:** 5 tests with GitHub and KV faked; bundled with `wrangler deploy --dry-run` (30 KiB); run in the local Workers runtime (`wrangler dev`), where discovery, registration, consent, the refused cross-site consent and the redirect to GitHub all behaved as designed. **Not deployed. Never used with real GitHub or a real Claude or ChatGPT client.**

## 2026-10-20 D19 Site intelligence and the MCP server (owner: "more real capabilities")
- **Decision:** add capabilities that need no paid provider. These are:
  - internal PageRank and link-graph analysis;
  - real-user Core Web Vitals history (Chrome UX Report);
  - a page change monitor;
  - a structured data checker and generator;
  - an entity check (Google Knowledge Graph, Wikidata).
  Also an MCP server, so AI assistants can use the reports and jobs.
- **Tradeoffs and rules:**
  - **Internal PageRank** measures the site's own linking, not Google's view, and the report says so.
  - **Structured data drafts** use only facts from the page, the config and the URL. Unknowns stay as `<fill: ...>` placeholders, so no fact is invented. Markup that claims what the page does not show is flagged as an error, after Google's structured data policies.
  - **The change monitor** keeps sentence fingerprints, not copies of competitors' text.
  - **The entity check** treats creating a Wikidata item as a person's decision, and only for genuinely notable businesses.
  - **The MCP server** is read-only by default:
    - files are limited to the state folder;
    - `run_job` has a fixed allowlist with no publishing, issue, merge or submit jobs;
    - `team` and `priorities` are forced to run dry;
    - paid jobs need `confirm_cost`;
    - it uses no shell, and has no dependencies (newline-delimited JSON-RPC over stdio).
- **Status:** unit and fixture tested; the MCP server was also tested through a real stdio session. The Chrome UX Report, Knowledge Graph and Wikidata APIs have not been called live.

## 2026-10-20 D18 Research suite instead of a paid SEO suite (owner request: "those features or better, real solutions")
- **Decision:** build keyword research, rank tracking, competitor gap, content optimisation, AI visibility, backlink authority and a traffic forecast into the product. Run them on the site's own data (Search Console) plus keys the user brings. No Ahrefs or Semrush subscription, and no maintainer keys.
- **Choices and tradeoffs:**
  - **Search Console first.** Positions and demand come from the site's own first-party data and are free. The cost is no data for queries the site was never shown for. A provider key (DataForSEO) fills that, labelled as an estimate.
  - **Grouping by shared results.** When live results are available, 3 or more shared top-10 URLs define a topic, the method the big suites use. Without live results, grouping falls back to same-words, and the report says which method was used.
  - **Difficulty without a link index.** Difficulty is the average Open PageRank (from the open Common Crawl graph) of the top-10 domains. It is cruder than a suite's own index, so it is labelled with its basis.
  - **Autocomplete is off by default** (`--suggest`). Google's endpoint is public but unofficial, and its terms restrict automated queries. When on, it is capped, spaced out, and used only for wording, never as volume.
  - **AI visibility uses the engines' official APIs with web search on.** That covers Perplexity, OpenAI Responses with `web_search`, Claude with `web_search_20260209` and server-side fallback, and Gemini with `google_search`. Results are compared only within the same question set, repeated runs measure variance, and raw answers are kept as evidence. Consumer apps can answer differently from the APIs; the report says so.
  - **Paid steps are opt-in per schedule.** They are switched on by `SEO_RANK_LIVE` and `SEO_AI_VISIBILITY`, and free steps always run.
  - **Forecast in Python, standard library only** (Holt-Winters with a weekly season, grid-searched). It runs in the optional engine, so the Node core stays dependency-free. The range assumes independent errors and is on the narrow side; it prompts a look, not a conclusion.
- **Not built:** paid-ads intelligence and social tools (different products), and a web-scale crawl of our own (that would need infrastructure the product does not run).
- **Status:** all mocked or fixture tested. No provider has been called live from this project yet.

## 2026-10-20 D17 Graduated autopilot (APPROVED by the owner)
The owner decided that a person should not approve every change: routine work runs and publishes on a schedule, and a person is asked only about high-risk changes. This replaces the earlier rule "a human approves what goes live".
- **Levels per kind of change** (`src/analysis/autonomy.mjs`, shown by `run autopilot`):
  - `watch` reports only;
  - `prepare` opens a PR for a person;
  - `autopilot` merges and publishes after every check;
  - `undo` does the same and then watches the live result and reverts on regression.
- **Defaults:**
  - fixes, snippets and internal links publish at `undo`;
  - refreshes, new pages and template changes publish at `autopilot`;
  - sensitive topics, site-wide indexing (robots, sitemaps, headers, redirect rules), migrations, deletions, outreach and infrastructure (workflows, dependencies, the autopilot's config and agents) stay at `prepare`, and a site cannot raise them.
- **Checks before an automatic merge**, all on the exact commit:
  - seo-check build;
  - the reviewer agent's check and pass label;
  - the policy decision, which includes sensitive-topic detection in the added text and treating any new page file as a new page whatever its label;
  - daily and weekly limits (10 changes a day, 3 new pages a week by default, to stay clear of scaled-content patterns);
  - a merge pinned to that commit.
- **Kill switch:** the repository variable `SEO_AUTOPILOT_PAUSED=true`, or `autopilot.paused` in the config, stops implementing, merging and releasing.
- **Fixes to the gaps found in the Phase 0 audit:**
  - F1: auto-merge accepted a reviewer label left from an earlier commit and had no policy; now the reviewer check must pass on the same commit, and the merge is pinned.
  - F2: the implementer did not check who added `approved`; now only write, maintain or admin can trigger it.
  - F3: release pushed to the default branch with no pause; it is now behind the kill switch and only dates pages already merged.
- **Still to build (D17 roadmap):**
  - running the agents automatically on a schedule: DONE for proposal issues (`seo-autopilot` workflow, which calls implement, check, review and merge in one run, because changes made with the workflow token do not trigger other workflows). DONE for work orders from `team` too: with `SEO_AUTOPILOT=true` the weekly `team` step opens one `seo-work-order` issue per page for ready, page-scoped orders of the snippet optimiser, internal linker or refresher (never sensitive pages, site-wide orders, advise mode, or kinds the policy keeps for a person; at most 5 a week), and the implementer follows that agent's file;
  - a monthly workflow: DONE (`seo-monthly`, `monthly` job: autopilot ledger, rollbacks, 28-day traffic, audit findings vs last month, experiments);
  - post-publish monitoring with automatic revert for `undo` changes: DONE (`seo-watch`, `watch` job: reverts through a pull request when a changed page errors, the change added a noindex, or clicks fell clearly more than the rest of the site over 14 days; indexing status is not judged because no per-change snapshot exists);
  - the AI reviewer as a required check in more repositories (it needs the site owner's Claude key).
- **Risks:** Google's spam policies on scaled content, and wrong facts on sensitive topics. They are mitigated by the pace limits, the facts guard, the reviewer, and the human-only classes. Default behaviour for existing installs is unchanged until they set `SEO_AUTOMERGE=true`. Breaking change for those who already use auto-merge without the reviewer: they must now set `SEO_REQUIRE_REVIEW=false` explicitly, or enable the reviewer.

## 2026-10-18 D16 Departments, work orders and validation (PROPOSED, owner to confirm)
Proposal: group agents into departments, each a folder. The departments are command, research, technical, content, authority, ai-search, verticals and quality. Each has a charter, one owner per problem type and shared skills. The router produces dependency-ordered work orders with file/URL locks so independent work can run in parallel, and nothing reaches approval until its validators pass.

The full design is in `docs/architecture/DEPARTMENTS.md`, with evidence in `docs/research/AGENT-AUDIT-2026-10-18.md`.

- **Rationale:** today ownership overlaps and sequencing rules are prompt-only. Several SEO areas also have agents without any data behind them.
- **Tradeoffs:** moving files touches every loader (init/upgrade, Python runtime, site build, tests), and existing installs must be upgraded. New agents add maintenance, so each must come with a data source and eval cases.
- **Smaller alternative:** keep the flat folder and add a `departments.json` registry. That gives the same ownership and routing benefits with no file moves, but it doesn't give the folder layout the owner asked for.
- **Naming:** keep "SEO Autopilot" and call the organisation "the Search Desk" (recommended), or rename after a trademark check.

## 2026-10-18 Business model: open core, service first (proposed, owner to confirm)
Keep the engine MIT; sell hosting, multi-client operations, approvals, scheduled runs, reporting and support; start with a done-for-you service through Erudience to validate demand. Alternatives and risks: `docs/strategy.md`. Consistent with the agency-first hypothesis in `SEO-PRODUCT-BUILD-BRIEF.md`, which also says prices are unvalidated.

## 2026-10-18 Roadmap relationship to the product brief
`SEO-PRODUCT-BUILD-BRIEF.md` is the owner's plan for the hosted product and takes precedence where they overlap. Roadmap briefs 05 (dashboard), 06 (CMS connectors) and 07 (hosted cloud) are superseded by its phases 1 to 4 and must be planned through its Phase 0 reuse audit first. Briefs 01, 02, 03, 04, 08 and 09 do not depend on that decision and can proceed. Note the product brief's rule: platform detection is not a working publishing integration; start with one GitHub-backed publishing path.

## 2026-10-12 to 2026-10-17 Engine decisions (already implemented)
- Dependency-free Node core; Go and Python engines optional.
- Agents are Markdown definitions; the `team` job routes deterministically from reports; a human approves what goes live.
- Site profile decides edit vs advise mode; agents never edit when the source is not in the repository.
- Users bring their own Google and AI accounts; no maintainer keys.

## D64 (2026-11-16): automatic linking retries Analytics
Context: D61 linked Google automatically only while a site had no Search Console binding. The first attempts ran before the Analytics Admin API was enabled, so every live site got Search Console without GA4 and was never tried again.
Decision: `google_autolink_due` is true, once a day, while Search Console or GA4 is missing. Still false for paused sites, after a person removed the Search Console property, and once a person chose properties on Connections (`google.bind` in the audit log), so a person's choice, including "no Analytics", is kept.
Tradeoff: a site with no GA4 property costs one free Admin API listing a day. Rejected: retrying only after an "API disabled" error (needs the error kept per site; more code for the same result).

## D65 (2026-11-20): one bad job never stops a site; jobs without a budget run; reviewed advice keeps the review's budget
Context (production): on 2026-11-19 two gated AudioScriptor jobs were set to `authorized` with no approval row and a $0
budget, outside the planner (all three such jobs share one creation instant and have no idempotency key). The database
refused to move them, `advance` threw, and planning stopped for the whole site at every run until they were repaired by
hand. Separately, between 2026-11-16 and 2026-11-18 two reviewed reports used so much of their $0.50 that the
fact-checker could not run ("needs about $0.13/$0.17 more"): the advice was paid for and then sent to a person unchecked.
Decision:
- `advance` moves each job on its own: a job the database refuses is reported as waiting with the reason, the others move
  on and planning continues. A failure while following website changes is reported the same way.
- A job with no budget (0) runs with its kind's standard estimate (`jobBudget`, from `SEO_GOD_AGENT_RUN_USD`); a budget
  someone set is kept. The site's daily cap still limits it, and the tick's reservation counts it the same way.
- An agent job whose advice the fact-checker reviews (publishable or high risk, D63) is planned at 1.5 times the agent
  run budget, and the runner keeps the review's worst-case cost (reviewer prompt, site data, about 8,000 characters of
  advice and a 1,500-token verdict) aside before the agent's own call. If both cannot fit, it escalates before spending.
Tradeoff: reviewed runs cost up to half again as much per day and the agent's reply has a lower token ceiling; in return
no paid advice goes unchecked for lack of money. Rejected: a database trigger setting a default budget (duplicates the
Worker setting in SQL); refusing $0 jobs (agency staff may leave the budget empty, and the job would never run).
Not fixed here: who made the 2026-11-19 jobs is unknown; the database still accepts such rows from the service role.

## D66 (2026-11-24): fewer false escalations; approval rule enforced on every write
Context (production 2026-11-20 to 24): 7 of 24 specialist reports escalated. Causes read from `job_events`: the gate
counted HTTP status codes ("returns 200", "a 301 redirect") and numbers copied from the site's own data ("+7,393" from
the priorities report) as unsourced; three retries started with too little budget and were cut off; one fact-check
reply was unreadable. Also found: since D65 a job with no stored budget runs with the standard one, but the gate still
compared its spend with the stored $0 and would fail it as over budget. And the 2026-11-19 jobs were inserted and
"authorized" by direct SQL (no "proposed" event, no audit row), which `private.move_job` cannot stop.
Decision:
- Gate: status codes next to "returns", "status", "a/one", or before "redirect", "status", "error", "URLs" are not
  claims. A number that appears in the site data the agent read (`dataNumbersOf`, without ids, dates, URLs and the
  gate's own feedback) counts as grounded. The gate checks spend against the budget the job ran with.
- Retry: only with 1.25 times the first attempt's cost left (`RETRY_HEADROOM`; was 0.8).
- Fact-checker: an unreadable verdict (not a refusal) is asked for once more, within the budget, before a person.
- Database (`20261126000000_job_guards.sql`): a trigger refuses queued/running/authorized/deploying on gated work
  without a latest "approve" row on any insert or status update; a deferred trigger gives a job inserted outside the
  job functions an event and a `job.insert_direct` audit row naming the database role and client.
Tradeoff: a number that happens to appear anywhere in the site data passes even if the agent used it wrongly; the
fact-checker still reviews publishable text, and people approve. Fewer retries mean slightly more reports go to a
person with the first attempt's output instead of a cut-off second one. Rejected: blocking direct inserts entirely
(the owner and the service role can always write; tracing them is what helps).

## D67 (2026-11-24): pilot with 2 to 3 invited clients, advice only, invoiced by hand
Context: the owner asked to start pilot work. Much of what a pilot needs exists already: invite-only sign-up, client
users who see no costs, per-site daily budgets with monthly cost on Operations (D50), alerts, the daily digest, the
monthly work report ("Work in <month>", printable) and the email sender (D40; it waits only for SMTP secrets). Missing
for a paying pilot: search results in the client report, numbers to invoice from, a measure of AI quality, terms and
privacy text, and a runbook.
Decision: no billing system and no self-serve sign-up yet. Add: (1) clicks and impressions from Google to the monthly
report, this month to date against the same days of the month before, from the stored Search Console history; (2)
`agency_usage(month)` and a CSV download on Operations (AI cost and work done per website); (3) `agency_quality(days)`
and an "AI report quality" card (share of AI reports needing a person, this week against the last); (4) draft terms and
privacy notice in `docs/pilot/` with bracketed items only the owner can fill; (5) `docs/pilot/PILOT-RUNBOOK.md`.
Tradeoff: invoicing by hand does not scale, but keeps the pilot free of payment code until the advice is shown to be
worth paying for. Month-to-date against the same days of the month before is fair early in a month but small samples
swing; the report states the days and the source. Rejected: Stripe now (price undecided, no proof yet); publishing the
legal drafts with invented company details.

## D68 (2026-11-25): one-week trial on 2 websites with a $5 AI cap
Context: the owner approved a focused trial: 1 to 2 websites for a week, $5 of AI first, report when close or done.
Seven-day spend before the trial was $11.65 across four live sites (about $0.35 per specialist run; the indexing
monitor alone was $3.20 for 8 runs).
Decision: Excel Error Finder and AudioScriptor get $0.50 a day each; Erudience and Manchester get $0 (free checks only:
crawl, Search Console, index status); Birmingham stays paused. A daily check-in stops both at $4.25 spent so the
total stays under $5. Alongside, title and description tests on three Excel Error Finder pages at positions 5 to 9
with click rates of 0.1 to 1%, before figures logged in that repository (`docs/seo/SNIPPET-TESTS.md`).
Tradeoff: $0.50 a day allows about one specialist run a day per site, so the trial shows cost and reliability more
than results; click-rate effects need 28 days, so the real read is 2026-12-23. Rejected: running all four sites
(would exceed $5 in 3 days).

## D69 (2026-12-11): one plan of record; managed AI SEO team for agencies; Cloudflare-first
Context: the owner asked for a full review and one structured plan: a managed AI SEO service for agencies under its own brand, a marketing site with images and video, all tools connected, everything running on Cloudflare with no GitHub, fewer agent runs.
Findings: the engine runs (hourly, no errors in the D68 trial), but there are six overlapping plans; agents lack data; advice is never applied; there is no brand, billing or marketing site; and GitHub Actions still runs SEO on two site repositories.
Decision: `docs/product/MASTER-PLAN.md` becomes the plan of record (phases A-G). Older plans become reference. Proposed target structure:
- Cloudflare Worker + Queues/Workflows + Pages + R2; Supabase stays.
- Changes are applied through a Cloudflare edge SEO layer and CMS connectors, with GitHub optional.
- Hybrid AI: Messages API with prompt caching and the Batch API for routine work, Haiku for reviews, Managed Agents only for long multi-step jobs.
Tradeoffs: keeping Supabase avoids a rewrite with no customer benefit. Edge SEO only works for sites on Cloudflare. Managed Agents is beta and bills runtime, so it is not used for short jobs. Decisions in §7 of the plan are the owner's.

## D70 (2026-12-12): one product, eight modules, phases 0-6 (replaces D69's plan)
Context: the owner rejected D69's plan as still unclear and asked for one organised plan for a complete autopilot system that runs the owner's sites and is sold to users and agencies.
Decision: `docs/product/MASTER-PLAN.md` is rewritten as the plan of record. One hosted product, "SEO Autopilot by Erudience", for three account types (owner, users, agencies). Eight modules: Accounts, Connections, Site Model, Watch, Brain, Team, Ship, Prove. Per-site autonomy levels 1-4 (default 2, approve each). Write routes in order: Cloudflare edge, GitHub App (pull requests only), WordPress, Shopify then Webflow, hand-off. Sign in with Google becomes the main Google connection (reverses D56; service-account email stays as fallback). DataForSEO pay per use with caps. The platform pays for AI within plan allowances. Marketing Mouse and News to Blog are reference only. The open-source CLI stays as a library, not a separate product.
Tradeoffs: Google OAuth needs app verification (weeks), so it starts in phase 0. The edge route needs the domain on Cloudflare (owner's sites need a DNS move). Platform-paid AI conflicts with CLAUDE.md rule 6, which was written for the open-source tool; the owner decides whether to update it.
Status: proposed; build starts on the owner's go.

## D71 (2026-12-12): build the structure first, no new tools
Owner: no Google app verification and no DataForSEO now; sort the structure and build the system, add tools later. Decision: Google stays on the existing service-account email connection (D56 stands). No paid data tools; Connections gets a plug-in slot so tools can be added later without changes elsewhere. The seo-god Worker stays running; only the failing Cloudflare GitHub build link is optional to remove. MASTER-PLAN sections 2, 3.2-3.4, 4, 6, 8 and 9 amended.

## D72 (2026-12-13): phase 0 structure: module map enforced by a test; folders move when rebuilt; old plans archived
Decision: every source file is owned by exactly one module of the plan (docs/architecture/modules.json; test/modules.test.mjs fails otherwise). Folders are not physically moved in phase 0: the hosted Worker bundles src/god, src/analysis, departments and knowledge, so a move-only change risks breaking the live deploy for no customer gain. Each module moves to its target folder (MASTER-PLAN section 5) when it is rebuilt in its phase, with tests and the Worker build checked in the same change. Old plans moved to docs/archive/ with a "reference only" banner; SEO-PRODUCT-BUILD-BRIEF.md and docs/roadmap/ stay in place (CLAUDE.md links them) with the same banner. One-page map: docs/ARCHITECTURE.md.
Tradeoff: the tree still looks like the old layout until phases 1-3, but nothing can be added outside a module, and production is untouched.

## D73 (2026-12-13): connecting a website works like hiring an agency
Owner: wants sites connected "the proper way with all things needed", including for first-time users who may not know GitHub; Google app verification is not wanted.
Decision: onboarding asks for data, then the website, then approval. Data: keep the service-account email for Search Console and GA4 (standard agency access, no Google app verification); Bing via import from Search Console; IndexNow set up and submitted by the engine, replacing the site-repo workflows. Website: the crawl detects platform and DNS host and recommends one write route (Cloudflare, WordPress, Shopify/Webflow, GitHub only for code-built sites, else developer hand-off); advice-only until one is connected. Every site has a connection checklist with daily health checks; a broken connection pauses dependent work with the reason. Built in phase 1 (checklist, detection, IndexNow, Bing); write routes in phases 2 and 4 as planned.
Tradeoff: adding our email is a manual 2-minute step per property rather than one click; "Sign in with Google" stays a later add-on that would need Google's app verification.

## D74 (2026-12-13): agents do the work; Erudience first; no per-change human approval as the target
Owner: (A) use Claude Managed Agents for doing the SEO work on sites; (B) erudience.com is the first site; (D) the owner has no time to approve changes, in production or for users on autopilot, so safety must come from automatic checks, limits, live verification and undo, not from a person approving each change. (C) the first kind of work is not chosen yet: plan it first, in small topics, one at a time, so the owner can think and add what they have in mind.
Status: planning. PHASE-1-PLAN.md (draft of 2026-12-13) is superseded by the topic-by-topic plan in docs/product/PLAN-TOPICS.md; nothing is built until the topics are agreed.
Tradeoff: Managed Agents is beta and bills runtime on top of tokens (rate to be measured); running without approvals moves all trust onto the automatic gates, so those are planned before any agent touches a site.

## D75 (2026-12-13): the live system keeps running; the new system is designed and built separately
- Owner: "Keep the connected things running and fix and design the system separate."
- The live system (Cloudflare Worker `seo-god`, Supabase project tables and Edge Functions `scan`/`notify`/`ingest`, Google service-account reads, portal) stays as it is. Only fixes for things that break are made to it, each recorded with a rollback.
- The agent-based system (D74) is designed in `docs/product/PLAN-TOPICS.md` and, when building starts, built beside the live one: its own folder, its own Worker or schedule, its own tables or schema. It does not change live tables, functions or the Worker's schedule.
- A site moves to the new system only by a per-site cutover the owner agrees to; until then the live system keeps serving it.
- Tradeoff: two systems for a while (some duplicated reads and cost) in exchange for no disruption to the sites that are connected and working now.
- Open: whether the site-repo seo-* workflows disabled earlier today (Excel Error Finder, tenanthousingdisrepair; they submitted IndexNow) are switched back on. Owner: "Turn them on"; all 24 re-enabled 2026-12-13 ~22:05 UTC.

## D76 (2026-12-14): Erudience family look, proposed as three variants; nothing applied yet
- Brief: `docs/ERUDIENCE-VISUAL-ALIGNMENT.md` on branch `design/erudience-family-review-20261215` (bcd8e2b). Owner direction: Erudience is the master brand; products look related, not identical; preserve structure and behaviour; choose a variant before anything is applied.
- Proposal in `docs/design/erudience-alignment/`: A Evolution (Night + deeper Emerald), B Family (Paper, Forest, Ink, Mint, paper grain), C Signal (own teal on graphite, data grid, Emerald for endorsement and "good"). Only token values, texture and a "by Erudience" endorsement change; layout, routes, copy and features do not. Front page: keep the D59 landing, add the real Overview (example data), a "Ways to use it" row (hosted, own GitHub, CLI, MCP) and the endorsement.
- Finding: today's accent #0f9d74 gives button text 3.4:1 (below WCAG AA); all variants pass AA.
- Recommendation: C, with B's endorsement treatment. Waiting for the owner's choice. Applying it is one-file token work in `cloud/portal/app/index.html`; deploying stays a separate owner-approved step (D75).
- Revision 2 (2026-12-14, owner: "Family was good as well, just the background too dull; for both do sections properly and use our colours to highlight or for notices"): shortlist is now **B and C**, A kept as the minimal fallback. B gets brighter paper (#fbf9f4, no grain); both get alternating section bands (white, Mint/teal tint, deep Forest/graphite "How it works" band and footer), a 3px Emerald/teal mark under section headings, tinted notices with a coloured left edge, a brand-dark site summary card, a coloured top on KPI cards and on the active menu item. All text pairs pass AA (lowest 5.5:1). Still nothing applied or deployed; waiting for B or C.

## D77 (2026-12-14): Family look applied to the portal (on the branch; not deployed)
- Owner: "Go with Family, apply it to the portal." Option B (rev 2) of D76 is now the portal's own look in `cloud/portal/app/index.html`: Family tokens on `:root` (light) and in both dark blocks (system dark and `data-theme="dark"`), the section bands, Emerald highlights, tinted notices, Forest site summary card, KPI and menu accents. The hard-coded `#34c99c` on the live dot and the hero eyebrow now use `--endorse`.
- Front page: added the "Ways to use it" section (hosted portal, own GitHub, command line, MCP; all four exist today) and the footer endorsement "SEO Autopilot is an Erudience product". Not added: the hero screenshot (the landing is deliberately image-free, D59; adding one needs a build step and a real, non-customer screenshot; separate decision).
- Contrast: every pair checked passes AA (lowest: warn on warn-soft 4.8:1; dark mode 8.0:1 or more). `variants.css` stays as the record of the three options.
- Deploying to seo.erudience.com is a separate owner-approved step (D75). Nothing deployed.
- Update (2026-12-14, owner: "I needed this front page" with the proposal screenshot): the hero now shows the Overview screen with example data (`cloud/portal/app/overview-example.jpg`, captioned "Example data"; `build.mjs` copies it next to `index.html`) and the top bar carries "by Erudience". This supersedes D59's "no images" for this one local image; the landing test allows images only from the portal's own folder.
- Deployed 2026-12-14 ~19:50 UTC on the owner's go ("Yes, deploy it to seo.erudience.com"); see CHANGELOG.

## D78 (2026-12-14): topic 1 agreed, the job list
- Owner: "the table is fine, go with it". The 13-row table in `docs/product/PLAN-TOPICS.md` topic 1 is the job list: titles/descriptions, technical fixes, structured data, internal links, indexing submissions and AI-search readiness are Auto; speed fixes and article refreshes are Auto + notice; new articles and local listings are Later; outreach, destructive or site-wide changes and pricing/legal/medical/financial/testimonial text are Never.
- No extra off-limits pages or weekly jobs were named; the Never rows are the off-limits list until the owner adds to it.
- Next: topic 2 (how one job runs with agents), drafted the same day.

## D79 (2026-12-14): topic 2 agreed, how one job runs
- Owner: "flow is fine, go with $0.50 and 20 minutes". A job is one change type on one website: picked by code from existing data, briefed with evidence and rules, run in one Claude Managed Agents session with no publish tool, handed back in a fixed format, checked by code and then a second model, applied, read back live and undone automatically if wrong, recorded with cost and before/after numbers (`docs/product/PLAN-TOPICS.md` topic 2).
- Per-job cap: US$0.50 and 20 minutes; measured on the first real jobs, then adjusted.
- Next: topic 3 (safety without approvals), drafted the same day.

## D80 (2026-12-14): topic 3 agreed with no preset daily AI amount; the new system built offline
- Owner: "No 5$ setup for now , just have the system in the system to add the amount and prepare the full system now first and properly structure whatever we have now".
- The daily AI amount is a per-site setting with no preset value (`aiBudgetUsdPerDay: null`). While it is empty there is no daily money cap. Two limits still apply: the per-job cap (US$0.50, enforced by the Managed Agents session budget) and a new limit of 10 jobs started per day, failed ones included. That limit was added because the amount became optional: it caps a day's worst case at 10 × US$0.50 = US$5, and lowering it lowers that ceiling. The amount can be set or cleared per site with `autopilot_set_ai_budget` (platform admins). The other topic 3 limits became per-site settings with the draft values. Every site starts `off`.
- Built beside the live system (D75): `src/autopilot/` (dependency-free core: catalogue, settings, limits, planner, brief, result, gates, verify, runner) and `cloud/autopilot/` (Managed Agents adapter, second-model reviewer, own `autopilot` schema). It reuses `src/god/review.mjs` number checks, `src/analysis/facts.mjs`, `schema.mjs` and `watch.mjs`. It changes no live file, table, function or schedule.
- Agent design: one agent (`claude-opus-5-5`) with every built-in tool off and three custom tools answered by this system (`read_page` limited to the job's site, `search_site_data`, `submit_change`). It has no publish tool, and its environment allows no outbound hosts. Async tools are on. Calls held for approval are denied, because the runs are unattended. The reviewer is `claude-sonnet-5-5` with structured output and server-side refusal fallbacks; only a clear pass passes.
- No write route yet (topic 4), so jobs end as `proposed`: nothing can reach a site until an applier exists and a site is set to `auto`.
- "Properly structure" was done with the existing module map (D72): every new file has an owner in `docs/architecture/modules.json`. `docs/product/SYSTEM-MAP.md` is the start page that lists both systems and their state. No live code was moved.
- Open: where notices go (topic 3 question 2). Until it is answered they are stored in `autopilot.notices` only.
- Tradeoff: building ahead of topics 4 to 7 means the applier, the reports and the portal screens are still missing, and some built parts may change when those topics are agreed. What is built is the part the agreed topics fully define.

## D81 (2026-12-14): notices go by email
- Owner: "email for notices".
- Undone changes, job errors, a paused site and the stop switch send one email each, the same day. The day's Auto + notice changes go together in one email. The address is the `notify` setting (`{ channel: "email", to }`, validated in code and by a check constraint); it is stored in the database, never committed. Empty = notice list only. A notice is marked delivered only after a successful send.
- Built: `src/autopilot/notices.mjs` (pure: who gets what, email text with HTML escaping). Sending reuses the SMTP approach of the live `notify` function; the sender itself is not built yet, and whether the project's SMTP secrets are set is not checked.
- Tradeoff: one email per urgent event can be noisy on a bad day, but the brake pauses a site after 3 failures, which bounds it.

## D82 (2026-12-14): topic 4 drafted: GitHub pull requests on erudience.com's content files (proposal)
- Observed: erudience.com is `bishal-paul-git/erudience-flow-engine` (Vite + React), published by Hostinger on every push to `main`; 124 pages take their SEO text from `src/content/**/*.json`; the build validates content and numbers; Lovable also commits to `main`.
- Proposal: the system commits only allowed fields of one page's JSON entry on `autopilot/<job>`, opens a pull request, waits for the repository's build check on that commit, merges it itself pinned to that commit, polls the live page up to 30 minutes, then runs the live checks; undo is a revert pull request. Code pages stay report only. Needs a fine-grained token for that one repository (owner creates it).
- Not chosen: Cloudflare edge (needs a DNS move), editing Hostinger files (overwritten by the next build), reusing the live system's workflows (D75).
- Status: waiting for the owner's answers in `docs/product/PLAN-TOPICS.md`. Nothing built for the route.
- Update (same day): the owner asked whether GitHub is mandatory. Checked: DNS for erudience.com is already on Cloudflare (records DNS only), so the edge route needs no DNS move (the draft was wrong on this); Hostinger auto-builds from GitHub `main`; the site's React code resets the document title in the browser. Five routes are now compared in `PLAN-TOPICS.md` (GitHub, Cloudflare edge, database read at build, direct Hostinger files, moving hosting). No route chosen.

## D83 (2026-12-15): topic 4 agreed: Cloudflare in front of the site
- Owner: "go with Cloudflare in front".
- A Cloudflare Worker rewrites title, meta description (with og/twitter tags), the first h1 and adds JSON-LD as pages pass through; changes are rows in `autopilot.edge_overrides`, read by the Worker through a read-only function with a 60-second cache. The site's code is never changed. Drift rule: a replacement is served only while the origin still shows the stored "before" value, so edits made in the site itself always win. Fails open. A guard script keeps served values after a single-page app resets them, scoped to the first page view and 15 seconds.
- Why: no GitHub key, seconds to go live and to undo, and it works for any site whose DNS is on Cloudflare, whatever the stack (D72 already put the Cloudflare edge first among write routes).
- Tradeoffs: all traffic passes through Cloudflare once the proxy is on; the site's code and what visitors see can differ (shown as drift, never forced); four fields only in the first version, other jobs stop at "proposed"; the guard depends on JavaScript, as Google's rendering does.
- Built offline: `src/autopilot/edge.mjs`, `cloud/autopilot/edge-worker/` (worker, wrangler.toml with no route), `cloud/autopilot/src/edge-applier.mjs`, `cloud/autopilot/supabase/0002_edge_overrides.sql`; `runJob` now ends at "proposed" (not a failure) when the route cannot change a field. Nothing deployed, the proxy is off; the five switch-on steps in `PLAN-TOPICS.md` each need the owner's go.

## D84 (2026-12-15): edge route steps 1-3 done; the `autopilot` schema stays off the Data API
- Owner: "do steps 1 to 3, stop before the proxy".
- Done: Cloudflare SSL mode "Full (strict)" on erudience.com; migrations `autopilot_0001_schema`, `autopilot_0002_edge_overrides`, `autopilot_0003_edge_writer_functions` applied to Supabase `ymwwwhdlyjnqbxxhtcew`; Worker `seo-autopilot-edge` deployed with no route and workers.dev off.
- Change from the plan: step 2 said "expose the `autopilot` schema to the Data API". The Supabase Management API refused this session's token, and exposing the schema is not needed. Instead `0003` adds `public.autopilot_edge_active/insert/remove/restore`, security definer with an empty search path, callable by the service role only; the applier's store calls them. Tradeoff: four more functions to keep in step with the table; gain: the schema stays invisible to anon and signed-in users.
- Not done (each needs a new go): step 4 (proxy erudience.com and add the route), step 5 (`edge_enabled` for erudience.com).

## D85 (2026-12-15): every website connects through Cloudflare; connection guide in the portal
- Owner: "I want all in Cloudflare and connection options into the seo.erudience.com system ... and what to do and where guides".
- The portal's Connections page gets a **Connect through Cloudflare** card (`cloud/portal/app/index.html`, `cfCard`): what it does, four steps with where to click (Cloudflare dashboard, the registrar's nameserver page, SSL "Full (strict)"), the email-record warning, other ways (own Cloudflare account with a limited token: planned; GitHub pull requests; advice only). Step 3 of Set up is now "Changes to the website: Cloudflare" instead of the optional GitHub step (GitHub stays under Advanced).
- Live checks from the viewer's browser: the domain's nameservers through public DNS over HTTPS, and the edge service's new health address `/.well-known/seo-autopilot-edge` (returns only `{ok, service, paused}`). Why the browser: no Worker change or new secret is needed, and both answers are public. Tradeoff: a viewer's network that blocks cloudflare-dns.com shows "could not be checked".
- Moves that change live traffic (proxy, route, `edge_enabled`) stay with the platform admin and the owner's go. A customer's own Cloudflare account (limited token) is written as planned, not built.
- Written guide: `docs/connect-cloudflare.md`.

## D86 (2026-12-15): two domains on Cloudflare DNS; the proxy waits on Hostinger's CDN
- Owner: "continue until all done". Done: portal published; excelerrorfinder.com and audioscriptor.com moved to Cloudflare nameservers with every record DNS only (no traffic change); erudience.com step 4 tried.
- Step 4 failed its checks and was rolled back: with the proxy on, Hostinger's CDN answered 421 on www and rate-limited the apex (429). Cloudflare in front of Hostinger's CDN does not work as set up today.
- Options for the owner: (a) turn Hostinger's CDN off for the site and point the Cloudflare records at the origin server (Cloudflare then does the caching; Hostinger's own optimisations are lost); (b) ask Hostinger support to allow Cloudflare's addresses through their CDN; (c) leave the sites DNS only and use the advice route until (a) or (b). Recommended: try (a) on erudience.com alone, with the same checks and rollback.
- The `erudience.com/*` route is kept with fail-open on because it does nothing while the record is DNS only and saves a step later. Tradeoff: one more thing to remember on rollback.


## D87 (2026-12-15): erudience.com behind Cloudflare, Hostinger's CDN off (option a of D86)
- Owner: "yes do them and try and continue" (answer to: turn off Hostinger's CDN for erudience.com and try Cloudflare in front again with the same checks and undo plan).
- Done, in this order so the site never pointed at a switched-off CDN: (1) the Cloudflare records for `erudience.com` and `www` changed from CNAMEs to `*.cdn.hstgr.net` into A records for the origin server (89.116.133.91, the same server as seo.erudience.com), DNS only, after checking that the origin serves byte-identical pages with a valid certificate; (2) Hostinger's CDN turned off for erudience.com; (3) both records set to Proxied. The `erudience.com/*` route to `seo-autopilot-edge` (fail-open) is now live in the path; no site has `edge_enabled`, so it changes nothing.
- Checks after the switch: 30 of 30 requests answered as before (apex 200 with the same md5 as before the move, www 301 to the apex), served by `server: cloudflare`; all 152 sitemap URLs 200; http redirects to https; the edge health address answers `{ok:true, paused:false}`.
- Tradeoffs: Hostinger's CDN caching and image optimisation are gone for this site (Cloudflare caches static files instead); other erudience.com subdomains (media, products, agents, voice-console, voiceops) still point at Hostinger's CDN, DNS only, untouched.
- Rollback: set both records back to DNS only and CNAME `erudience.com.cdn.hstgr.net` / `www.erudience.com.cdn.hstgr.net`, then turn Hostinger's CDN on again (`hosting_websites_update-settings` cdn=true); or just set Proxied off (origin A records work without the CDN).
- Not done: step 5 (`edge_enabled`, which lets the system change titles and descriptions on the live site) still waits for its own go; excelerrorfinder.com and audioscriptor.com stay DNS only behind Hostinger's CDN until the owner says to repeat this for them.

## D88 (2026-12-15): all three domains behind Cloudflare; edge switched on, report-only
- Owner: "If everything running on Cloudflare now then yes turn on and yes for move for excelerrorfinder.com and audioscriptor.com as well".
- excelerrorfinder.com and audioscriptor.com moved the same way as erudience.com (D87): origin checked first (byte-identical pages, valid certificate on 89.116.133.91), apex and www records changed from CNAMEs to Hostinger's CDN into A 89.116.133.91 DNS only, waited until 1.1.1.1 returned the new address, Hostinger's CDN turned off, then routes `excelerrorfinder.com/*` and `audioscriptor.com/*` → `seo-autopilot-edge` (fail-open) added and the records proxied. Browser integrity check turned off on both zones (as on erudience.com) so crawlers and tools are not challenged.
- Step 5: `autopilot.settings` rows added for Erudience, Excel Error Finder and AudioScriptor with `mode = 'report-only'` and `edge_enabled = true`. There are no override rows and no agent exists, so visitors see exactly the same pages; the switch only means that an override, once written by a job and allowed by the mode, would be served.
- Why report-only first: the plan (PLAN-TOPICS topic 4, step 5) says so; the first jobs should show what they would change before anything is served. Moving a site to `auto` is a separate owner decision.
- Stop switches: global `paused` in `autopilot.settings`, per-site `edge_enabled`, `EDGE_PAUSED` on the Worker, removing the route, or setting the records to DNS only.
- Found, not changed: `www.excelerrorfinder.com` serves the full page (200) instead of redirecting to the apex, so the site answers on two hostnames. Its canonical tags decide which one Google keeps; a redirect is a website change for the owner to approve.
- Rollback per site: `update autopilot.settings set edge_enabled = false`; delete the route; set the records to DNS only (the origin A records work without the CDN); optionally CNAME back to `<host>.cdn.hstgr.net` and Hostinger CDN on.

## D89 (2026-12-15): topic 5 drafted: results per change and a weekly email
- Owner: "Build further". Nothing else could move without a key, money or a website change, so topic 5 (results) was drafted and its code built offline, the same way topic 4 was (D82 → D83). It is a proposal until the owner agrees; nothing is applied or sent.
- Measurement reuses the live system's per-change scorecard (D58, `src/analysis/scorecard.mjs`) instead of a new method: 14 and 28 days before vs after, 3-day lag, rest of the site as the comparison, minimum traffic before any label. Reason: it is already tested and its limits are known; a second method would give two answers for one change.
- Only applied changes are measured. Report-only proposals are listed, not scored, because nothing went live. An undone change is labelled "undone", not scored.
- One weekly email per address (all sites for that address), urgent notices unchanged (D81). Reason: the owner chose email for notices; a daily results email would mostly say "too early".
- Storage: `autopilot.results` (frozen baseline and verdicts per change) and `autopilot.reports` (one row per week and address, unique, so a retry never sends twice). Migration `0004_results.sql`, checked on local Postgres, not applied.
- Open for the owner: day and time of the weekly email, the address, and whether a monthly summary is wanted.
- Tradeoff: labels are directional (no randomised test); small pages will often read "too little search data". The email says so.

## D90 (2026-12-15): where jobs come from, and one site's turn
- Owner: "Continue building". The new system had every step except the two ends: nothing turned existing data into candidate jobs, and nothing ran the steps in order for a site. Both built offline; no AI call, no write, no deployment.
- Candidates (`src/autopilot/candidates.mjs`) come only from data the live system already stores: pages whose click-through rate is well below what the site normally earns at that position (Search Console, `ctrUnderperformers`), and crawler findings the first write route can fix (title, description, h1, structured data). Each candidate carries its evidence (number, period, source).
- Found with a free dry run on the three live sites' stored reports (`scripts/autopilot-candidates.mjs`, read-only): crawler findings on sign-in, sign-up and dashboard pages were becoming jobs. Rule added: a low or medium finding counts only on a page that shows in Search Console; high-severity findings always count.
- Dry-run result under report-only defaults: Excel Error Finder 12 candidates (10 picked, the daily job limit), AudioScriptor 0, Erudience 0. Erudience's search pages mostly rank below position 12, where a title change is not the lever, and its crawler findings are on pages outside the 80 page-query pairs the live system stores. So the first real jobs would land on Excel Error Finder, not Erudience, unless the owner wants otherwise.
- Caveat seen in the data: the top Excel Error Finder candidate's impressions come mostly from a search for a competitor's own site name, where a low click-through rate is normal. The candidate rule does not yet tell such searches apart; the agent and the second model see the evidence, and the gates still apply. Left as is; revisit after the first report-only jobs.
- One site's turn (`src/autopilot/cycle.mjs`): settings → candidates → planner (limits) → one job at a time through `runJob` → store the record and notices → a results entry for an applied change → brake: the site pauses at once at its failure limit and the remaining jobs do not start. A store failure throws, so no job runs after one whose record could not be written.

## D91 (2026-12-15): agencies, partners and clients in one portal (topic 6 draft), and the scheduler tick
- Owner: one system for Erudience, partner agencies, SEOs and developers to run their websites and their clients', with client pages showing each client their websites, what was done and notices; agents and schedules set up and connected.
- Checked first: the live portal already has agencies, staff roles, clients, client users by invite, client requests, share links, notifications and a daily digest (production: 2 agencies, 5 websites, 0 clients, 0 client users). So no new user system: topic 6 reuses it and adds what was missing.
- Added (offline): an agency Clients page over `agency_clients()`; `revoke_client_user()` (removing access was not possible before); a per-site Autopilot changes page over `autopilot_site_view()`, which shows clients only changes that went live and never cost, proposals or errors; share links never get it. The new system's tables stay service-role only; these are read functions with the same membership checks as the live portal.
- Scheduler: `cloud/autopilot/src/tick.mjs` runs each live site's turn from the stored reports (stop switch first, at most 3 sites per tick so a tick stays short, the rest next tick) and sends notice emails only when a sender and a recipient exist, marking them delivered after the send. Without Search Console rows, crawler findings alone count (an empty page set filtered every medium finding).
- Not done, each needs the owner's go: apply 0004 and 0005; publish the portal; a Worker cron calling the tick with real adapters and the Managed Agent (needs an Anthropic API key for the agent; the live Worker `seo-god` already holds one, and Cloudflare Workers AI is available on the account as a free option for low-risk text); the email sender.
- Tradeoff: one portal for agencies and clients keeps one set of database rules to get right, instead of two apps; the cost is that every page must check `mode` (agency or client), which the tests cover for the new pages.

## D92 (2026-12-15): the runner goes live idle, on Cloudflare, without the SDK, with Cloudflare email
- **Decision:** the new system runs as its own Worker `seo-autopilot-runner` beside `seo-god` (D75), hourly at :17, report-only, one site and one job per tick (sites rotate by hour). It stays idle until the owner adds `ANTHROPIC_API_KEY` and `SUPABASE_SERVICE_KEY`; I cannot read the existing seo-god secret values and do not ask for keys in chat.
- **Why no SDK in the Worker:** the deploy path available here is the Cloudflare API from a sandbox that cannot carry a ~580 KB bundle; a 150-line fetch client covering exactly the endpoints used (same paths, beta headers and cursor paging as the SDK) keeps it at 56 KB. Tradeoff: no SDK retries or typed errors; covered by tests with a fake fetch, not yet by a live call.
- **Email:** Cloudflare Email Service through a `send_email` binding from `notices@alerts.erudience.com` (that subdomain was already onboarded), so no email key is needed. Resend stays as a fallback when a key is set. `notify.erudience.com` is set up for Resend in a different Resend account, so it was not reused. A site only gets notices once its settings carry a `notify` address; none is set (the owner chooses).
- **Time limit:** a Worker's scheduled run ends at 15 minutes, so per-job minutes were lowered from the 20-minute default to 12 for the three sites. Lowering only; raising it would need a different host (e.g. a Durable Object or a queue consumer).
- **search.erudience.com:** a second name for the same portal; canonical stays seo.erudience.com so search engines see one site.
- **Rollback:** delete the Worker's cron (stops everything) or the Worker; migrations 0004-0006 only add tables and functions in `autopilot`.

## D93 (2026-12-15): how the system works for agencies, partners and clients (owner's answers)
- **Proposals:** both an Apply button and auto mode. In report-only, each checked change is a proposal the agency can Apply or Dismiss; in auto (only for a website connected through Cloudflare) it goes live at once. Apply re-reads the page and refuses if it changed since the proposal; proposals older than 14 days cannot be applied. Applied changes have Undo.
- **Settings:** agency owners and admins set mode, pause, the urgent-notice address and the weekly email for their websites; only platform admins (Erudience) set the daily AI amount. Agency members see but cannot change; clients never see settings.
- **Weekly email:** Mondays from 08:00 London time to agency staff and the website's client users. Clients get only what reached their site and its results (no cost, proposals or errors). One per address per week (`autopilot.reports`); a website can switch it off.
- **Billing:** decided later; AI spend is recorded per job and shown per website to the agency; Erudience's key pays in the pilot.
- **The watch (my proposal, inside the agreed topic 3 rule):** the 14-day result uses the live scorecard method (changed pages against the rest of the site); a clear loss is undone automatically; a 28-day loss is reported, not undone. Tradeoff: simpler than the per-page watch in `src/analysis/watch.mjs` and earlier than 28 days, but it needs the Google key on the runner.
- **How:** a click only records a request (`autopilot_request_action`); the hourly runner acts on it. That keeps every website write in one place (the runner, service role) with one audit trail. Cost: up to an hour's wait after Apply.

Deployment (2026-12-15 ~07:50 UTC, owner's go "Deploy all three"): 0007 applied, portal published, runner Worker updated; see CHANGELOG. No change to the decision.

## D94 (2026-12-15): settings for every website, Manchester through Cloudflare, IndexNow after changes
- **Settings:** every website gets a row, so the portal card and the runner see the same thing. A paused website gets mode off rather than a pause flag (the site itself is paused; "pause" stays the person's switch). The notice address defaults to the agency owner's account address: notices otherwise go nowhere, and the owner can change it in the portal. The daily AI amount stays empty, as agreed in D80 (only Erudience sets it).
- **Manchester:** same route as the other three (D85-D88): Cloudflare zone, every record copied DNS only, then nameservers, then proxy and edge after checks. Records were read from the public DNS because there is no Namecheap access; names were probed from the usual cPanel set, so a record with an unusual name could be missing. Mitigation: the copy keeps the same IP and TTL-independent records, and mail is checked right after the switch. Tradeoff: a short check window vs. waiting for Namecheap export access.
- **IndexNow:** topic 1 row 5 ("Indexing", Auto). Submitting only the pages a change touched, only when the live page actually changed, from the runner (one place that writes). The key file is served by the edge, so no file goes onto any website and it works on any stack (rule 4). One platform key: a key only proves control of the host, which the edge provides. Not Google (Google ignores IndexNow); stated in the docs, no claim of faster Google indexing. Deploying it changes what the live sites answer at one new path, so it waits for the owner's go.

## D95 (2026-12-15): Birmingham on, IndexNow live, which data sources to add next
- **Birmingham:** the owner says the site is live, so it runs like Manchester: report-only, proposals only, Cloudflare zone ready and waiting for the nameserver change. Its strategy in the live system stays unapproved until the owner approves it.
- **IndexNow:** deployed with one public platform key served by the edge Worker. It only helps once sites are proxied through Cloudflare (key file) and a change is applied (submission); Google does not use it.
- **Free sources worth adding, in order (proposal, not built):** (1) Search Console API per site (already in the research suite; needs the owner's service account added to each property: the biggest gain, real queries and pages); (2) Bing Webmaster Tools API (free key; Bing data also feeds ChatGPT search; also a second index check); (3) Chrome UX Report API + PageSpeed Insights API (free Google key; real-user Core Web Vitals); (4) Cloudflare Web Analytics / zone analytics (already on Cloudflare; bot and crawler hits, no extra script needed); (5) Google autocomplete, Wikidata and Knowledge Graph (free, already in the suite) for topic and entity work. All research-suite providers are so far tested with mocked responses only.
- **DataForSEO (opinion, prices unverified with the vendor):** pay-as-you-go, $50 minimum top-up that does not expire; third-party pages list SERP at about $0.60 per 1,000 pages (standard queue) to $2 (live), Labs about $0.012 per task + per item, Backlinks about $0.02-0.024 per task + per row, with a $100/month Backlinks minimum that one source says was dropped in July 2026. Strong for rank tracking, competitor keywords, backlinks and AI-search mentions, which the free sources cannot give. Proposal: keep it optional per agency (their key or our $50 balance with a daily cap), start with weekly rank checks for each site's top keywords; do not make the core depend on it (rule 6: users bring their own keys). Owner decides whether to fund a $50 balance.

## D96 (2026-12-15): which free sources the new system uses, and where they live
- **Built into the new runner, not seo-god:** the live system stays fixes-only (D75). The runner gets a weekly sources step and stores results in `autopilot.site_data`; the live system's existing reports (GA4, URL inspection, speed, priorities) are read, not duplicated.
- **Crawler visits from Cloudflare analytics** (free on every plan, no script on the site): the most useful new signal for AI search, because it shows whether ChatGPT, Claude, Perplexity and others can fetch the pages at all. Counted by user agent (verified-bot status is not on every plan); the report says so.
- **Bing Webmaster Tools:** queries and index health from a second engine that also feeds ChatGPT search. One key covers every site in the owner's Bing account.
- **Speed:** reuse seo-god's existing weekly PageSpeed + CrUX job; it only lacks `PAGESPEED_API_KEY`. Keyless calls share a quota and answered 429.
- **Not added:** Google autocomplete as an automatic tool (terms restrict automated queries; stays opt-in in the CLI); Wikidata / Knowledge Graph (no job uses entity data yet); Cloudflare Web Analytics beacon (adds a script to every page: a website change for the owner to decide, with consent implications on AudioScriptor).
- **Tradeoff:** the runner reads about 0.5 MB of reports per tick (5 sites); fine for a Worker, revisit if the number of sites grows (pass only the job's site).

## D97 (2026-12-15): crawlers get a kept copy at the edge instead of the host's 429
Context: the owner asked to allow Meta AI and to ask Hostinger to loosen its rate limit. Meta AI was already allowed; the host refused 614 of its 993 fetches in a week with 429. Hostinger offers no API for that limit, and a support request may not be granted or may not last.
Decision: the edge Worker keeps a copy of public HTML pages for crawlers only (known search-engine and AI user agents, GET without cookies or credentials, 200 HTML without Set-Cookie, private or no-store). Fresh for 10 min (`CRAWL_CACHE_SECONDS`), kept 24 h and served only when the origin answers 429 or 5xx or fails. People always get the origin. The system's SEO changes are applied to each copy as it is served, so undo timing does not change. Off switch: `CRAWL_CACHE=off`.
Tradeoffs: a crawler may see a page up to 10 min old (24 h old only while the origin refuses it); the cache is per Cloudflare data centre, so first fetches in each location still reach the origin; user-agent matching trusts the claimed name (same as the D96 report), which is harmless here because only public pages are kept. The Hostinger support request still helps, so the owner sends it.

## D98 (2026-12-15): what the weekly email says about crawlers and Bing
Decision: one short block per site after the results. Everyone sees crawler fetch totals (search engines, AI assistants) and Bing clicks and impressions; agency staff also see the most active crawlers with refused or failed fetches, up to 3 pages that answered crawlers with errors, the main crawlers not seen, and Bing crawl errors and index count. Data older than 14 days, missing or failed is left out of client emails and named as "could not be refreshed" for agency staff. Bing query lists stay out of the email (portal only). SEO-tool crawlers (Ahrefs, Semrush) are left out of the "most active" line: they are not an audience.
Tradeoff: the crawler window is the data's own 7 days (fetched weekly), which may not match the email's Monday-to-Sunday week exactly; each line states its own dates.

## D99 (2026-12-15): which crawler problems are told the same day
Decision: an urgent notice (`crawler-alert`) when, over the stored 7 days, Google, Bing, ChatGPT, Claude, Perplexity, Gemini/Google AI, Meta AI, Apple or DuckDuckGo were refused or failed on at least 20% of at least 20 fetches; when Google or Bing got 3 or more server errors; or when Google fetched nothing while other crawlers did. One notice per site per weekly refresh, text quotes the numbers, dates and up to 3 failing paths. SEO-tool crawlers never alert.
Why: Meta AI was refused on 62% of its fetches for days before anyone saw it; the weekly email alone would still be up to 7 days late. Thresholds keep small sites quiet (a handful of 404s is normal).
Tradeoff: it can only alert as often as the data refreshes (weekly, more often after a failed refresh); a check every tick would need more Cloudflare calls. Not seeded by hand from last week's data, because that data predates the D97 crawler cache.

## D100 (2026-12-15): Meta AI is refused by Hostinger by user agent, not by load
Finding: Hostinger answers 429 to Meta's AI crawler (`meta-externalagent/...`) on every Hostinger-hosted site of the owner, even at a few requests a minute, while other crawlers pass. The D97 crawler cache keeps only 200 answers, so it cannot fix this.
Options (owner decides): (1) Hostinger support lifts or relaxes the limit for `meta-externalagent` on the account; message text below. (2) The edge Worker forwards Meta's requests to the origin under a different user agent. This works around a control the host set on purpose, may breach its terms, and is not built.
Message for Hostinger (hPanel → Help): "Hello, on hosting account u579290830 your servers answer HTTP 429 to every request from Meta's AI crawler (user agent meta-externalagent/1.1) on erudience.com, excelerrorfinder.com and audioscriptor.com, even at a few requests a minute, while Googlebot, GPTBot, ClaudeBot and PerplexityBot are served normally. We want Meta AI to read these public sites. Could you remove or raise the limit for meta-externalagent on this account? The sites sit behind Cloudflare, which now keeps copies of pages for crawlers, so the load on your server stays low. Thank you."

## D101 (2026-12-15): owner chose both: ask Hostinger, and forward Meta's requests at the edge now
The owner approved emailing Hostinger from their Gmail and switching on the edge workaround. The edge states who it is in the forwarded user agent (`SEO-Autopilot-Edge/1.0; on behalf of meta-externalagent`) rather than posing as a browser; it applies only to Meta's two AI agents and to GET/HEAD. Risk accepted by the owner: it works around a limit Hostinger set. Plan: switch it off (`ORIGIN_UA_REWRITE=off`) if Hostinger lifts the limit or objects.

## D102 (2026-12-15): keep the Meta forwarding permanently; match Meta's browser-style agent
Hostinger says its automated-traffic limiter cannot be raised per site or plan, so `ORIGIN_UA_REWRITE=on` is the lasting fix while the sites stay on Hostinger. Meta also crawls with a browser-style agent that contains `meta-externalagent/1.1`; D101 only matched agents starting with it, so those requests still got 429. The match is now anywhere in the agent, still GET/HEAD only and only Meta's two AI agents. Tradeoff unchanged from D101: the edge presents a stated edge agent to the owner's own host for Meta's requests. Alternative if the owner prefers: move the sites to a host without this limiter.

## D103 (2026-12-15): the portal shows what the hourly worker still needs
The owner kept asking what is left; most of it is secrets on the runner. The runner's public `/health` already named missing secrets, so the portal now reads it (CORS) and shows a setup card to platform admins only. Names only, never values; the last tick's time is the only database value exposed. Alternative considered: store health in the database from the runner, rejected because the runner cannot write without the very key that is missing.

## D105 (2026-12-15): agencies pay Erudience by card through Stripe; plan + extra websites + AI above an allowance
Owner: "Agency also now use our systems and pay us"; answers: Stripe card payments now, USD, keep running and bill the extra when the AI allowance is used up, and "suggest some packages and prices". Design: prices are data (`autopilot.plans`, set by platform admins in the portal), not code, so the owner can change them without a release. A plan = monthly price, websites included, a fee per extra website, an AI allowance in cents, and a markup on AI above the allowance. Stripe Checkout (subscription mode) takes the card: the plan price (quantity 1), an extra-website price (quantity = websites above the plan at checkout) and a metered AI price on a Stripe Billing Meter (1 unit = 1 cent of AI cost; the unit price carries the markup, e.g. 1.3 cents for 30%). The runner reports the new part each hour with an idempotent identifier (org, period, total). Webhooks (signature checked, HMAC-SHA256, 5 min) keep status and the period; the Stripe Customer Portal handles cards and invoices. An agency can also be put on a plan by hand ("manual", invoiced outside Stripe). Tradeoffs: AI cost is measured from our own records (`job_costs` + `autopilot.jobs.usd`), which are estimates from token counts, not the provider's invoice; the extra-website quantity is set at checkout and does not follow later site additions yet (open item); any agency member can start Checkout (not only owners). No live Stripe products, prices or meter exist until the owner approves the prices and picks the Stripe account. Suggested packages (not approved) are in the 2026-12-15 D105 CHANGELOG entry.


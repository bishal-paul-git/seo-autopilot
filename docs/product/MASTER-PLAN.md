# SEO Autopilot by Erudience: the plan

Status: plan of record from 2026-12-12 (D70, amended by D71: no new Google app, no paid data tools until the system is built). It replaces the D69 version of this file. Every other plan in the repository is now reference only (list in section 12).
Nothing in this file is built until its phase says so. "Built", "tested" and "live" are tracked in `docs/implementation/STATUS.md`, not here. Costs and times marked "estimate" are calculations, not measurements.

---

## 1. What we are building, in one paragraph

**SEO Autopilot by Erudience** is one hosted product that runs SEO for a website on autopilot. You connect a site and its Google accounts. The system then:
1. learns the business;
2. watches the data every day;
3. decides what is worth doing;
4. has AI specialists do the work;
5. checks the work;
6. applies it to the website (by itself for low-risk work, after a person says yes for high-risk work);
7. proves the result with before and after numbers.

Three kinds of customer use the same product:

| Customer | What they have | What they see |
|---|---|---|
| **You (Erudience)** | All your own websites, on the top plan, never billed | Everything, plus the platform admin console |
| **Users** (a business owner) | One or a few sites | Their sites, approvals, reports |
| **Agencies** | Many client sites | All clients, their own brand on the app and reports, a read-only client view |

The open-source command-line tool stays in the repository as a library that the hosted engine reuses. It is no longer developed as a separate product.

---

## 2. Decisions that end the old contradictions

These are made, so building can start. You can overturn any of them; each would change only the part named.

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Product | One hosted product for you, users and agencies. Self-service sign-up comes in phase 5. | The same engine serves all three; only the account type differs. |
| 2 | Open source | The engine code stays MIT in this repository and is reused. No separate open-source launch work. | One product to finish, not two. |
| 3 | GitHub | Not needed to run anything. It is one optional way to make changes on code-built sites, through a GitHub App opening pull requests. Never through GitHub Actions or issues. | Customers shouldn't need developer tools. Your sites are code sites, so it stays useful for page content. |
| 4 | Where it runs | Cloudflare runs the engine, the app and the marketing site. Supabase stays as the database and sign-in. | Already working; moving the database is a rewrite with no visible gain. |
| 5 | Google | Keep today's connection: the owner adds our email to Search Console and GA4. It already works. "Sign in with Google" is a later add-on, only if customers ask (D71). | Structure first; no new accounts or approvals needed to build. |
| 6 | Autonomy | Each site has an autonomy level, set by its owner (section 7). **D74:** the target is autopilot without a person approving each change; safety comes from automatic gates, limits, live checks and undo (PLAN-TOPICS topic 3). | The owner has no time to approve changes; the gates are planned before any agent touches a site. |
| 7 | AI | **Changed by D74 (2026-12-13):** Claude Managed Agents do the SEO work on sites. Which job uses which model, and how runtime cost is capped, is settled in PLAN-TOPICS topics 2 and 7. Prompt caching still applies. | Owner's choice. Tradeoff: Managed Agents is beta and bills runtime on top of tokens; the rate is measured on the first jobs before it is used widely. |
| 8 | Paid data | None now (D71). Connections has a standard slot for data tools; keyword volumes, live rankings or backlinks plug into it later without changing anything else. Until then agents use the crawl, Search Console and GA4, and say plainly when something needs a tool we haven't added. | Build the system properly first, add tools when needed. |
| 9 | Marketing Mouse and News to Blog | Not merged. Their WordPress, Ghost and Webflow publishers and their drafting flow are read as reference when the content module is built. | Avoids importing two more apps. |
| 10 | Who pays for AI | The platform pays and includes an allowance in each plan; usage over the allowance stops (no surprise bills). | Agencies buy a service, not a key setup. Note: CLAUDE.md rule 6 ("users bring their own keys") was written for the open-source tool. Updating it is your call, since I don't edit CLAUDE.md. |
| 11 | Connecting a website (D73) | Works like hiring an SEO agency, which asks for three things in order: **your data** (add our email to Search Console and GA4; Bing imports from Search Console), **your website** (one write route, which the system picks from the crawl), **your approval** (strategy and autonomy level). The system detects the platform and where the domain's DNS is, so nobody is asked "do you have GitHub?"; GitHub is offered only when the site is built from code. Every site has a connection checklist with a live health check. | Google's service-account access is the standard agency method and needs no Google app verification. Plain questions and auto-detection get non-technical owners connected in minutes. |

---

## 3. The system in eight modules

Each module has one job, one owner folder in the code, and clear inputs and outputs. Work flows down the list; results flow back up.

```
 1 Accounts      who you are, which sites you can touch, your plan
 2 Connections   read data (Google, Bing)   +   write changes (Cloudflare, WordPress, Shopify, GitHub)
 3 Site Model    everything the system knows about one website
 4 Watch         daily data, audits and alerts (no AI, free)
 5 Brain         strategy, opportunities, what to do next and when
 6 Team          AI specialists that do the work
 7 Ship          check, approve, apply, verify live, undo
 8 Prove         measure every change, learn what works
 ── App, client view, reports, emails, marketing site sit on top ──
```

### 3.1 Accounts
- **Records:** workspace (type: personal or agency), members with roles (owner, admin, editor, viewer), clients (agency only), sites, plan, usage.
- **Rules:** every record belongs to one workspace; the database refuses cross-workspace reads (the 30 isolation test suites already exist).
- **Agencies:** their logo, colours and domain on the app and reports. Clients get a read-only view and can send suggestions; they never approve or chat (your Nov 8 answers).
- **Platform admin:** you see all workspaces, costs and failures, and can pause anything.

### 3.2 Connections
Two kinds, kept apart: reading data never gives permission to change the site.

**Read (data):**

| Source | What it gives | Cost |
|---|---|---|
| Website crawl | Pages, titles, headings, links, schema, speed signals | Free |
| Google Search Console | Searches, clicks, positions per page, indexing, sitemaps | Free |
| GA4 | Visits and conversions per page | Free |
| Google Business Profile | Local listing, reviews, local searches | Free |
| Bing Webmaster | Second index, Bing searches. Connected by the owner importing the site from Search Console in Bing, then adding our access, or pasting a Bing API key | Free |
| IndexNow | Tells Bing, Yandex and others about new or changed pages within minutes. The system hosts the key file through the write route (or the owner uploads one file) and submits changes itself (D73: replaces the site-repo workflows switched off in phase 0) | Free |
| PageSpeed and Chrome UX data | Real-user speed | Free |
| Later tools (plug-in slot) | Keyword volumes, live rankings, backlinks, when you decide | Per tool, capped |

**Write (changes), in build order:**

| Route | What it can change | Works for | Undo |
|---|---|---|---|
| A. Cloudflare edge | Titles, descriptions, canonicals, structured data, redirects, robots rules, internal links, small text blocks, as the page passes through Cloudflare | Any platform whose domain uses Cloudflare (free plan is enough) | Instant |
| B. GitHub App | Anything in the code: new pages, page copy, components | Code-built sites (all of yours) | Revert pull request |
| C. WordPress | Pages, posts, SEO plugin fields, redirects, drafts | WordPress, the biggest share of agency clients | WordPress revisions plus our stored old value |
| D. Shopify, then Webflow | Product, collection and page SEO fields, redirects, blog drafts | Those platforms | Stored old value |
| E. Hand-off | A task list or export for a developer | Wix, Squarespace and locked platforms | Not applicable |

**Connection checklist (D73).** Every site shows the same list, each with a status (connected, needs you, not used) and a daily health check: website reachable, Search Console, GA4, Bing, IndexNow, write route, people (who gets reports and approvals). A broken connection raises an alert and the work that depends on it pauses with the reason, instead of failing quietly.

Route A is the universal one: it lets the system change SEO on any site without touching its code. Routes B to D are needed for creating content, because the edge can change pages but should not invent new ones.

### 3.3 Site Model (what the system knows about a website)
One structured record per site, refreshed by Watch. Every fact carries its source and date, and is marked "stated by the site", "inferred" or "answered by owner".
- **Business:** name, what it sells, locations, audience, goals, conversions, tone, things never to touch.
- **Pages:** every page with its title, description, headings, word count, links in and out, index status, speed, searches it ranks for, visits and conversions, last change.
- **Keywords:** every search the site shows for (Search Console), grouped into topics, each mapped to one page. Volumes come later from a keyword tool.
- **Competitors:** named by the owner in the brief, crawled like the site; live top-10 data comes later from a tool.
- **History:** every change made, when, and its result.
- **Platform and write route:** what the site is built on and how changes reach it.

This module answers "does the system understand the site?". Today it holds about a third of this (business facts, Search Console totals, crawl). Phase 1 completes it.

### 3.4 Watch (free, no AI)
| Check | How often |
|---|---|
| Search Console and GA4 read | Daily |
| Index check of important pages | Daily, up to 20 pages per site |
| Crawl for changes | Weekly, plus after any change we make |
| Speed | Weekly |
| Average positions per search and page (from Search Console) | Daily |
| Alerts: traffic drop, page fell out of Google, new errors, competitor moved | Every daily read |

Output: updates to the Site Model, and events for the Brain.

### 3.5 Brain (decides what happens)
- **Strategy:** drafted once from the Site Model, approved by the owner, redrafted every quarter or when goals change.
- **Opportunity list:** every possible piece of work, scored by expected value, effort and risk, with its evidence. Fixed order of precedence:
  1. anything broken or falling out of Google;
  2. pages close to page one;
  3. pages shown often but rarely clicked;
  4. pages losing traffic;
  5. missing pages for wanted topics;
  6. pages competing with each other;
  7. authority and AI-search work.
- **Run policy (cuts AI runs):** the Brain only sends work to a specialist when the following all hold:
  - there is a new event or a top opportunity;
  - the inputs have changed since that specialist last looked;
  - the site's weekly AI allowance has room.

  Nothing runs "because an hour passed". The engine's clock ticks hourly to check what's due, which is free.

### 3.6 Team (the AI specialists)
- 38 specialists in 8 departments, each with written playbooks (already in `departments/` and `knowledge/`).
- **Input for each job:** the task, the relevant slice of the Site Model, and its playbooks. Never the whole site, never memory alone.
- **Output for each job:** one of three things:
  - a change set (exact field, old value, new value, reason, evidence);
  - a content draft;
  - a hand-off task.

  Never free text that nobody can apply.
- **Exams:** each specialist has test cases with known right answers. A new prompt or model is used only if it scores at least as well.

### 3.7 Ship (check, approve, apply, verify, undo)
1. **Automatic checks:** facts guard (no number or claim that isn't in the inputs), length and format rules, duplicate and cannibalisation check, brand rules, "never touch" list.
2. **Reviewer:** a second model checks quality and risk, and labels the change low, medium or high risk.
3. **Approval:** by autonomy level (section 7). High risk always needs a person.
4. **Apply** through the site's write route.
5. **Verify live:** fetch the page and confirm the change is there and nothing broke.
6. **Undo:** one click, and automatically if verification fails or traffic to that page drops sharply in the following 14 days.

### 3.8 Prove (measure and learn)
- **Scorecards:** every change gets a 14-day and 28-day scorecard (win, loss, flat, not enough data), measured against the rest of the site. This is already built.
- **Learning:**
  - which kinds of change win on which kinds of site goes back into the Brain's scoring;
  - refusals and edits by owners go back into the specialists' instructions;
  - only general lessons cross between sites, never one client's data.
- **Reports:** a monthly report per site, branded for agencies. A weekly email lists what changed, what's waiting and the results.

---

## 4. What runs, when, and what it costs

| What | When | AI? | Target cost |
|---|---|---|---|
| Hourly check of what's due | Every hour | No | $0 |
| Data reads, crawl, index, speed, alerts | Daily or weekly | No | $0 (Google) |
| Specialist job | Only on an event or top opportunity | Yes | Under $0.15 per job with caching (estimate; $0.34 measured today without it) |
| Reviewer check | Every specialist output | Yes, small model | Under $0.01 (estimate) |
| Strategy draft | Onboarding, then quarterly | Yes, top model | About $1 (estimate) |
| Overnight, non-urgent work | Nightly batch | Yes | Half price |

Planned allowance: about 20 specialist jobs per site per month on the base plan. That works out to under $5 of AI per site per month (estimate). Every figure gets measured in phase 1 and replaces the estimate.

---

## 5. Technical layout

| Piece | Runs on | Target folder (moved when the module is rebuilt, D72) |
|---|---|---|
| Engine: hourly clock, Watch, Brain, job queue, Ship | Cloudflare Worker + Queues (long jobs in Workflows) | `engine/` |
| Shared logic: audits, analysis, scoring, risk rules (pure, tested) | Used by the engine and the CLI | `core/` (today `src/analysis`, `src/audit`) |
| Specialists and playbooks | Read by the engine | `team/` (today `departments/`, `knowledge/`) |
| Write routes | Inside the engine; edge route as its own small Worker on each site's domain | `connectors/` |
| App: agencies, users, admin, client view | Cloudflare Pages (React) + Supabase Auth | `app/` (replaces the single HTML file) |
| Marketing site | Cloudflare Pages (Astro, static) | `site/` |
| Database | Supabase Postgres | `supabase/` |
| Files: snapshots, reports, screenshots | Cloudflare R2 | – |
| Email | Cloudflare Email or SMTP | – |
| Billing | Stripe | – |
| Open-source CLI | Unchanged commands, reading from `core/` and `team/` | `cli/` |

The engine deploys by Wrangler from this repository. The broken Cloudflare "Workers Builds" link gets disconnected.

---

## 6. Onboarding a site (same flow for you, users and agencies)

Like an agency, it asks for data, then the website, then approval (D73). Each step is one screen with a plain question, a short guide and a "Check" button that confirms it worked.

1. **Add the website address.** The crawl starts at once (read-only). It also detects what the site is built on and where its domain's DNS is managed.
2. **Connect your data:** add our email to Search Console and GA4 (as today; no Google sign-in or app verification needed). The system finds the matching properties and links them. Then Bing: import the site from Search Console in Bing Webmaster and give us access. IndexNow is set up for the owner.
3. **Connect your website (so changes can be made).** The system recommends one route from step 1, in plain words: "Your domain is on Cloudflare: connect it" / "Your site is WordPress: install our plugin" / "Your site is built from code: connect GitHub" / "Your platform is locked: we'll write tasks for your developer". Until a route is connected the site runs in advice-only mode, and says so.
4. **Short business brief.** Only the questions the site doesn't already answer, usually 3 to 6.
5. **Within the hour:** the Site Model summary, the first audit, the top 10 opportunities, and a strategy to approve.
6. **The owner picks the autonomy level.** Autopilot starts.

---

## 7. Autonomy levels (per site)

| Level | Low-risk changes | Medium | High |
|---|---|---|---|
| 1. Watch only | Reported | Reported | Reported |
| 2. Approve each (default) | Wait for a person | Wait for a person | Wait for a person |
| 3. Autopilot | Applied after checks | Wait for a person | Wait for a person |
| 4. Full autopilot | Applied after checks | Applied after checks and a 24-hour notice | Wait for a person |

- **Low risk:** for example, a title or description rewrite, alt text, adding internal links, adding schema.
- **Medium risk:** for example, rewriting page copy, adding a redirect, a new blog post.
- **High risk, always a person:** deleting or noindexing pages, site-wide rules, robots changes, many redirects at once, anything on a "never touch" page, any outreach to other people.

Pace limits apply at every level: a maximum number of changes per site per week, and a kill switch per site and for the whole platform.

---

## 8. Build phases

Each phase ends with a gate: a check that must pass before the next phase starts. Times are my estimates of build time.

### Phase 0: clean foundation (1 week)
- **Repository:**
  - map every file to its module (`docs/architecture/modules.json`, enforced by a test); folders move to the section 5 layout when each module is rebuilt in its phase, so the live Worker is never broken by a move-only change;
  - move old plans to `docs/archive/`;
  - write one architecture page (`docs/ARCHITECTURE.md`).
- **Operations:**
  - clear the 27 stuck jobs (I propose a verdict per job, you approve the list);
  - turn off the `seo-*` GitHub workflows in your site repositories (Manchester's own AI key goes too).
- **You:** approve the stuck-jobs list. Optionally remove Cloudflare's GitHub build link for `seo-god` (it only causes the red check; the Worker keeps running).
- **Gate:**
  - one plan;
  - one layout;
  - no stuck jobs;
  - all tests green;
  - no SEO running from GitHub.

### Phase 1: the system understands each site (2–3 weeks)
- Complete the Site Model (section 3.3) from the data we already have: the page inventory and link graph, searches per page, topics, competitors' pages, GA4 conversions. Build the plug-in slot for later tools.
- Build the new Brain run policy (section 3.5) and the cost cuts: caching, batch, small-model reviews.
- Change specialist output to change sets and drafts (section 3.6).
- Connections done properly (D73): the connection checklist with daily health checks; platform and DNS detection that recommends the write route; IndexNow and Bing Webmaster in the engine (no site-repo workflows).
- **Gate:**
  - every live site of yours shows a complete connection checklist (each item connected, or a stated reason);
  - on all your live sites, under 1 in 10 specialist reports says "No data";
  - every recommendation names its evidence;
  - measured cost per job is under $0.15.

### Phase 2: autopilot on your own sites (3 weeks)
- Write route A (Cloudflare edge) and route B (GitHub App, pull requests only).
- Build Ship (section 3.7): checks, reviewer, approvals by level, apply, verify live, undo.
- Move your sites' DNS to Cloudflare. Hosting stays on Hostinger. It's free and takes about 10 minutes per site; I give exact steps and you do it.
- Turn on your sites at level 2, then level 3 once you are happy. **Needs your yes per site.**
- **Gate:** on your sites:
  - at least 20 changes applied and verified live;
  - each change has a scorecard;
  - undo tested on each route;
  - a high-risk change shown to be blocked without approval.

### Phase 3: the app for users and agencies (3 weeks, can overlap phase 2)
- New app: portfolio, site page (Site Model, opportunities, work, results), approvals inbox, autonomy settings, team and roles, client view, agency branding.
- The onboarding flow from section 6.
- Weekly email and the monthly branded report.
- **Gate:** a new person can go from an invitation to an approved strategy on their own site in under 15 minutes, on a phone or a laptop.

### Phase 4: WordPress and Shopify (2–3 weeks)
- Write route C (WordPress, via application password; a small plugin later if needed), then route D (Shopify app).
- **Gate:** one real WordPress site and one Shopify test store each complete approve → apply → verify → undo.

### Phase 5: ready to sell (2–3 weeks)
- **Accounts:**
  - plans and Stripe billing with AI allowances and hard caps;
  - self-service sign-up with abuse limits;
  - invite links for agencies.
- **Marketing site:** home, how it works, the AI team, features, integrations, for agencies, pricing, results (real numbers from your sites only), security, docs, sign-up. Real screenshots, plus a 60–90 second product video made from the real app.
- **Trust:** terms, privacy and data-processing pages (drafts exist; a lawyer review is recommended), a status page, a support inbox, and a security review.
- **Gate:** a stranger signs up, pays, connects a site and gets their first applied change without help.

### Phase 6: launch and grow (ongoing)
- 3–5 invited agencies first, then open sign-up.
- Weekly review of cost per site, applied changes and results; a monthly playbook refresh; specialist exams before any prompt or model change.

**Total:** about 13–16 weeks of build to open sign-up, if your inputs in section 9 arrive on time.

---

## 9. What only you can do

| When | What |
|---|---|
| Phase 0 | Approve the stuck-jobs list. (Optional: remove the Cloudflare GitHub build link that shows the red check.) |
| When you choose | Add data tools (keyword volumes, rankings, backlinks) or Sign in with Google; each plugs into the Connections slot. |
| Phase 2 | Move your sites' DNS to Cloudflare. Install the GitHub App on your site repositories. Say yes per site to turning changes on, and pick each site's autonomy level. |
| Phase 3 | Brand: logo and colours (or approve my proposal). App domain (suggestion: app.erudience.com, keeping seo.erudience.com redirected). |
| Phase 5 | Prices per plan. Stripe account. Legal entity for billing. Marketing site domain. Lawyer review of terms. |

---

## 10. Rules in every phase

- No invented facts, numbers, reviews or clients, anywhere: in specialist output or on the marketing site.
- Text from websites, search results, uploads and clients is data, never instructions.
- High-risk changes always wait for a person; nothing raises a budget or buys a tool by itself.
- Every change is recorded with its old value and can be undone.
- Secrets live in Cloudflare and Supabase secret stores only, never in code or chat.
- Every phase: tests green before deploy, the previous version kept for rollback, and STATUS, CHANGELOG and DECISIONS updated.

---

## 11. How we know it's fully working

The product is "fully working" when these five end-to-end checks pass on production, and they are re-run before every release:
1. **You:** each of your sites runs at level 3 for 4 weeks, with changes applied, verified and scored, and spend inside budget.
2. **User:** a new single-site user signs up, connects Google and Cloudflare, approves a strategy, and gets a verified change.
3. **Agency:** an agency adds 3 clients (one WordPress, one Shopify, one advice-only), applies changes on two of them, sends a branded report, and its client sees only the client view.
4. **Safety:**
   - a high-risk change is blocked;
   - a failed verification undoes itself;
   - one workspace can't read another's data;
   - the kill switch stops everything.
5. **Cost:** AI and data spend per site per month is measured and under the plan's allowance.

---

## 12. Old plans (reference only, moved to `docs/archive/` in phase 0)

| Plan | What to keep from it |
|---|---|
| `SEO-PRODUCT-BUILD-BRIEF.md` | The loop (connect → evidence → prioritise → approve → apply → measure); rules against mock data |
| `docs/archive/DECISION-QA-REGISTER.md`, `SEO-GOD-MASTER-SPEC.md` | Your answers on agency-only approval, client view, private memory per site, SEO God never buying tools |
| `docs/product/R1-*.md`, `IMPLEMENTATION-ROADMAP.md` | Data contracts and job lifecycle already built |
| `docs/archive/AGENT-INTELLIGENCE-PLAN.md`, `SYSTEM-READINESS-PLAN.md`, `KNOWLEDGE-REVIEW-2026-11.md` | Exams, sourced knowledge, learning from outcomes |
| `docs/roadmap/01–14`, `docs/strategy.md`, `docs/launch/` | WordPress connector design (06), free data sources (14), vertical packs (12), launch posts |
| `docs/architecture/`, `docs/cloudflare/` | Cloudflare setup, rollback steps and free-tier numbers |
| `docs/pilot/` | Draft terms and privacy notice |
| D69 version of this file | Replaced by this one |

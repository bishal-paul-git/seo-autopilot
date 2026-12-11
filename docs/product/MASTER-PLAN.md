# Master plan: Erudience SEO Autopilot, a managed AI SEO team for agencies

Written 2026-12-11 after a full check of the repository, production database and earlier plans. This is the **one plan of record**. The older plans (listed in §9) become reference material; where they disagree with this file, this file wins.

Labels used: **measured** (read from production or a test run), **estimate** (my calculation, not yet observed), **decision** (the owner chooses).

---

## 1. Short answers

**Does the system have a clear goal and structure?** Not yet. The engine works, but the product around it does not.
- There are six overlapping plans: the build brief (phases 0-6), the readiness plan (0-8), the implementation roadmap (workstreams A-F), roadmap briefs 01-14, the SEO God master spec and the R1 documents. On top of those sit 68 recorded decisions.
- Two products share one repository:
  - an open-source command-line tool that runs on GitHub Actions inside each website's repository;
  - a hosted service (Cloudflare Worker + Supabase + portal).
- Nobody outside could say in one sentence what is being sold, to whom, or for how much.

**Does it work?** The engine does. The value loop does not.
- It plans and runs every hour without errors.
- It produces advice that a reviewer and a fact-checker check.
- But the advice is often thin ("No data"), because agents can't see search results, current page titles or the site's link structure.
- No advice is ever applied to a website, so the system has no results to show a buyer.

**What this plan does:**
1. Fixes the goal.
2. Moves all running onto Cloudflare, with no GitHub needed for client sites.
3. Feeds the agents real data and closes the loop: advice → approve → apply → measure.
4. Gives the product its own brand, portal and marketing site.
5. Prepares billing and a paid pilot for agencies.

## 2. Where the system is today (checked 2026-12-11)

### Running in production (measured)
| Part | State |
|---|---|
| Cloudflare Worker `seo-god` | Runs every hour. 120 runs in the last 5 days; the last one was today at 22:00 UTC. The D68 trial had 261 runs with 0 errors. |
| Sites | 5: Erudience, Excel Error Finder, Manchester and AudioScriptor are live; Birmingham is paused. All live sites have a **$0 AI budget**, so only free checks run (crawl, Search Console, index status, speed). |
| Accounts | 1 user (the owner). No outside agency or client yet. |
| Jobs, all time | 559 completed, 17 escalated, 10 awaiting approval, 10 cancelled, 1 rejected. |
| AI spend | $22.24 in production plus $6.15 on agent exams. A specialist run costs about $0.34 on average (D68 trial). |
| Portal | seo.erudience.com. Single-file app (230 KB HTML) on Hostinger with sign-in, portfolio, approvals, agent pages, live pipeline, connections and a request-an-invite landing section. |
| Data | Search Console (28-day pages, queries and pairs; URL inspection for 20 pages a day), PageSpeed, crawl. GA4 linking is built but no property is confirmed. |
| Agents | 38 specialists in 8 departments, 30 playbooks and 7 shared skills. Every AI output is reviewed, and content and high-risk work also goes to a fact-checker. |
| Safety | Website changes are off. High-risk work waits for a person. There are budgets per site per day and a pause switch. |

### Not working, or missing
1. **Agents lack data.** They are missing live Google results, keyword volumes, current titles and descriptions, the sitemap and the internal link graph. Most D68 reports started with "No data".
2. **The loop is open.** Approved advice is never applied. The only path to apply it is a GitHub pull request, which works only for sites built from code. The one title test (Excel Error Finder) was never published.
3. **GitHub is still used to run SEO on sites.** Excel Error Finder and Manchester have 7 `seo-*` workflows each, using Actions minutes. Manchester also has its own AI key, so its spend is not in our records.
4. **Higher AI cost than needed.**
   - No prompt caching: the playbooks are re-sent in full on every run.
   - No Batch API: overnight work could cost half.
   - Opus does every job, including simple checks.
5. **No brand and no product site.** The portal is a single file; there is no marketing site, no screenshots and no video.
6. **Not ready to sell.** No billing, no final terms or privacy pages, no email sending (SMTP not set), no usage quotas.
7. **Housekeeping** (owner's items):
   - A stale Cloudflare "Workers Builds" connection fails on every PR.
   - The `scan` and `notify` functions run old code.
   - The portal was not republished after #90.
   - 27 jobs are waiting (17 escalated, 10 awaiting approval).

## 3. The goal

> **Erudience SEO Autopilot is a managed AI SEO team that agencies run under their own brand. It connects to each client's Google Search Console, Analytics and website, finds the work worth doing, does it once a person approves, and proves the result in clicks.**

- **Customer:** small and mid-size SEO, web and marketing agencies with 5 to 50 client websites. Later, in-house teams.
- **What they buy:** a done-for-you SEO team with no setup, no GitHub, white-label reports and approvals.
- **Proof before selling:** the owner's own sites, with real before and after numbers, never invented ones (rule 2 in CLAUDE.md).
- **Not in scope:**
  - backlink outreach on autopilot;
  - publishing without a person's approval on high-risk work;
  - promised rankings.
- **Open source:** the command-line engine stays MIT and is our credibility and lead source. The hosted, managed service is the paid product. One repository, two clearly separated surfaces (see §4).

## 4. Target structure

### 4.1 One system, three surfaces
| Surface | Who uses it | Where it runs |
|---|---|---|
| **Marketing site** (brand, features, pricing, request access) | Prospects | Cloudflare Pages |
| **Agency portal** (portfolio, approvals, reports, client view, white-label) | Agencies and their clients | Cloudflare Pages + Supabase Auth |
| **Engine** (scheduler, data jobs, agents, apply and verify) | No one directly | Cloudflare Worker + Queues/Workflows; Supabase Postgres |

The open-source CLI stays in `src/` and keeps working for developers. It is no longer how our customers run.

### 4.2 Cloudflare-first, no GitHub for running
- **Scheduling and jobs:**
  - The Worker cron stays.
  - Long jobs (full crawls, multi-step agent work) move to Cloudflare Queues or Workflows, which retry and never time out the hourly tick.
  - Reports, snapshots and screenshots go to R2.
- **Database and sign-in:** Supabase stays.
  - Moving to D1 would be a rewrite of 33 migrations and the security rules, with no benefit a customer can see.
  - I recommend against it now. We can revisit it if Supabase cost or limits ever bite.
- **Applying changes without GitHub** (all three behind approval, all with rollback):
  1. **Cloudflare edge SEO.** For any site whose domain is on Cloudflare, a Worker route rewrites titles, descriptions, canonicals, schema, robots rules and redirects as the page passes through (HTMLRewriter).
     - No code access is needed.
     - A change goes live in seconds and is undone with one click.
     - This is the fastest way to close the loop on all four of the owner's sites, if their DNS is on Cloudflare (**to check**).
  2. **CMS connectors:** WordPress first (application password), then Webflow and Shopify.
  3. **GitHub pull request:** only for agencies that want code changes. Optional, never required.
- **GitHub Actions:**
  - Remove the `seo-*` workflows (and Manchester's AI key) from site repositories once the hosted engine covers them.
  - Our own repository still uses GitHub for source code and tests. That is normal and costs little.
  - The Worker deploy can run from Wrangler instead of Actions if you prefer.

### 4.3 AI agents: what runs where
I recommend a **hybrid**, not moving everything:

| Work | Runs on | Why |
|---|---|---|
| Routine specialists (snippet, technical triage, indexing, reporter) | Claude Messages API, called from the Worker (as today) | Short single-shot jobs; cheapest; already built and tested |
| Overnight non-urgent runs | Message Batches API | Half price; results by morning are fine |
| Reviews, triage, data summaries | Claude Haiku 5.5 | Small model at about 1/40 of Opus cost (estimate from list prices) |
| Long multi-step work (full audit with code, content brief with web research, implementing a change in a repository) | **Claude Managed Agents** | Anthropic runs the loop and a sandbox. It is still beta, and it bills session runtime on top of tokens. |

- **Prompt caching** on the stable part of each prompt (agent instructions + playbooks) cuts the cost of re-reading it to about a tenth after the first run.
- Estimate with caching, batch and Haiku reviews: about $0.10-0.15 per specialist run, down from $0.34 measured. To be measured, not promised.

### 4.4 Fewer runs
The owner will set the rules. Until then the engine runs on these defaults:
- Agents run on **events**: a click drop, a new or changed page, a page that is not indexed, a page close to page one. They don't run on a fixed hourly cycle.
- Each specialist runs **at most weekly per site**; the strategist runs monthly.
- A run is skipped when its inputs haven't changed since the last run.
- The per-site daily cap and the platform-wide monthly cap stay. A daily email shows what ran and why.

## 5. Phases

Times are my working estimates. Each phase ends with a gate, and nothing moves on until the gate passes. Every phase updates STATUS, CHANGELOG and DECISIONS.

### Phase A: clean house, one plan (about 1 week)
- Mark this file as the plan of record, with old plans marked "reference" (§9). Add a single-page architecture map.
- Clear the queue: 17 escalated and 10 awaiting approval. I propose a verdict per job; **you approve the list**.
- Republish the portal (#90). Redeploy the `scan` and `notify` functions from main.
- Turn off the `seo-*` workflows in the site repositories (**needs your OK per repo**).
- **Owner:**
  - disconnect Cloudflare Workers Builds;
  - add the service account to GA4;
  - decide on the Excel Error Finder title-test branch.
- **Gate:** zero stale jobs, every live site shows GA4 linked or a reason, and no red check on PRs.

### Phase B: agents get real data, at a lower cost (about 2 weeks)
- Per page: current title, description, H1, word count, last change and internal links in and out (from our crawl). Sitemap coverage.
- Per page: the searches it shows for, with position and click rate (Search Console pairs, already stored).
- Live Google top 10 and keyword volumes through DataForSEO, pay per use, with a monthly cap. Bing Webmaster for a second index.
- Prompt caching, Batch API for overnight runs, Haiku for reviews. Event-driven runs (§4.4).
- **Gate:**
  - on Excel Error Finder, fewer than 1 in 10 reports say "No data";
  - each recommendation names its evidence;
  - measured cost per run falls.

### Phase C: close the loop, apply and prove (about 3 weeks)
- Cloudflare edge SEO layer: titles, descriptions, canonicals, schema, redirects, robots.
- WordPress connector.
- Approve → apply → check live (fetch the page and confirm the change) → scorecard at 14 and 28 days (already built in D58).
- One-click undo; a record of every change.
- **Gate:** 10 approved changes applied on the owner's sites, each verified live, each with a scorecard and a rollback tested.
- **Needs your separate approval** to turn website changes on (it stays off until then).

### Phase D: brand and portal v2 (about 2 weeks, can overlap C)
- **Brand:** name (§7 decision 1), logo, colours, type, voice. Applied to the portal, marketing site, reports and email.
- **Portal:**
  - move from one HTML file to a structured app on Cloudflare Pages;
  - agency white-label (agency logo and colours, client-only view);
  - monthly PDF report;
  - notifications.
- **Onboarding wizard:** add a site → connect Google (sign in with Google, §7 decision 3) → connect the website (Cloudflare, WordPress or none) → business brief → first strategy within an hour.
- **Sign-up:** "Request access" creates a waiting workspace; you approve it, then the agency is in at once with no setup call. Open self-sign-up comes after billing and abuse limits exist (§7 decision 2).
- **Gate:** a new agency can go from invitation to a first strategy for a client site alone, in under 15 minutes, on a phone or a laptop.

### Phase E: marketing site with images and video (about 2 weeks, can overlap D)
- **Pages:**
  - Home;
  - How it works;
  - The AI team (38 specialists by department);
  - Features (research, technical, content, local, AI-search visibility, reporting, approvals);
  - Integrations (Search Console, GA4, Business Profile, Bing, Cloudflare, WordPress, Webflow, Shopify);
  - For agencies (white-label);
  - Pricing;
  - Results (case studies from the owner's sites with real figures and dates);
  - Security and data;
  - Docs; Request access; Terms; Privacy.
- **Images:** real screenshots of the portal taken automatically (Playwright), product diagrams, brand graphics.
- **Video:**
  - a 60-90 second product tour built from the real interface (Remotion), with captions;
  - optional voiceover (ElevenLabs);
  - short clips for each feature.
- The site's own SEO: structured data, fast pages and an AEO/GEO-ready answer structure. The product markets itself on its own site.
- **No invented testimonials, numbers, client logos or awards.**
- **Gate:** the site is live on its domain, passes our own audit with no high findings, and the request-access form lands in the portal.

### Phase F: ready to sell (about 2 weeks)
- **Billing:** Stripe plans per website per month with an included AI allowance and hard caps (§7 decision 4).
- Final terms, privacy and data-processing pages (drafts exist in `docs/pilot/`; a lawyer review is recommended).
- Email sending through Cloudflare Email or SMTP; a status page; support contact; usage quotas; an audit log export.
- A security review: tenant isolation tests (already 30 RLS suites), secrets, and Google token storage.
- **Gate:** one paying pilot agency onboarded end to end without help.

### Phase G: pilot and growth (ongoing)
- 3 to 5 invited agencies. Weekly check of cost per site, approvals, applied changes and results.
- Promote through the owner's sites' case studies, the open-source repository, posts and partner agencies.
- A monthly playbook refresh (sources checked) and an agent exam pass ($5 cap, each one approved).

**Total:** about 10 to 12 weeks of build to the first paid agency, if decisions in §7 come quickly.

## 6. Cost to run (estimates, to be measured)
| Item | Estimate |
|---|---|
| AI per active site, with Phase B savings and event-driven runs | $3-8 a month (today's rate is about $10 a month at one run a day) |
| DataForSEO (search results, volumes) | Pay per use. About $1-5 per site a month at weekly checks. Needs a funded account. |
| Cloudflare | Workers Paid plan, $5 a month, covers Queues and the cron volume for 100+ sites |
| Supabase | Current plan until about 50 sites |
| Video and images | ElevenLabs credits for the voiceover (optional); Remotion renders locally |

Pricing to test with the pilot (a hypothesis, not validated): per client website per month, with a monthly AI allowance included, and agencies billed for the number of websites. Measure the real cost per site in Phase G before publishing prices.

## 7. Decisions I need from you
1. **Brand name.**
   - Options: "Erudience SEO Autopilot" (keeps the trust of the parent brand), or a separate product name with "by Erudience" underneath.
   - I recommend **"SEO Autopilot by Erudience"**.
   - Note that "SEO Autopilot" is used by other products, so a trademark check is needed.
2. **Sign-up.**
   - My recommendation: request access + your approval now; self-sign-up with a card after Phase F.
3. **Google connection.**
   - "Sign in with Google" (one click for agencies) instead of the current "add our service-account email" step. You declined this in D56.
   - I recommend it now, because agencies with 20 clients will not add an email to 20 properties.
4. **Pricing model.** Per website per month (recommended), or per agency seat.
5. **Your run-reduction rules** (§4.4). Until then I use the defaults there.
6. **Website changes on your own sites** (Phase C): which sites, and whether their DNS is on Cloudflare.
7. **Paid data:** a DataForSEO account and a monthly cap (suggest $20 to start).
8. **Domain for the marketing site:** a separate domain, or erudience.com/seo-autopilot.

## 8. What I will not do without your approval
- Turn on website changes, unpause Birmingham, or raise any spending cap.
- Run paid exams or paid data checks beyond the agreed cap.
- Approve or reject jobs or strategies for you.
- Publish testimonials, numbers or logos that are not real and documented.
- Send email or outreach to anyone.

## 9. Old plans: status
| File | Status now |
|---|---|
| `SEO-PRODUCT-BUILD-BRIEF.md` | Reference. Its phases 1-6 map to A-G here; the Marketing Mouse and News to Blog reuse audit is deferred to Phase E/G (content workspace). |
| `docs/product/SYSTEM-READINESS-PLAN.md` | Reference. Phases 0-5 are mostly done; 6 is Phase C here; 7-8 are Phases F-G. |
| `docs/product/IMPLEMENTATION-ROADMAP.md`, `R1-*.md`, `SEO-GOD-MASTER-SPEC.md` | Reference (engine design) |
| `docs/product/AGENT-INTELLIGENCE-PLAN.md` | Reference; Phase B carries it forward |
| `docs/roadmap/01-14` | Backlog for the open-source CLI; not on the paid product's path |

## 10. Next step
Phase A starts when you say go. Answers to §7 decisions 1-3 unblock Phases D and E; the other decisions can follow.

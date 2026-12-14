# Planning, one topic at a time (D74)

The owner plans the system in small topics. Each topic gets agreed, written here, then the next one starts. Nothing is built until the topics needed for the first job are agreed.

Fixed so far (D74): Claude Managed Agents do the work; erudience.com is the first site; the target is autopilot without a person approving each change.

Separate track (D75): the live system keeps running untouched (fixes only). Everything planned here is built beside it and takes over a site only by a cutover the owner agrees to.

| # | Topic | Status |
|---|---|---|
| 1 | The work: which SEO jobs the system does, and how each is treated (automatic, automatic with notice, never, later) | **agreed 2026-12-14** (D78) |
| 2 | How one job runs with agents: what the agent gets, which tools, what it hands back, how it is checked | **agreed 2026-12-14** (D79) |
| 3 | Safety without approvals: automatic gates, limits per day, risk levels, live checks, automatic undo, stop switch | **agreed 2026-12-14** (D80): daily AI amount is a setting with no preset; notices destination still open |
| 4 | Erudience: how changes reach erudience.com | not started |
| 5 | Results: how each change is measured and how you hear about it | not started |
| 6 | Users and agencies: what they connect, see and control | not started |
| 7 | Cost: per job, per site, who pays | not started |

## Topic 1: the work

**Agreed 2026-12-14 (D78):** owner: "the table is fine, go with it". No extra off-limits pages or weekly jobs were named; the Never rows are the off-limits list until the owner adds to it. Built from what the engine already finds today (audit rules, Search Console, GA4, index checks, speed, schema, AI-search readiness). The owner changes any row; agreed rows become the job list.

Treatments: **Auto** = the agent changes the site, checks pass, it goes live, you see it in the weekly report. **Auto + notice** = same, but you get a message the same day. **Never** = the system never does it (it may tell you). **Later** = not in the first version.

| # | Job | What the agent does | Proposed | Why |
|---|---|---|---|---|
| 1 | Titles and meta descriptions | Rewrites them on pages Google shows but few people click | Auto | Small, reversible, measurable in weeks; the highest-return work on most sites |
| 2 | Technical fixes | Broken internal links, missing alt text, canonical and heading mistakes, redirect chains | Auto | Clear rule per fix, easy to check after |
| 3 | Structured data | Adds or fixes schema (Organization, Article, FAQ, Breadcrumb) that matches what the page already says | Auto | Checked with a validator; never invents facts |
| 4 | Internal links | Adds links between related pages | Auto | Reversible; limited per day |
| 5 | Indexing | Submits new and changed pages (IndexNow, Bing); finds pages Google left out and says why | Auto | No change to the site itself |
| 6 | Speed | Finds slow pages and the cause | Auto + notice for the fix, report only when the fix touches templates or hosting | Template changes affect every page |
| 7 | Refresh existing articles | Updates facts, adds missing sections, answers the questions people search | Auto + notice | Visible to readers; you see each one |
| 8 | New articles | Writes a new page for a search that has demand and no page yet | Later (first version: draft only) | Biggest risk to brand voice and facts |
| 9 | AI-search readiness | Makes key pages easy for AI assistants to quote (clear answers, sources, llms.txt) | Auto | Additive, low risk |
| 10 | Local listings | Google Business Profile, citations | Later | Needs accounts the system does not have |
| 11 | Backlinks and outreach | Emails to other sites | Never | Speaks for you to outsiders |
| 12 | Deleting pages, site-wide noindex, redirects of whole sections, domain or hosting changes | | Never | Hard to undo; can remove a site from Google |
| 13 | Pricing, legal, medical, financial or testimonial text | | Never | Facts only you can vouch for |

## Topic 2: how one job runs with agents

**Agreed 2026-12-14 (D79):** owner: "flow is fine, go with $0.50 and 20 minutes". Per-job cap: US$0.50 and 20 minutes, measured on the first jobs and then adjusted. One job = one change type from topic 1 on one website (for example: "rewrite the title and description of these 5 pages").

1. **Pick.** Every day the planner (code, no AI) ranks candidate jobs from the data the live system already collects (Search Console, GA4, crawl, index checks) and picks within the site's daily limit (topic 3). Only rows marked Auto or Auto + notice are picked.
2. **Brief.** The job gets a written brief: the pages, the evidence (numbers with dates), the rule it must follow (the topic 1 row and the matching playbook in `knowledge/`), what it must not touch, and the site's brand and fact sheet. The agent never sees credentials.
3. **Run.** One Claude Managed Agent session per job. Tools: read the live page, read the brief, search the site's own data, and write a **proposed change** (a diff or a field update). It has no tool that publishes. Time and token cap per job; when the cap is hit the job stops and is reported, never half-applied.
4. **Hand back.** A fixed result: the change, one line on why with the evidence, the expected effect, and how to undo it.
5. **Check (automatic, no AI first).** Code checks the result against the row's rules: only allowed fields changed, length limits, no new numbers, names or claims that are not in the brief or on the page, schema validates, links resolve. Then a second, cheaper model reviews it against the brief. Any failure: the job is dropped and logged, nothing reaches the site.
6. **Apply.** Passed changes go to the site through its write route (topic 4), then a live check reads the page back. If the live page is wrong, the change is undone automatically.
7. **Record.** Every job, its cost, the change and the before/after numbers are kept for the weekly report and the scorecard (topic 5).

What already exists and is reused: the planner's data (`src/hosted`, the Worker), the playbooks in `knowledge/`, the agent prompts in `departments/`, the fact-checker and reviewer (`src/god/review.mjs`), the cost ledger. What is new: the Managed Agents session runner, the fixed result format and the apply-and-verify step.

## Topic 3: safety without approvals

**Agreed 2026-12-14 (D80)**, with one change. The owner said: "No 5$ setup for now , just have the system in the system to add the amount and prepare the full system now first and properly structure whatever we have now". So the daily AI amount is a per-site setting the owner fills in, with no preset value. While it is empty there is no daily money cap. The other limits still apply: the per-job cap of US$0.50 and the limit on jobs per day. With the defaults, the most a site can spend in a day is 10 jobs × US$0.50 = US$5. Lowering the number of jobs per day lowers that ceiling. Built in `src/autopilot/` and `cloud/autopilot/`; see [SYSTEM-MAP.md](SYSTEM-MAP.md). No person approves each change, so these rules do the job a person would.

1. **Only agreed work.** The system can only run jobs from the topic 1 table. Never rows have no code path at all; they are not just switched off.
2. **Daily limits per site** (starting values, adjustable per site):
   - at most 10 changes a day, and at most 3 to the same page in a week;
   - at most 10 jobs started a day per site, failed ones included (added when the amount became optional: it bounds spend);
   - a daily AI amount per site, **entered by the owner, no preset value**; when set, a job starts only if its cap still fits, otherwise it waits for the next day;
   - Auto + notice jobs: at most 3 a day.
3. **Gates before a change goes live** (topic 2, step 5): code checks first, then a second model. One failure drops the change.
4. **Live check after.** The system reads the page back within minutes: it loads (status 200), it is still indexable, the change is there, nothing else on the page changed. Anything wrong: automatic undo, and you get a message.
5. **Watch afterwards.** For 28 days the system compares the changed pages with the rest of the site in Search Console. If clicks to a changed page drop sharply against the rest of the site, the change is undone and that job type is paused on that site until you look.
6. **Brakes.**
   - Three failed or undone changes on a site in one day pause that site automatically.
   - A stop switch pauses everything at once (in the portal, and as one setting).
   - A site can be set to "report only" at any time.
7. **Everything can be undone.** Every change is stored with its before state; nothing is applied that cannot be put back exactly.

Settled: the starting limits (10 changes a day, 3 per page a week, 3 Auto + notice jobs a day, 10 jobs a day, 3 failures pause the site) are the defaults; each is a setting per site. Every site starts **off**.

Still open: where should the "something was undone" and "site paused" messages reach you: email, or something else? Until this is answered, notices are stored in the system's notice list only.


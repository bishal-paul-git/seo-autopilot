# Planning, one topic at a time (D74)

The owner plans the system in small topics. Each topic gets agreed, written here, then the next one starts. Nothing is built until the topics needed for the first job are agreed.

Fixed so far (D74): Claude Managed Agents do the work; erudience.com is the first site; the target is autopilot without a person approving each change.

Separate track (D75): the live system keeps running untouched (fixes only). Everything planned here is built beside it and takes over a site only by a cutover the owner agrees to.

| # | Topic | Status |
|---|---|---|
| 1 | The work: which SEO jobs the system does, and how each is treated (automatic, automatic with notice, never, later) | **agreed 2026-12-14** (D78) |
| 2 | How one job runs with agents: what the agent gets, which tools, what it hands back, how it is checked | draft proposed 2026-12-14, waiting for the owner |
| 3 | Safety without approvals: automatic gates, limits per day, risk levels, live checks, automatic undo, stop switch | not started |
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

**Draft proposal (2026-12-14), not agreed yet.** One job = one change type from topic 1 on one website (for example: "rewrite the title and description of these 5 pages").

1. **Pick.** Every day the planner (code, no AI) ranks candidate jobs from the data the live system already collects (Search Console, GA4, crawl, index checks) and picks within the site's daily limit (topic 3). Only rows marked Auto or Auto + notice are picked.
2. **Brief.** The job gets a written brief: the pages, the evidence (numbers with dates), the rule it must follow (the topic 1 row and the matching playbook in `knowledge/`), what it must not touch, and the site's brand and fact sheet. The agent never sees credentials.
3. **Run.** One Claude Managed Agent session per job. Tools: read the live page, read the brief, search the site's own data, and write a **proposed change** (a diff or a field update). It has no tool that publishes. Time and token cap per job; when the cap is hit the job stops and is reported, never half-applied.
4. **Hand back.** A fixed result: the change, one line on why with the evidence, the expected effect, and how to undo it.
5. **Check (automatic, no AI first).** Code checks the result against the row's rules: only allowed fields changed, length limits, no new numbers, names or claims that are not in the brief or on the page, schema validates, links resolve. Then a second, cheaper model reviews it against the brief. Any failure: the job is dropped and logged, nothing reaches the site.
6. **Apply.** Passed changes go to the site through its write route (topic 4), then a live check reads the page back. If the live page is wrong, the change is undone automatically.
7. **Record.** Every job, its cost, the change and the before/after numbers are kept for the weekly report and the scorecard (topic 5).

What already exists and is reused: the planner's data (`src/hosted`, the Worker), the playbooks in `knowledge/`, the agent prompts in `departments/`, the fact-checker and reviewer (`src/god/review.mjs`), the cost ledger. What is new: the Managed Agents session runner, the fixed result format and the apply-and-verify step.

Questions for you:
1. Is this flow right?
2. Per-job cap: start at US$0.50 per job and 20 minutes, measured on the first jobs, then adjusted?


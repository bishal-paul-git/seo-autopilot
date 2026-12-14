# Planning, one topic at a time (D74)

The owner plans the system in small topics. Each topic gets agreed, written here, then the next one starts. Nothing is built until the topics needed for the first job are agreed.

Fixed so far (D74): Claude Managed Agents do the work; erudience.com is the first site; the target is autopilot without a person approving each change.

Separate track (D75): the live system keeps running untouched (fixes only). Everything planned here is built beside it and takes over a site only by a cutover the owner agrees to.

| # | Topic | Status |
|---|---|---|
| 1 | The work: which SEO jobs the system does, and how each is treated (automatic, automatic with notice, never, later) | draft proposed 2026-12-14, waiting for the owner |
| 2 | How one job runs with agents: what the agent gets, which tools, what it hands back, how it is checked | not started |
| 3 | Safety without approvals: automatic gates, limits per day, risk levels, live checks, automatic undo, stop switch | not started |
| 4 | Erudience: how changes reach erudience.com | not started |
| 5 | Results: how each change is measured and how you hear about it | not started |
| 6 | Users and agencies: what they connect, see and control | not started |
| 7 | Cost: per job, per site, who pays | not started |

## Topic 1: the work

**Draft proposal (2026-12-14), not agreed yet.** Built from what the engine already finds today (audit rules, Search Console, GA4, index checks, speed, schema, AI-search readiness). The owner changes any row; agreed rows become the job list.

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

Questions for you:
1. Is the table right for erudience.com? Change any row.
2. What must the system never touch on erudience.com (pages, sections, wording)?
3. Anything you want done weekly that is not in the table?

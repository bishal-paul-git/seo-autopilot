# Phase 1 plan: the system understands each site

Status: **draft, waiting for the owner's decisions (section 5). Nothing in it is built yet.** Parent plan: [MASTER-PLAN.md](MASTER-PLAN.md), phase 1. Written 2026-12-13.

## 1. Goal
At the end of phase 1, for each of your live sites, the system can answer three questions with evidence:
1. **What is this site and how is it connected?** A complete Site Model and connection checklist.
2. **What should be done next, and why?** One ranked opportunity list, built by fixed SEO rules, not by AI guessing.
3. **What exactly should change?** Specialists hand back changes ready to apply (field, old value, new value, evidence), drafts or developer tasks. No free text.

Nothing is applied to any website in phase 1. Applying changes is phase 2.

## 2. What gets built (5 workstreams)

| # | Workstream | What it does | Builds on (already exists) |
|---|---|---|---|
| W1 | **Connections** (D73) | Connection checklist per site with a daily health check: website reachable, Search Console, GA4, Bing, IndexNow, write route, people. Detects platform and DNS host and recommends the write route. IndexNow submission from the engine. Bing Webmaster read. | Service-account Google access, autolink, scan, site profile detection |
| W2 | **Site Model** | One record per site: business facts, every page (title, description, headings, words, links in/out, index status, speed, searches, visits, conversions), searches grouped into topics and mapped to one page each, competitors, change history. Every fact has a source and date. | Crawl, Search Console snapshot and history, GA4 read, index checks, onboarding brief |
| W3 | **Opportunity rules** | Free, no AI. Turns the Site Model into one ranked list with evidence, using the thresholds and order you decide in section 5. Alerts for drops and de-indexing. | `src/analysis/priorities.mjs`, insights, alerts |
| W4 | **Brain run policy and cost cuts** | A specialist runs only when there is a new event or a top opportunity, its inputs changed, and the weekly allowance has room. Prompt caching, overnight batch, small-model review. | Worker tick, planner, agent runner, $2/site/day cap |
| W5 | **Specialist output = change sets** | Each job returns a change set, a draft or a developer task in a fixed format, checked by the facts guard and reviewer, labelled low/medium/high risk. | 38 agent files, playbooks, reviewer, exams |

## 3. Order and timing (estimate)

| Week | Work |
|---|---|
| 1 | W1 checklist and health checks; W2 Site Model structure and filling from existing data |
| 2 | W3 opportunity rules and alerts; W1 IndexNow and Bing; platform/DNS detection |
| 3 | W4 run policy and cost cuts; W5 change-set output for the core specialists; exams updated |
| End | Run on your 4 live sites for 7 days, then check the gate |

Each step ships behind tests (`npm test`), with production changes (migrations, Worker, functions) deployed only after you say go for that step.

## 4. Gate (phase 1 is done when, on all your live sites)
- the connection checklist is complete: each item connected, or a stated reason;
- the Site Model has every page with its searches and index status;
- the top 10 opportunities each name their evidence (numbers, dates, page);
- under 1 in 10 specialist outputs says "no data";
- every specialist output is a change set, draft or task (no free text);
- measured AI cost per job is under $0.15, and per site per week inside the allowance.

## 5. Decisions needed from you before building
My recommendation is marked **(rec)**. Reply "all rec" or list the numbers you want different.

| # | Decision | Options |
|---|---|---|
| 1 | **Striking distance** (pages close to page one) | **(rec)** average position 4–15 with at least 100 impressions in 28 days · other range |
| 2 | **Low click rate** | **(rec)** click rate under half of what this site normally gets at that position, at least 200 impressions in 28 days · use an industry curve instead |
| 3 | **Decay** (losing traffic) | **(rec)** clicks down 30%+ over 28 days vs the 28 before, at least 50 clicks before · other % |
| 4 | **Alerts** | **(rec)** site clicks −30% week on week (at least 50 clicks the week before); an important page drops out of Google; new 404/500 errors or noindex on a page that had traffic |
| 5 | **Order of work** | **(rec)** 1 broken / de-indexed → 2 close to page one → 3 low click rate → 4 decay → 5 missing topics → 6 pages competing → 7 authority and AI search · other order |
| 6 | **Risk classes** | **(rec)** Low: titles, descriptions, image alt text, adding structured data, adding internal links. Medium: H1s, editing page text, redirects for broken URLs. High (always a person): noindex/robots/canonical changes, deleting or merging pages, publishing new pages, anything site-wide, anything on sensitive topics (legal, money, health) |
| 7 | **Measuring results** | **(rec)** 28 days before vs 14 and 28 days after, compared with the rest of the site · other windows |
| 8 | **AI budget per site** | **(rec)** weekly allowance of $3 per site in phase 1 (today's cap is $2 per site per day) · keep $2/day · other |
| 9 | **Specialists in phase 1** | **(rec)** 6 core specialists only: technical fixes, titles and descriptions, content refresh, internal links, indexing, structured data/local. The other 32 stay parked until phase 2+ · all 38 |
| 10 | **Models** | **(rec)** small model for reviews, mid model for specialists, top model for strategy only · other |
| 11 | **Competitors** | **(rec)** you name up to 5 per site; we crawl their key pages weekly (free) · skip competitors in phase 1 |
| 12 | **Bing** | **(rec)** connect in phase 1: you import each site from Search Console in Bing Webmaster and paste a Bing API key once · leave Bing for later |
| 13 | **IndexNow until W1 ships** | **(rec)** leave off for 2 weeks (low impact; Google is unaffected) · switch the 2 site-repo workflows back on now |
| 14 | **Birmingham** (paused) | **(rec)** stays paused and out of phase 1 · include it |
| 15 | **Unused AI key secret in the Manchester repo** | **(rec)** delete it · keep it |
| 16 | **Deploy rhythm** | **(rec)** I ask for your go once per workstream before any production change · ask for every single deploy |

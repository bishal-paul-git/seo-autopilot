# Planning, one topic at a time (D74)

The owner plans the system in small topics. Each topic gets agreed, written here, then the next one starts. Nothing is built until the topics needed for the first job are agreed.

Fixed so far (D74): Claude Managed Agents do the work; erudience.com is the first site; the target is autopilot without a person approving each change.

Separate track (D75): the live system keeps running untouched (fixes only). Everything planned here is built beside it and takes over a site only by a cutover the owner agrees to.

| # | Topic | Status |
|---|---|---|
| 1 | The work: which SEO jobs the system does, and how each is treated (automatic, automatic with notice, never, later) | **agreed 2026-12-14** (D78) |
| 2 | How one job runs with agents: what the agent gets, which tools, what it hands back, how it is checked | **agreed 2026-12-14** (D79) |
| 3 | Safety without approvals: automatic gates, limits per day, risk levels, live checks, automatic undo, stop switch | **agreed 2026-12-14** (D80): daily AI amount is a setting with no preset; notices by email (D81) |
| 4 | Erudience: how changes reach erudience.com | **agreed 2026-12-15** (D83): Cloudflare in front of the site |
| 5 | Results: how each change is measured and how you hear about it | **drafted 2026-12-15** (D89): proposal and three questions below; code built and tested offline, not applied |
| 6 | Users and agencies: what they connect, see and control | drafted (D91): Clients page, Autopilot changes page for agency and clients, access functions, scheduler tick, built offline; started (D85): every website connects through Cloudflare; guide on the portal's Connections page and in `docs/connect-cloudflare.md` |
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

Notices (D81, owner 2026-12-14: "email for notices"): by **email**. A change undone, a job error, a site paused and the stop switch each send one email the same day; the day's Auto + notice changes go out together in one email. The address is a setting (`notify: { channel: "email", to }`), stored in the database, never in the repository; while it is empty, notices stay in the notice list. A notice is marked delivered only after the send succeeds. Built in `src/autopilot/notices.mjs`; sending uses SMTP like the live `notify` function (whether its SMTP secrets are set on the project is not checked yet).


## Topic 4: how changes reach erudience.com

**Agreed 2026-12-15 (D83).** The owner said: "go with Cloudflare in front". The decision and the build are in the section "Agreed route" at the end; the draft and the comparison below are kept for the record.

What is there today (checked 2026-12-14):
- erudience.com is the repository `bishal-paul-git/erudience-flow-engine` (Vite + React). Hostinger rebuilds and publishes the site on every push to `main` (response header `platform: hostinger`). Lovable also commits to `main`.
- 124 pages take their SEO text from JSON files in `src/content/` (guides, industries, use cases, services, case studies, departments, partners, products): `metaTitle`, `metaDescription`, `h1`, `answer`, `faqs`, sections. The home page and hub pages (About, Services, Industries and so on) are written in code (`src/pages/*.tsx`).
- The site's build already refuses bad content: `validate-content`, `check-static-content`, and every number must be listed with a source in `src/content/verified-facts.json`.
- The site has its own rules: `metaTitle` at most 58 characters, `metaDescription` 120 to 155, no "agent" in titles or h1 (`docs/content-schema.md` in that repository).
- The live system's `seo-*` workflows run in that repository (D75 keeps them running).

Proposal: **change the content files through GitHub, merged by the system once every check passes.**

1. The new system writes the change as one commit on a branch `autopilot/<job>` in that repository. It may touch only `src/content/**/*.json`, only the page's own entry, only the fields the job type allows (title → `metaTitle`, meta description → `metaDescription`, h1 → `h1`, answer block → `answer`, FAQ → `faqs`). Code, workflows, `.htaccess`, sitemap and `verified-facts.json` are refused by the gates.
2. It opens a pull request (the record of the change) and waits for the repository's own build check on that exact commit.
3. If its own gates (topic 3) and the build both passed, the system merges the pull request itself, pinned to that commit. No person approves (D74). If `main` moved (for example a Lovable commit) and the branch is out of date, it rebuilds the change on the new `main` once; a conflict drops the job.
4. Hostinger publishes `main`. The live check polls the page for up to 30 minutes until the new text is there, then runs the topic 3 checks.
5. Undo is a revert pull request, merged the same way. The before state is stored with the job.
6. Erudience's own rules become site settings: the title and description lengths above and "no agent in titles or h1" are added to the gates for this site.
7. Pages written in code (home and hub pages) stay **report only** until a later decision.

Access this needs (the owner creates it; I never see or ask for the value): a fine-grained GitHub token for **only** `erudience-flow-engine`, with Contents and Pull requests read/write and Checks read, saved as a secret of the new system.

Two systems on one site: until cutover the live system's `seo-*` workflows keep running. The new system skips a page that has an open `seo/*` pull request, and the old system's own merging stays as it is today. The new system starts in report-only mode on erudience.com.

Correction (2026-12-14, checked through the Hostinger and Cloudflare APIs): erudience.com's DNS is already on Cloudflare (owner's account, Free plan); every record is "DNS only", so Cloudflare does not sit in front of the site yet. An edge route needs **no DNS move**, only the proxy switched on for `erudience.com` and `www`. Hostinger builds the site from GitHub `main` automatically (Git auto-deploy, Vite, Node 22; last build 4d168e9, 2026-12-14 19:43 UTC).

The owner asked (2026-12-14): "Is GitHub mandatory? It should not be through GitHub it can be from hostinger and what claudeflare can we host website there and do we need GitHub to something?" Options:

| | Route | Needs GitHub for our writes? | Speed and undo | Problems |
|---|---|---|---|---|
| A | Pull request on the content JSON (the draft above) | yes: a key for that one repository | live in a few minutes after Hostinger's build; undo = revert | needs a GitHub key; Lovable edits can collide; works only for sites whose code is on GitHub |
| B | Cloudflare edge: a Worker rewrites title, description, h1, FAQ and schema in the HTML as it is served; changes live in our database | no | live in seconds; undo = delete the row | the site's own React code sets the page title again in the browser (`src/hooks/useDocumentTitle.ts`), so Google's rendered page could show the old title unless the Worker also overrides that; the site's code keeps the old text, so the two can drift; switching the proxy on is an infrastructure change (SSL mode, double caching with Hostinger's CDN) |
| C | SEO text in a database table that the site reads at build time; the system writes the row and asks Hostinger to rebuild | no (one change to the site's code, once) | live after the rebuild (minutes); undo = restore the row and rebuild | one-time code change to the site; a rebuild per batch; needs a Hostinger API key; the build depends on the database being reachable |
| D | Write files on Hostinger directly (file upload or build from an archive) | no | minutes | the next GitHub build overwrites them, unless GitHub auto-deploy is switched off, which breaks Lovable and the normal workflow |
| E | Move the site's hosting to Cloudflare | still builds from GitHub | same as today | a migration for no SEO gain on its own |

GitHub is not required by the new system itself. It is required today only because the site's code lives there and Hostinger builds from it; any route that writes elsewhere must survive the next build.

Not chosen in the first draft, and why (kept for the record): reusing the live system's `seo-implement` and `seo-automerge` mixes the two systems (D75). The first draft also said an edge layer "needs a DNS move"; that was wrong (see the correction above).

Questions for the owner:
1. Which route: A (GitHub), B (Cloudflare edge), C (database read at build time), or a mix?
2. Are pages written in code report only for now?
3. Whichever route is chosen needs one key the owner creates (GitHub for A, Cloudflare proxy switch for B, Hostinger API key for C).

### Agreed route: Cloudflare in front (D83)

How it works:
1. A Cloudflare Worker (`cloud/autopilot/edge-worker/`) sits in front of the site. It fetches each page from Hostinger as today. When the system has changed that page, it rewrites the title, meta description (with the matching social tags), main heading, or adds structured data, before the page reaches the visitor or Google.
2. The changes are rows in the system's database (`autopilot.edge_overrides`, `cloud/autopilot/supabase/0002_edge_overrides.sql`). The Worker reads them through a read-only function and keeps them for 60 seconds. Undo = mark the row removed; the page is back within about a minute.
3. **The site's code is never changed.** If someone edits the same text in the site itself (Lovable), the Worker sees the page no longer matches what the system started from, serves the site's own text and reports it ("drift"). The site always wins.
4. erudience.com's own code resets the title, description and heading in the browser. A small guard script, added only to changed pages, puts the served values back for 15 seconds after load and stops when the visitor moves to another page. Checked in Chromium: after the app reset them, the page showed the new values; after moving to another page, the guard left that page alone.
5. It fails open: any error, a slow database, a non-HTML file or the edge switch off serves the site exactly as Hostinger sends it.
6. First version changes four fields: title, meta description, main heading, structured data. Jobs that need other fields (links, canonical, image alt text, article sections, speed) stop at "proposed" on this route for now; they do not count as failures.
7. Three switches stop it: the global stop switch, the per-site `edge_enabled` setting, and `EDGE_PAUSED` on the Worker. Removing the Worker route (or setting the DNS record back to "DNS only") takes Cloudflare out entirely.

Checked today (read-only): DNS for erudience.com is in the owner's Cloudflare account, all records "DNS only"; Cloudflare SSL mode is "Full"; no Worker routes on the zone; Hostinger has an active SSL certificate on erudience.com (lifetime, HTTPS redirect on) and its own CDN on.

Steps to switch it on (each one needs the owner's go). **Steps 1-3 done 2026-12-15 on the owner's go ("do steps 1 to 3, stop before the proxy"); steps 4 and 5 not done and wait for a new go:**
1. **Done.** Set the Cloudflare SSL mode to "Full (strict)" (Hostinger's certificate is valid, so strict works and is safer). No record is proxied yet, so live traffic did not change.
2. **Done.** Applied `0001`, `0002` and `0003` to the Supabase project. The `autopilot` schema is **not** exposed to the Data API (the access token here could not change that setting, and not exposing it is safer): the applier writes through four `public.autopilot_edge_*` functions that only the service role may call (`0003_edge_writer_functions.sql`); the Worker reads through `public.autopilot_edge_overrides`, which returns rows only for a site whose edge is on and only while the stop switch is off.
3. **Done.** Deployed the Worker `seo-autopilot-edge` (bundled by `cloud/autopilot/edge-worker/build.mjs`) with no route and its workers.dev address off, so it serves nothing.
4. Switch `erudience.com` and `www` to "Proxied" and add the route `erudience.com/*`. Check that the whole site still loads (pages, forms, the assistant widget, sitemap). Rollback: remove the route and set the records back to "DNS only". **Tried 2026-12-15 and rolled back (D86):** Hostinger's CDN answered 421 on www and rate-limited the apex (429) behind the proxy. Records are DNS only again; the `erudience.com/*` route stays (fail-open, inert). Needs the owner's choice: Hostinger CDN off with Cloudflare pointing at the origin, or Hostinger allowing Cloudflare. **Done 2026-12-15 (D87)** with Hostinger's CDN off and the records pointing at the origin: proxied, route live, all checks pass.
5. Turn on `edge_enabled` for erudience.com with the site in report-only mode first. **Done 2026-12-15 (D88)** for erudience.com, excelerrorfinder.com and audioscriptor.com (report-only, no overrides yet).

Risks: all traffic to erudience.com passes through Cloudflare once the proxy is on (Hostinger then sees Cloudflare's addresses; its bot shield or rate limits could react); two CDNs in a row (Cloudflare does not cache HTML by default, so pages stay fresh); the guard script works only where JavaScript runs, which is how Google renders pages.

## Topic 5: results (draft, D89; waiting for the owner's agreement)

Proposal, built on what already works in the live system (the per-change scorecard, D58) so nothing new is invented:

1. **What is measured.** Only changes that went live (`applied`). Each one is measured on the changed pages in Google Search Console: the 14 and 28 days before the change against the same span after it, starting 3 days later so Google has recrawled. The rest of the site over the same days is the comparison, so a seasonal drop is not blamed on the change.
2. **Labels**, one per change: better than the rest of the site, worse, no clear difference, too early, too little search data. The 14-day label is provisional; the 28-day label is final. Small pages stay honest: fewer than 100 impressions in 28 days gives "too little search data", never a guess. These labels show direction, not proof.
3. **Undo stays separate.** The 28-day watch (topic 3) still undoes a change that clearly loses clicks; such a change is reported as "undone" and not scored.
4. **Report-only changes are not measured** (nothing went live). The report lists them as "would have changed", with the before and after text and the reason.
5. **How you hear about it.** Urgent things (an undo, an error, a pause) keep coming the same day by email (D81). Everything else comes in **one weekly email** per address, covering every site that sends to it: jobs run, AI cost, what changed, what would have changed, results that came in that week with the numbers behind them, how many changes are still being measured and when the next result is due, and the running total of labels.
6. **Where it lives.** Results are stored per change (`autopilot.results`, the frozen baseline and each verdict), so nothing depends on Search Console keeping old data. Each weekly email is logged once (`autopilot.reports`) so a week is never sent twice.

Built and tested offline (not applied, not sending): `src/autopilot/results.mjs`, `src/autopilot/report.mjs`, `cloud/autopilot/supabase/0004_results.sql`; tests in `test/autopilot.test.mjs`.

Questions for the owner:
1. Weekly email on Monday morning (UK time), covering Monday to Sunday of the week before? Or another day?
2. Same address as the urgent notices, or a different one?
3. Do you also want a monthly summary (all sites, all labels, total AI cost), or is the weekly email enough for now?

Not decided here: a results page in the portal (topic 6) and anything about cost per site or who pays (topic 7).

## Topic 6: agencies, partners and clients (draft, D91; built offline, waiting for the owner's go to apply)

Owner (2026-12-15): one system where Erudience, partner agencies, SEOs and developers run their own websites and their clients' websites, and where each client sees their own websites, what was done and gets notices.

Proposal, built on what is already live in the portal (agencies D27, client accounts and requests R1-P2, invite-only signup D59) so no second user system is made:

1. **Who is who.** An *agency* is a workspace (Erudience is one; each partner gets its own, by invite). Its *staff* (owner or member) run every website in it. A *client* is a business the agency works for; each website belongs to at most one client. *Client users* sign in by invite and see only their client's websites. Nobody sees another agency's data (database rules, not only the menu).
2. **What the agency does.** A new **Clients** page: every client with its websites, people, pending invites and open requests; create a client, add a website, invite someone, remove someone. Per website, the existing pages plus **Autopilot changes**: every job of the new system with cost, the checks it passed or failed, and how to undo it.
3. **What a client sees.** Their websites' reports (as today), their requests to the agency (as today), and **Autopilot changes** limited to changes that went live: what changed, why, the expected effect, and the result (win, loss, no clear change, too early). Never cost, AI limits, proposals, errors or approvals. Share links (no sign-in) do not get this page.
4. **Notices.** Urgent notices by email the same day, the rest in the weekly email (topic 5), to the address in the site's settings; signed-in people also see them in the portal. Per-person email choices reuse the live `email_prefs`. Until an email sender (SMTP) is set, notices are kept and shown in the portal only.
5. **Never for clients or partners:** approving work, changing limits, the daily AI amount, the stop switch, or the website connection. Those stay with the agency's owner and the platform admin.

Built and tested offline (not applied, not published): `cloud/autopilot/supabase/0005_portal_access.sql` (`autopilot_site_view`, `agency_clients`, `revoke_client_user`; needs 0004), `check-portal-local.sql`; portal `#/clients` and the per-site `changes` page; `test/portal-clients.test.mjs`. The scheduler tick that runs the new system on a timer is in `cloud/autopilot/src/tick.mjs` (tested with fakes; no Worker cron yet).

Questions for the owner:
1. Should partner agencies pay, or is it invite-only and free for now? (topic 7)
2. Can a partner agency see Erudience's playbooks and agent instructions (they are open source), or only the results?
3. Portal address: keep seo.erudience.com, or also serve it at search.erudience.com (free in DNS today)?

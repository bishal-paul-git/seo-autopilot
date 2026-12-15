# How the new SEO Autopilot works (D92-D93)

Plain map of the system that runs beside the live `seo-god` Worker. Detail: [SYSTEM-MAP.md](SYSTEM-MAP.md), decisions D74-D93 in [../implementation/DECISIONS.md](../implementation/DECISIONS.md).

## Who is who
| Person | Where | Can |
|---|---|---|
| Erudience (platform admin) | seo.erudience.com / search.erudience.com | everything below, plus the daily AI amount per website and the stop switch for all websites |
| Agency owner or admin (Erudience, partners) | Agency portal | add websites and clients, invite client users, choose each website's mode, pause it, set the urgent-notice address, switch the weekly email, Apply / Dismiss / Undo changes |
| Agency member | Agency portal | see everything for the agency's websites, including cost; no settings or Apply |
| Client user | Client portal (`#/k/...`) | see their websites, the changes that went live and their results; never cost, proposals or errors |
| Share link (no account) | `#/c/...` | the dashboard only; no autopilot page |

## What runs, and when
One Cloudflare Worker, `seo-autopilot-runner`, every hour at :17. Each tick:
1. **Requests from the portal** (at most 3): an Apply reads the page again, refuses if it changed since the proposal, writes the change at the Cloudflare edge, reads the page back and puts it back if the check fails. An Undo removes the change and brings back what it replaced.
2. **Results**: each live change is compared with the rest of the site in Search Console after 14 and 28 days (win, loss, no clear difference, too little data). **The watch**: a clear loss at 14 days is undone automatically on the next tick. A loss at 28 days is reported; a person can still press Undo.
3. **Weekly email**, from Monday 08:00 London time: agency staff get every site's jobs, proposals, results and AI cost; the site's client users get only the changes made to their site and their results. Each address once a week; a site can switch it off.
4. **One AI job on one website** (websites take turns), unless steps 1-3 took over 2 minutes. The job picks a candidate from the stored audit and Search Console data, runs a Managed Agents session (US$0.50 and 12 minutes at most), passes code checks and a second-model review, and then:
   - mode **off**: nothing runs;
   - mode **report-only**: ends as a *proposal* in the portal (Apply or Dismiss);
   - mode **auto** (only for a website connected through Cloudflare): goes live at once, with the same read-back check and the watch.
Urgent notices (an undo, an error, a pause) are emailed the same day to the website's notice address, if one is set (since D94 every website has one: the agency owner's account address, changeable in the portal).

**Search engines (D94, deployed 2026-12-15):** when a change goes live or is undone, its pages are sent to IndexNow (Bing, Yandex, Seznam, Naver re-read them within days). The key file is served by the Cloudflare edge on every connected website, so nothing is added to the site. Google does not use IndexNow; it still finds changes through the sitemap and links.

**Crawler alerts (D99):** when the weekly crawler refresh shows a search engine or AI assistant being refused on a fifth or more of its fetches (at least 20), Google or Bing getting server errors, or Google not visiting at all, the site's notice address gets an email the same day.

**Weekly email (D98):** each site's block also shows crawler visits by search engines and AI assistants and Bing clicks and impressions, with refused fetches, error pages and crawlers not seen for agency staff only.

**Crawler cache (D97, deployed 2026-12-15):** search engines and AI assistants are served a kept copy of public pages by the edge for 10 minutes, and the last good copy when the website's host refuses them (429) or fails. People always get the website itself, and the system's changes are applied to every copy. Turn it off with the edge Worker variable `CRAWL_CACHE=off`.

**Data the agent sees (D96, deployed 2026-12-15):** the job's search tool now answers from everything stored about the website: Google Search Console queries and pages, Google Analytics visits per landing page, Google's index status per page, phone speed (once `PAGESPEED_API_KEY` is set on seo-god), crawl findings, and two free sources the runner refreshes weekly:
- **Crawler visits (Cloudflare):** which search engines and AI assistants (Google, Bing, ChatGPT, Claude, Perplexity, Meta AI, ...) fetched pages in the last 7 days, and the errors they got. Shown on the portal's Autopilot changes page ("Search engines and AI assistants"); clients see the totals, the agency also sees error paths. Only for websites that run through Cloudflare.
- **Bing Webmaster Tools:** Bing queries, pages, pages in Bing's index and crawl errors (Bing results also feed ChatGPT search).

## Limits and brakes (unchanged from topics 2-3)
Per job US$0.50 / 12 minutes; jobs and changes per day; one change per page per week; a website pauses itself after repeated failures; the daily AI amount is set only by Erudience (no preset); the stop switch pauses everything.

## Billing
Decided later (D93). AI spend is recorded per job and shown per website (30 days) to the agency; Erudience's key pays during the pilot.

## What the runner needs (Worker secrets, added by the owner)
| Secret | Without it |
|---|---|
| `SUPABASE_SERVICE_KEY` | nothing runs |
| `ANTHROPIC_API_KEY` | no AI jobs (requests, results and emails still run) |
| `GOOGLE_KEY_JSON` (same service account as seo-god) | no results and no watch |
| `CF_ANALYTICS_TOKEN` (D96: Cloudflare API token with Zone Read + Analytics Read) | crawler visits are not refreshed |
| `BING_WEBMASTER_API_KEY` (D96) | no Bing data |
Email uses Cloudflare Email Service (`notices@alerts.erudience.com`), no key. `INDEXNOW_KEY` (D94) is a public value, set as a plain variable on both the runner and the edge Worker, not a secret.

## Websites (2026-12-15, D94/D95)
| Website | Mode | Through Cloudflare (Apply / auto possible) |
|---|---|---|
| Erudience, Excel Error Finder, AudioScriptor | report-only | yes |
| Manchester Disrepair Claims | report-only (proposals only) | **not yet**: Cloudflare zone and DNS copy ready, waits for the nameserver change at Namecheap |
| Birmingham Disrepair Claims | report-only (proposals only; resumed 2026-12-15 on the owner's word) | **not yet**: Cloudflare zone and DNS copy ready, waits for the nameserver change at Namecheap |

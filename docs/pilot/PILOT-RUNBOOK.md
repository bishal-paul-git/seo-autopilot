# Pilot runbook: 2 to 3 invited clients, advice only, invoiced by hand

Goal: show over 2 to 4 weeks that the advice is good and the portal works for real clients before adding self-serve
billing. Website changes stay off. Decision D67.

## D69 addendum (approved 30 Nov 2026; docs only, trial ends 7 Dec 2026)
First exception to "Website changes stay off", for Manchester + Birmingham only. Titles + descriptions only, content files only, at `prepare` level (PR-held, a person merges). Two gates: (1) the portal approves the exact work order; (2) a person merges the PR in the site repo. Hosted PRs never auto-merge (D55). Budget: $0.50/day/site, $5 trial total separate from D68's cap, daily check-in, hard stop at $4.25 spent. Pace: max 1 PR/day/site, max 3 pages/site. First pages come from the autopilot's own proposal queue, money pages first. If Birmingham's install is not ready, start Manchester only and keep Birmingham paused. Out of scope: pricing, claim/contact forms, phone numbers, Turnstile, Zapier→HubSpot webhooks, robots/sitemap/headers, redirects, deletions, new pages, templates, workflows, config, outreach, sensitive/legal topics. Stop rules (any one stops it): site paused, `SEO_GOD_PAUSED`, `SEO_AUTOPILOT_PAUSED=true`, or the Vault token removed. Rollback is a GitHub revert by a person; verification is baseline vs post-merge scan + per-change scorecard (D58). Prerequisites before any live change: merge PR #91 (D68) first; Birmingham needs `seo-implement.yml` + `seo-check.yml` + `seo-review.yml` installed; Manchester's implementer needs the D55 `seo-hosted` label copy; the per-site `allow_site_changes` flag is follow-up code work; resolve the Manchester GA4 mismatch before publishing GA4 numbers from a D69 change.

## 0. Before the first client (owner)
1. **Email**
   - In Supabase, open Authentication → SMTP and set up your mail server. Invites are sent through it.
   - In Supabase, open Edge Functions → Secrets and add `SMTP_HOST`, `SMTP_PORT` (465), `SMTP_USER`, `SMTP_PASS`,
     `SMTP_FROM` and `PORTAL_URL` (`https://seo.erudience.com/`).
   - Never paste these values in chat.
   - The `notify` function then sends invites and a daily summary of what needs attention. Until these secrets are
     set, it skips the summaries and gives the reason.
2. **Terms and privacy**: fill in the bracketed items in `TERMS-DRAFT.md` and `PRIVACY-DRAFT.md`, have them checked,
   then they are added to the portal.
3. **Price and invoice**: decide the pilot fee. Each month, download Operations → Usage for invoicing (CSV), which lists
   AI cost and work done per website.

## 1. Add a pilot client (agency owner, in the portal)
1. Add the website. Answer the business brief. Set its daily AI budget on Operations (default $2 a day).
2. On Connections, the client adds the Google service account shown there as a user in Search Console and, for
   Analytics, as a Viewer. The engine links both on its own within a day.
3. Create the client and invite the client's people by email. They see status, reports and requests, never costs or
   internal notes.
4. Approve the strategy draft when it appears. Specialist work starts after that, within the budget.

## 2. Every week (agency)
- **Approvals and Needs a person:** clear them. A report that needed a person still keeps its work: read it, then accept
  or dismiss it.
- **Operations → AI report quality:** the share of reports needing a person. Target: under 15%. It was about 30% on
  2026-11-20 to 24, before D66.
- **Results of changes and the monthly report:** clicks and impressions from Google against the same days last month.

## 3. End of the pilot: what decides the next step
| Question | Evidence |
|---|---|
| Is the advice right? | Share of advice accepted; client feedback; no invented facts found |
| Does it move results? | Results of changes; search results in the monthly report (expect weeks, not days) |
| Does it run on its own? | AI report quality; no run errors; time the agency spent each week |
| Does it pay? | AI cost per website per month (CSV) against the pilot fee |

If all four are yes, the next build is Stripe billing and open sign-up.

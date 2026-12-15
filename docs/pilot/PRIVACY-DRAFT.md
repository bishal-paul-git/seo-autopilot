# Privacy notice (DRAFT, not legal advice, not published)

Status: draft for the owner and a legal reviewer. Every `[BRACKETED]` item must be filled in by the owner. Nothing here
is published until the owner approves it. The facts below describe what the system does today (checked against the code
on 2026-11-24, updated for the Cloudflare edge, the hourly worker, crawler and Bing data and email on 2026-12-15, D104);
if the system changes, this draft must change with it.

## Who we are
SEO Autopilot is operated by [LEGAL ENTITY NAME], [REGISTERED ADDRESS], [COMPANY NUMBER IF ANY].
Contact for privacy questions: [CONTACT EMAIL].

## What we collect, and why
| Data | Where it comes from | Why |
|---|---|---|
| Your name and email address, and your agency's name | You, when you request an invite or create an account | To let you sign in and to contact you about your account |
| The address of each website you add, and its public pages | You add the address; our crawler reads the public pages | To check the website for technical and content problems |
| Answers in the business brief (what the business does, who it serves, its goals) | You | So the advice fits the business |
| Search data: clicks, impressions, positions and index status per page and search term | Google Search Console, read-only, only after you give our Google service account access | To measure results and find what to improve |
| Visits per landing page | Google Analytics 4, read-only, only after you give access | Same |
| Requests and messages you send in the portal | You | To answer them |
| Records of what the system did and who approved what | The system | So every change and decision can be traced |
| Names and email addresses of client users an agency invites | The agency | So clients can sign in to see their own website and receive its weekly email |
| Search-engine and AI-assistant visits to the website: counts per crawler (for example Googlebot, Bingbot, GPTBot) and the addresses of pages that answered them with errors, weekly | Cloudflare's analytics for websites connected through Cloudflare | To show whether search engines and AI assistants can read the website, and to warn the same day when they are refused |
| Bing clicks, impressions, top searches and crawl errors, weekly | Bing Webmaster Tools, read-only, for websites in the Bing account used | To measure results in Bing |
| Every change made to a website: the page, the field, the text before and after, who or what made it, and its result | The system | So any change can be checked and undone exactly |

**Visitors of your website.** When a website is connected through Cloudflare, its visitors' requests pass through
Cloudflare, where our code adjusts search fields in pages (for example a title or description) as they are served.
Our code does not store visitors' requests, IP addresses or cookies. It keeps a copy of a public page for search
engines and AI assistants for up to 24 hours, only for pages served without cookies to a crawler. Cloudflare itself
processes the requests under its own terms with the owner of the Cloudflare account. [CONFIRM WHOSE CLOUDFLARE ACCOUNT
EACH WEBSITE USES AND STATE IT.]

We do not collect payment card details in the portal. [IF BILLING IS ADDED, DESCRIBE IT HERE.]

## Who processes it for us
- **Supabase** (database and sign-in), region [SUPABASE PROJECT REGION].
- **Cloudflare** (runs the scheduled engine and the hourly worker; sits in front of websites connected through it;
  provides the crawler-visit analytics; sends notices and the weekly email through Cloudflare Email Service).
- **Hostinger** (hosts the portal page).
- **Anthropic** (the AI model that writes advice and proposed changes, including Claude Managed Agents sessions). It
  receives the website data needed for a task: public page content, search data and the business brief. [CHECK AND STATE ANTHROPIC'S DATA RETENTION TERMS FOR THE API ACCOUNT USED.]
- **Google** (Search Console and Analytics, read-only, using the access you grant).
- **Microsoft Bing** (Bing Webmaster Tools, read-only) and the IndexNow search engines, which receive the addresses of
  pages after a change so they can read them again.
- Email is sent through Cloudflare Email Service (above); Resend only if it is set up as a fallback.

## How long we keep it
[RETENTION PERIOD, e.g. while the account is active and N months after it closes.] You can ask us to delete your
account and its data at [CONTACT EMAIL].

## Your rights
[LIST THE RIGHTS THAT APPLY UNDER THE GOVERNING LAW, e.g. UK GDPR: access, correction, deletion, objection, complaint
to the ICO.]

## Cookies and storage
The portal keeps you signed in using your browser's local storage. It sets no advertising or tracking cookies.
[CONFIRM BEFORE PUBLISHING; UPDATE IF ANALYTICS IS ADDED TO THE PORTAL.]

## Changes
We will post changes here and tell account owners by email. Last updated: [DATE].

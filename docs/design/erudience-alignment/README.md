# SEO Autopilot × Erudience: visual alignment proposal (D76)

Status: **proposal for the owner's choice. Nothing here is applied to the product, built, merged or deployed.**
Brief: `docs/ERUDIENCE-VISUAL-ALIGNMENT.md` on branch `design/erudience-family-review-20261215` (commit bcd8e2b).
Previews show the real portal page (`cloud/portal/app/index.html`, built by `cloud/portal/build.mjs`) with synthetic example data, served by a local stand-in for Supabase. Regenerate with `node docs/design/erudience-alignment/capture.mjs`.

## 1. Baseline (what is there today)
- **Hosted portal** (`cloud/portal/app/index.html`): one HTML file, served at seo.erudience.com, configured by `cloud/portal/build.mjs` (`PORTAL_PUBLIC_URL` default `https://seo.erudience.com`; `robots.txt` and `sitemap.xml` point there). The domain is mapped to Hostinger `public_html/seo-portal` (history: `docs/implementation/history/STATUS-to-2026-11-12.md`). Not checked live in this session because the proxy blocks the domain.
- **Open-source site** (`site/`, GitHub Pages, from `scripts/build-site.mjs`): docs for self-hosting. Not restyled here.
- **Already good, kept:** semantic tokens on `:root` with light and dark themes, Geist and Geist Mono, a clear rail and tab bar layout, plain-English KPI cards, the D59 landing page with honest copy (invite-only, no prices, no guarantees), phone layout without sideways scrolling.
- **Found:** the current accent `#0f9d74` gives white button text a contrast of **3.4:1**, below WCAG AA for normal text (4.5:1). All three variants fix that. A few colours are hard-coded rather than tokens (`.dot.live`, the landing eyebrow, the hero's secondary button border, the brand mark's stroke); the variants route them through tokens.

## 2. The three variants
All three change **only colour tokens, surface texture and the endorsement**. Layout, navigation, routes, copy, data and behaviour are unchanged. Typography stays Geist / Geist Mono.

| Token (role) | Current | A · Evolution | B · Family | C · Signal |
|---|---|---|---|---|
| `--bg` page | #f4f5f7 | #f4f5f4 | #f6f1e9 Paper | #f3f5f7 |
| `--panel` cards | #ffffff | #ffffff | #fffcf6 | #ffffff |
| `--ink` text | #0f1419 | #111513 | #14120e Ink | #0d1418 |
| `--muted` secondary text | #636c78 | #5d6661 | #625c51 | #5a6670 |
| `--line` borders | #e3e6eb | #e0e4e1 | #e3dacb | #dde3e8 |
| `--side` rail / hero | #0c0f14 | #0b0f0d Night | #0e2a22 Forest | #0a1519 |
| `--side-ink` rail text | #cdd4dd | #cfd7d2 | #d6e6dd | #cbd8de |
| `--accent` buttons, links, "up" | #0f9d74 | #0b7a57 | #0e6b4e | #0a6c87 |
| `--accent-soft` pills, icons | #e2f5ed | #dcf2e8 | #cdebdc Mint | #dcedf3 |
| `--chart` main series | #0f9d74 | #10b981 Emerald | #0e8a63 | #0e9cc0 |
| `--chart-2` second series | #8e9aab | #9aa49f | #b7ab96 | #10b981 Emerald |
| `--endorse` (new) | – | #10b981 | #10b981 | #10b981 |
| Dark `--accent` | #34c99c | #34d399 | #34d399 | #38bdf8 |
| Texture | none | none | paper grain, 5% | 28 px data grid, 4.5% |

Contrast (WCAG 2.x ratio, AA needs 4.5 for body text):

| Pair | Current | A | B | C |
|---|---|---|---|---|
| Button text on accent | **3.4** | 5.3 | 6.5 | 6.0 |
| Accent on card | **3.4** | 5.3 | 6.3 | 6.0 |
| Accent on soft (pills) | **3.0** | 4.6 | 5.1 | 5.0 |
| Muted on page | 4.9 | 5.4 | 5.9 | 5.4 |
| Rail muted on rail | 5.4 | 6.2 | 6.9 | 5.8 |
| Endorsement dot/text on rail | 9.1 | 7.6 | 6.0 | 7.3 |
| Dark: accent on card | 8.3 | 9.4 | 8.8 | 8.2 |

- **A · Evolution** (minimal change): today's portal moved onto Erudience Night and a deeper Emerald. Reads as the same product, now visibly from the same family. Lowest risk.
- **B · Family** (strongest alignment): Paper, Forest and Ink from the parent, Mint for soft states, a faint paper grain. Closest to erudience.com; warmer, editorial. Data tables and charts sit on cream, which is calmer but slightly lower in "instrument" feel.
- **C · Signal** (product-led): a deep teal accent of its own on graphite, a faint data grid behind the work area, mono numerals for KPIs. Emerald appears only for the endorsement, "live" dots and the second chart series. Most distinct; still clearly related through the green-teal temperature and the endorsement.

Endorsement in all three: "• by Erudience" next to the product name in the landing header and the app rail (desktop), and "SEO Autopilot is an Erudience product" in the landing footer. Logo unchanged.

## 2a. Revision 2 (2026-12-14, owner feedback)
The owner liked B as well as C but found B's background too dull, and asked for proper sections in both, with our colours used to highlight and mark notices. Changes in `variants.css`:
- **B**: page #fbf9f4 (brighter paper), cards #ffffff, grain removed. Bands: Forest #0e2a22 (site summary card, How it works, footer), Mint band #e6f5ec (What it does, Safety, Request an invite), white (Ways to use it, What you get, Questions). Emerald #10b981 marks headings, step numbers, the active menu item, KPI tops and the notice edge.
- **C**: the same section system in its own colours: graphite #0a1519 bands with the data grid, teal band #e7f3f7, teal mark #0e9cc0. Emerald stays for the endorsement, live and good.
- **Both**: the site summary on Overview becomes a brand-dark card; notices are tinted by kind (warning amber, done green, information brand tint); FAQ items open with a brand border.
- Contrast (rev 2): B button 6.5, pill 5.6, muted on page 6.7, muted on band 6.3, text on Forest 8.1, step number 6.0; C button 6.0, pill 5.0, muted on page 5.9, muted on band 5.5, text on graphite 7.3, step number 5.8. All pass AA.
- Shortlist: **B and C**. A stays as the minimal fallback.

## 3. Front page (seo.erudience.com, logged out)
Keep the D59 landing and its copy. Proposed additions, shown in the `landing-*-full.png` previews:
1. **Hero with the real product**: the website Overview next to the headline, captioned "Example data".
2. **Ways to use it**: hosted portal (invite-only), your own GitHub (open source, your keys), command line (`npx github:bishal-paul-git/seo-autopilot`), AI assistants (read-only MCP server). All four exist in this repository today.
3. **Endorsement** in header and footer.
No prices, testimonials, numbers or new claims. Company-wide copy and sitemap are being decided separately, so nothing else is proposed.

Route map, current and proposed (no new routes needed now):

| Route | Today | Proposed |
|---|---|---|
| `#/` logged out | Landing (D59) | Same, plus product view, "Ways to use it", endorsement |
| `#/login`, `#/signup` | Sign in, invite-only sign-up | Same, new colours |
| `#/s/<id>/<page>` | Agency views of a website | Same, new colours |
| `#/c/<token>` | Client share link (agency brand colour overrides accent) | Same; the agency colour override keeps working |
| `site/` (GitHub Pages) | Open-source docs | Unchanged for now; later only if the owner wants it aligned |
| Later, only if justified | – | `/docs` link to the open-source docs; a changelog page once releases are public |

## 4. Implementation impact (after a choice)
- One file: replace the token values in `:root` and the dark blocks of `cloud/portal/app/index.html`, route the four hard-coded colours through tokens, add the endorsement markup (2 places) and, for the front page, the hero figure and one section.
- A real screenshot file for the hero (taken from example data, like these previews) shipped next to `index.html`; `build.mjs` copies it.
- Tests: existing portal tests (`test/portal-*.test.mjs`) must stay green; add a contrast check on the token pairs above and keep the phone no-sideways-scroll check. Agency brand colours on client links (`brand.color`) still override `--accent`.
- Deployment stays a separate, owner-approved step (D75: the live system is not touched by design work).

## 5. Recommendation
**C · Signal**, with B's endorsement treatment. Reason: SEO Autopilot is a data-heavy instrument; a product accent of its own keeps it distinct among Erudience products, the teal stays in the parent's green family, and the parent Emerald still appears where it carries meaning ("live", "good", the endorsement). If the family should look as close as possible, choose **B**; if the goal is the smallest change, **A**.

## Files
- `variants.css`: the three variants as token overrides (`html[data-variant="a|b|c"]`).
- `capture.mjs`: renders the previews (local, no network).
- `previews/`: `overview-<variant>-<desktop|phone>.png`, `landing-<variant>-<desktop|phone>.png`; the full-length front pages (`*-full.png`) are regenerated locally and not committed.

## 3. Decision (2026-12-14)
The owner chose **B · Family**. It is applied to `cloud/portal/app/index.html` (D77), so the portal's own look is now Family and the `current` previews from `capture.mjs` show it. The hero screenshot from the front-page proposal is not applied (separate decision). Deployment is a separate approved step.


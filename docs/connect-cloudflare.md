# Connect a website through Cloudflare

How every website reaches the new system's write route (D83, D85). The same steps are on the portal: a website's
**Connections** page, card **Connect through Cloudflare**, which also checks the first and last step live.

## What it does
Cloudflare sits between visitors and the website. The website and its hosting stay as they are. The edge service
(`cloud/autopilot/edge-worker/`) changes titles, meta descriptions, main headings and structured data as pages pass
through. Each change is a row in the system's database, undone within about a minute. If someone edits the same text in
the website itself, the website's own text wins ("drift"). If anything fails, the page is served exactly as the host
sends it. Cloudflare's Free plan is enough.

## Ways to connect
| Way | For | State |
|---|---|---|
| The domain's DNS in the agency's Cloudflare account | Websites the agency runs itself | Ready; the edge service runs in that account |
| The domain's DNS in the owner's own Cloudflare account, with a limited API token | Customers who keep their own account | Planned, not built: the token (one domain; Workers routes and scripts) would let the system install the edge service there |
| GitHub pull requests | Websites whose code is in GitHub | Built in the live system; a person merges each pull request |
| Advice only | Anything else | Built; a person makes the change |

## Steps (website owner)
1. **Add the domain to Cloudflare.** dash.cloudflare.com › Add a domain › the registrable domain (`example.com`,
   `example.co.uk`; not `www`) › Free plan. Cloudflare copies the DNS records it can find.
2. **Check every DNS record before switching.** Compare with the current DNS host (Hostinger: hPanel › Domains › the
   domain › DNS / Nameservers). Every A, AAAA and CNAME record, and above all email: MX, and TXT for SPF, DKIM and
   DMARC. A missing email record stops email. Set every record to **DNS only** (grey cloud) for now.
3. **Change the nameservers** at the registrar (Hostinger: Domains › the domain › DNS / Nameservers › Change
   nameservers) to the two Cloudflare shows. Usually active within an hour, at most a day; the site keeps working.
   Then SSL/TLS › Overview › **Full (strict)** (the host needs a valid certificate; Hostinger's is free).

## Steps (platform admin, each with the owner's go)
4. Turn the proxy on (orange cloud) for the apex and `www`, add the route `<domain>/*` to `seo-autopilot-edge`, and check
   pages, forms, widgets and the sitemap. The portal's card turns green when
   `https://<domain>/.well-known/seo-autopilot-edge` answers.
5. Turn on `edge_enabled` for the site, report-only first.

Rollback: remove the route, or set the records back to DNS only; the nameservers can go back to the old host.

**Sites behind Hostinger's CDN (`server: hcdn`):** found 2026-12-15 (D86) that Hostinger's CDN refuses traffic coming
through Cloudflare's proxy (421 on `www`, 429 rate limits on the apex). Before step 4 on such a site, either turn
Hostinger's CDN off and point the Cloudflare records at the origin server, or get Hostinger to allow Cloudflare. Also turn
off Cloudflare's email obfuscation (it rewrites page HTML) before proxying.
What worked for erudience.com (D87): fetch the site straight from the origin first (same page, valid certificate); change
the records to the origin's address while still DNS only; turn Hostinger's CDN off in hPanel (Websites → the site →
Performance → CDN); then set the records to Proxied and check every sitemap page.

## Planning a move (platform admin)
`node scripts/dns-move-plan.mjs <domain> <current-host-records.json> [cloudflare-records.json]` lists every record to
create in Cloudflare (DNS only), the email records on their own with present/missing, and notes (ALIAS becomes a CNAME,
Hostinger CDN behind Cloudflare). It exits 0 only when Cloudflare has every record and none is proxied: that is the
moment the nameservers can change. No network; the record lists come from the hosts' APIs or dashboards.

## What the portal checks
- Nameservers, through public DNS over HTTPS (cloudflare-dns.com) from the viewer's browser.
- The edge service's health address on the website (`/.well-known/seo-autopilot-edge`, JSON, no site data).
Nothing else is read, and no key is needed for either check.

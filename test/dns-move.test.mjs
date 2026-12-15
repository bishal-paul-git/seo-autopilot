// DNS move to Cloudflare (D85): records from the current host become DNS-only Cloudflare records, email records are
// listed on their own, ALIAS becomes CNAME, the zone's own NS/SOA are not copied, and "ready" needs every record present
// and nothing proxied. Fixture: a made-up domain on Hostinger-style records.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromHostinger, fromCloudflare, planMove, toCloudflare, isEmail, fqdn, planText } from "../src/autopilot/dns-move.mjs";

const D = "example.test";
const ZONE = [
  { name: "@", type: "ALIAS", ttl: 300, records: [{ content: "example.test.cdn.hstgr.net.", is_disabled: false }] },
  { name: "www", type: "CNAME", ttl: 300, records: [{ content: "www.example.test.cdn.hstgr.net.", is_disabled: false }] },
  { name: "@", type: "MX", ttl: 14400, records: [{ content: "10 mx2.hostinger.com.", is_disabled: false }, { content: "5 mx1.hostinger.com.", is_disabled: false }] },
  { name: "@", type: "TXT", ttl: 3600, records: [{ content: "\"v=spf1 include:_spf.mail.hostinger.com ~all\"", is_disabled: false }] },
  { name: "_dmarc", type: "TXT", ttl: 3600, records: [{ content: "\"v=DMARC1; p=none\"", is_disabled: false }] },
  { name: "hostingermail-a._domainkey", type: "CNAME", ttl: 300, records: [{ content: "hostingermail-a.dkim.mail.hostinger.com.", is_disabled: false }] },
  { name: "ftp", type: "A", ttl: 1800, records: [{ content: "192.0.2.10", is_disabled: false }, { content: "192.0.2.11", is_disabled: true }] },
  { name: "@", type: "NS", ttl: 86400, records: [{ content: "ns1.dns-parking.com.", is_disabled: false }] },
];

test("dns move: Hostinger records normalised; disabled and the zone's own NS dropped; ALIAS → CNAME; MX priority split", () => {
  assert.equal(fqdn("@", D), D); assert.equal(fqdn("www", D), `www.${D}`); assert.equal(fqdn(`a.${D}.`, D), `a.${D}`);
  const r = fromHostinger(ZONE, D);
  assert.equal(r.length, 8);
  assert.ok(!r.some((x) => x.type === "NS"));
  assert.ok(!r.some((x) => x.content === "192.0.2.11"));
  const apex = r.find((x) => x.name === D && x.type === "CNAME");
  assert.equal(apex.content, "example.test.cdn.hstgr.net"); assert.equal(apex.aliased, true);
  assert.deepEqual(r.filter((x) => x.type === "MX").map((x) => [x.priority, x.content]), [[10, "mx2.hostinger.com"], [5, "mx1.hostinger.com"]]);
  assert.equal(r.find((x) => x.name === `_dmarc.${D}`).content, "v=DMARC1; p=none");
  assert.equal(r.filter(isEmail).length, 5, "2 MX, SPF, DMARC, DKIM");
});

test("dns move: empty Cloudflare → everything to create, DNS only; then ready once copied; proxied or missing email blocks it", () => {
  const src = fromHostinger(ZONE, D);
  const first = planMove(src, [], D);
  assert.equal(first.ready, false); assert.equal(first.create.length, 8);
  assert.ok(first.email.every((e) => !e.present));
  assert.match(first.notes.join(" "), /ALIAS becomes a CNAME \(Cloudflare flattens it at the apex\)/);
  assert.match(first.notes.join(" "), /Hostinger's CDN/);
  const bodies = toCloudflare(first.create);
  assert.ok(bodies.every((b) => b.proxied === false && b.ttl === 1));
  assert.deepEqual(bodies.find((b) => b.type === "MX" && b.content === "mx1.hostinger.com").priority, 5);

  // Cloudflare's list after copying (its own shape: full names, priority separate, TXT quoted).
  const cf = bodies.map((b, i) => ({ id: `r${i}`, ...b, content: b.type === "TXT" ? `"${b.content}"` : b.content }));
  const done = planMove(src, fromCloudflare(cf, D), D);
  assert.equal(done.ready, true); assert.equal(done.create.length, 0); assert.ok(done.email.every((e) => e.present));
  assert.match(planText(done, D), /READY/);

  const proxied = planMove(src, fromCloudflare(cf.map((r) => r.name === D ? { ...r, proxied: true } : r), D), D);
  assert.equal(proxied.ready, false); assert.match(proxied.notes.join(" "), /proxied in Cloudflare already/);

  const noDkim = planMove(src, fromCloudflare(cf.filter((r) => !/_domainkey/.test(r.name)), D), D);
  assert.equal(noDkim.ready, false);
  assert.match(planText(noDkim, D), /hostingermail-a\._domainkey\.example\.test[\s\S]*\[MISSING\]/);
});

// Notices by email (D81, topic 3 question 2). Pure: decides which notices are emailed at once and writes the email.
// Sending is the caller's job (SMTP, the same kind of route as the live notify function), and the address lives in the
// settings record (`notify: { channel: "email", to }`), never in this repository. While notify is empty, notices stay in
// the system's notice list only.

// Sent the same day, one email per notice: a change was undone, a job broke, a site or everything was paused.
// D99: crawler-alert (a search engine or AI assistant is being refused) is urgent too: it costs visibility every day.
export const URGENT = ["change-undone", "job-error", "site-paused", "stop-switch", "crawler-alert"];
// Auto + notice changes are told the same day too, but together: one email listing the day's changes.
export const BATCHED = ["change-applied"];

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
export const validEmail = (s) => typeof s === "string" && s.length <= 254 && EMAIL.test(s);

const LABEL = {
  "change-undone": "A change was undone",
  "job-error": "A job stopped with an error",
  "site-paused": "A site was paused",
  "stop-switch": "The stop switch changed",
  "change-applied": "Change made (Auto + notice)",
  "crawler-alert": "Crawlers are being refused",
};
const clean = (s, n = 2000) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, n);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Where this site's notices go: an email address, or null (notice list only). */
export function recipient(settings = {}) {
  const n = settings.notify;
  return n && n.channel === "email" && validEmail(n.to) ? n.to : null;
}

/**
 * Split undelivered notices into the emails to send now. notices: [{ id, kind, siteName, text, created_at }].
 * Returns [{ to, ids, subject, text, html }]: one email per urgent notice, one for all batched ones. Empty without a
 * recipient. The caller marks the ids delivered only after the send succeeds.
 */
export function emailsFor(notices = [], settings = {}, portalUrl = "") {
  const to = recipient(settings);
  if (!to) return [];
  const open = notices.filter((n) => !n.delivered_at);
  const out = open.filter((n) => URGENT.includes(n.kind)).map((n) => ({ to, ids: [n.id], ...compose([n], portalUrl) }));
  const batch = open.filter((n) => BATCHED.includes(n.kind));
  if (batch.length) out.push({ to, ids: batch.map((n) => n.id), ...compose(batch, portalUrl) });
  return out;
}

/** Subject and body for one or more notices. Everything quoted is data from the system's own records. */
export function compose(items, portalUrl = "") {
  const link = String(portalUrl || "").replace(/#.*$/, "");
  const first = items[0] || {};
  const subject = items.length === 1
    ? clean(`SEO Autopilot: ${LABEL[first.kind] || first.kind}${first.siteName ? ` on ${first.siteName}` : ""}`, 150)
    : `SEO Autopilot: ${items.length} changes made today`;
  const lines = items.map((n) => `- ${LABEL[n.kind] || n.kind}${n.siteName ? ` · ${clean(n.siteName, 120)}` : ""}: ${clean(n.text)}`);
  const text = `${lines.join("\n")}\n\n${link ? `Open SEO Autopilot: ${link}\n\n` : ""}Every change is stored with its before state and can be put back.`;
  const html = `<div style="font-family:system-ui,Arial,sans-serif;font-size:14px;color:#111"><ul>${items.map((n) =>
    `<li style="margin:0 0 8px"><b>${esc(LABEL[n.kind] || n.kind)}</b>${n.siteName ? ` · ${esc(clean(n.siteName, 120))}` : ""}<br>${esc(clean(n.text))}</li>`).join("")}</ul>${
    link ? `<p><a href="${esc(link)}">Open SEO Autopilot</a></p>` : ""}<p style="color:#666;font-size:12px">Every change is stored with its before state and can be put back.</p></div>`;
  return { subject, text, html };
}

// The write route for sites behind the Cloudflare edge Worker (topic 4, D83): the `applier` that runJob() in
// src/autopilot/runner.mjs takes. apply() stores the job's changes as edge overrides; undo() removes them and brings
// back any override they replaced. Nothing touches the site's own code or hosting.
//
// db is injected: { active(key, field), insert(row) -> id, remove(id, reason), restore(id) }. makeRestStore() below is
// the Supabase implementation (service role, schema `autopilot` exposed to the Data API). After a write, apply waits
// until the Worker's cache has expired (settleMs), so the live check that follows reads what visitors get.

import { toOverrides, EDGE_FIELDS } from "../../../src/autopilot/edge.mjs";
import { CACHE_SECONDS } from "../edge-worker/worker.mjs";

export function makeEdgeApplier({ db, jobId = null, settleMs = (CACHE_SECONDS + 5) * 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const written = []; // [{ url, id, replacedId }] for this job, newest last

  async function apply(site, changes) {
    if (!site?.edgeEnabled) throw new Error("the edge route is not switched on for this site");
    const { ok, overrides, problems } = toOverrides(changes);
    if (!ok) throw new Error(problems.join("; "));
    for (const o of overrides) {
      let replacedId = null;
      if (o.field !== "jsonld") {
        const cur = await db.active(o.key, o.field);
        if (cur) { await db.remove(cur.id, `replaced by job ${jobId || "?"}`); replacedId = cur.id; }
      }
      const id = await db.insert({ site_id: site.id, job_id: jobId, page_key: o.key, url: o.url, field: o.field, before: o.before, after: o.after });
      written.push({ url: o.url, id, replacedId });
    }
    if (settleMs > 0) await sleep(settleMs);
  }

  // before: the page states stored before apply (keys are the changed URLs). Undo in reverse order.
  async function undo(site, before = {}) {
    const urls = new Set(Object.keys(before));
    for (const w of [...written].reverse()) {
      if (urls.size && !urls.has(w.url)) continue;
      await db.remove(w.id, "undone");
      if (w.replacedId) await db.restore(w.replacedId);
    }
    if (settleMs > 0) await sleep(settleMs);
  }

  return { apply, undo, written, supports: (field) => EDGE_FIELDS.includes(field) };
}

/** Supabase Data API store for autopilot.edge_overrides, with the service-role key (server side only). */
export function makeRestStore({ url, serviceKey, fetchImpl = fetch }) {
  const base = `${url}/rest/v1/edge_overrides`;
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json", "accept-profile": "autopilot", "content-profile": "autopilot" };
  const call = async (u, init = {}) => {
    const r = await fetchImpl(u, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`edge_overrides: HTTP ${r.status}`);
    return r.status === 204 ? null : r.json();
  };
  const q = encodeURIComponent;
  return {
    async active(key, field) {
      const rows = await call(`${base}?select=id&page_key=eq.${q(key)}&field=eq.${q(field)}&removed_at=is.null&limit=1`);
      return rows[0] || null;
    },
    async insert(row) {
      const rows = await call(base, { method: "POST", headers: { prefer: "return=representation" }, body: JSON.stringify(row) });
      return rows[0].id;
    },
    async remove(id, reason) {
      await call(`${base}?id=eq.${q(id)}`, { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ removed_at: new Date().toISOString(), removed_reason: reason }) });
    },
    async restore(id) {
      await call(`${base}?id=eq.${q(id)}`, { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ removed_at: null, removed_reason: null }) });
    },
  };
}

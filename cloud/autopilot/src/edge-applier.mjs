// The write route for sites behind the Cloudflare edge Worker (topic 4, D83): the `applier` that runJob() in
// src/autopilot/runner.mjs takes. apply() stores the job's changes as edge overrides; undo() removes them and brings
// back any override they replaced. Nothing touches the site's own code or hosting.
//
// db is injected: { active(key, field), insert(row) -> id, remove(id, reason), restore(id) }. makeRestStore() below is
// the Supabase implementation (service-role-only functions from 0003; the `autopilot` schema is not exposed). After a write, apply waits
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

/** Supabase store for autopilot.edge_overrides through the service-role-only functions in 0003 (server side only). */
export function makeRestStore({ url, serviceKey, fetchImpl = fetch }) {
  const rpc = async (name, args) => {
    const r = await fetchImpl(`${url}/rest/v1/rpc/${name}`, {
      method: "POST", body: JSON.stringify(args),
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
    });
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    const t = await r.text();
    return t ? JSON.parse(t) : null;
  };
  return {
    async active(key, field) { const id = await rpc("autopilot_edge_active", { p_key: key, p_field: field }); return id ? { id } : null; },
    async insert(row) {
      return rpc("autopilot_edge_insert", { p_site: row.site_id, p_job: row.job_id, p_key: row.page_key, p_url: row.url, p_field: row.field, p_before: row.before, p_after: row.after });
    },
    async remove(id, reason) { await rpc("autopilot_edge_remove", { p_id: id, p_reason: reason }); },
    async restore(id) { await rpc("autopilot_edge_restore", { p_id: id }); },
  };
}

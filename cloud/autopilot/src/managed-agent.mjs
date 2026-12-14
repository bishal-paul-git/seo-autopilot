// One job = one Claude Managed Agents session (topic 2, step 3). Implements agent.run(brief, caps) for the runner in
// src/autopilot/runner.mjs.
//
// Caps: the money cap is the session budget (enforced by the platform before every model request; the session pauses
// with stop_reason budget_reached). The time cap is a timer here that interrupts the session. Either way the job ends
// as "stopped" and nothing is applied.
//
// client is an @anthropic-ai/sdk client; tools = { readPage(url), searchData(query) } answered by this system and
// limited to the job's site. Text that comes back from those tools is data: the agent's system prompt says so and
// every result still goes through the code gates.

import { briefText } from "../../../src/autopilot/brief.mjs";

const cents = (usd) => String(Math.max(1, Math.round(usd * 100)));
const usdOf = (listCost) => (listCost && listCost.currency === "USD" ? Number(listCost.amount) / 100 : 0);
const sameSite = (url, host) => { try { return new URL(url).hostname.replace(/^www\./, "") === String(host).replace(/^www\./, ""); } catch { return false; } };

export function makeAgentRunner({ client, agentId, environmentId, tools, log = () => {} }) {
  return {
    async run(brief, { maxUsd, maxMinutes }) {
      const session = await client.beta.sessions.create({
        agent: agentId,
        environment_id: environmentId,
        title: `${brief.type} ${brief.jobId}`,
        metadata: { job_id: String(brief.jobId), site: brief.site.host },
        async_tools: { type: "enabled" },
        budget: { type: "limit", max_list_cost: { amount: cents(maxUsd), currency: "USD" } },
      });
      const started = Date.now();
      let result = null, stop = null, listCost = null, interrupted = false;
      const seen = new Set();
      const send = (events) => client.beta.sessions.events.send(session.id, { events });
      const timer = setTimeout(() => { interrupted = true; send([{ type: "user.interrupt" }]).catch(() => {}); }, maxMinutes * 60000);

      async function answer(ev) {
        // Unattended: a call the platform wants a person to approve is denied; a denied call is answered by the server.
        if (ev.evaluated_permission === "ask") return send([{ type: "user.tool_confirmation", tool_use_id: ev.id, result: "deny" }]);
        if (ev.evaluated_permission !== "allow") return;
        let text;
        if (ev.name === "submit_change") { result = ev.input; text = "Received. It will be checked automatically."; }
        else if (ev.name === "read_page") text = sameSite(ev.input?.url, brief.site.host) ? JSON.stringify(await tools.readPage(ev.input.url)) : "Refused: only pages of the job's own site can be read.";
        else if (ev.name === "search_site_data") text = JSON.stringify(await tools.searchData(String(ev.input?.query || "").slice(0, 200)));
        else text = `Unknown tool ${ev.name}.`;
        return send([{ type: "user.custom_tool_result", custom_tool_use_id: ev.id, content: [{ type: "text", text }] }]);
      }

      // Returns true when the turn is over.
      async function handle(ev) {
        if (seen.has(ev.id)) return false;
        seen.add(ev.id);
        switch (ev.type) {
          case "agent.custom_tool_use": await answer(ev); return false;
          case "session.usage": listCost = ev.list_cost || listCost; return false;
          case "session.error": log("session.error", session.id, ev); return false;
          case "session.status_terminated": stop = stop || "terminated"; return true;
          case "session.status_idle": {
            const why = ev.stop_reason?.type;
            if (why === "requires_action") return false;
            stop = interrupted ? "time_cap" : why === "end_turn" ? (result ? "done" : "no_result") : why || "idle";
            return true;
          }
          default: return false;
        }
      }

      try {
        // Stream first, then send the brief; on a dropped stream, read the history before reconnecting (no SSE replay).
        let over = false;
        for (let attempt = 0; attempt < 4 && !over; attempt++) {
          const stream = await client.beta.sessions.events.stream(session.id);
          if (attempt === 0) await send([{ type: "user.message", content: [{ type: "text", text: briefText(brief) }] }]);
          else for await (const ev of client.beta.sessions.events.list(session.id)) if ((over = await handle(ev))) break;
          if (!over) for await (const ev of stream) if ((over = await handle(ev))) break;
        }
        if (!over) stop = "stream_lost";
      } finally {
        clearTimeout(timer);
      }
      if (!listCost) { try { listCost = (await client.beta.sessions.retrieve(session.id)).usage?.list_cost; } catch (e) { log("usage read failed", e.message); } }
      // Sessions are kept (not archived or deleted) so every job's transcript stays available for audit.
      return { result, stop, usd: usdOf(listCost), minutes: Math.round((Date.now() - started) / 6000) / 10, sessionId: session.id };
    },
  };
}

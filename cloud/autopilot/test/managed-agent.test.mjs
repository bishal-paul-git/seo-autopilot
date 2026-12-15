// The Managed Agents adapter and the reviewer against a fake client with the SDK's method shapes. No network, no
// key: this proves the event handling, not the live API (that needs a real session, an owner-approved step).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeAgentRunner } from "../src/managed-agent.mjs";
import { makeReviewer } from "../src/review.mjs";
import { AGENT, TOOLS } from "../src/agent-config.mjs";

const brief = { jobId: "j1", type: "titles-meta", site: { host: "example.com" }, pages: [], allowedFields: ["title"] };
const good = { changes: [], why: "nothing to change", evidence: ["impressions 1200"], expected_effect: "none", undo: "n/a" };

function fakeClient(script, { usage = { amount: "23", currency: "USD" } } = {}) {
  const sent = [];
  let kick; const started = new Promise((r) => { kick = r; });
  const client = {
    sent,
    beta: { sessions: {
      create: async (p) => { client.created = p; return { id: "sesn_1" }; },
      retrieve: async () => ({ usage: { list_cost: usage } }),
      events: {
        send: async (_id, { events }) => { sent.push(...events); if (events.some((e) => e.type === "user.message")) kick(); return {}; },
        stream: async () => (async function* () { await started; for (const e of script) yield e; })(),
        list: async function* () {},
      },
    } },
  };
  return client;
}

const tools = { readPage: async (u) => ({ url: u, title: "Home" }), searchData: async () => [] };

test("agent config: no shell, file or web tools; a publish tool does not exist", () => {
  assert.equal(TOOLS[0].default_config.enabled, false);
  assert.ok(!TOOLS[0].configs, "no built-in tool is switched back on");
  assert.deepEqual(TOOLS.slice(1).map((t) => t.name), ["read_page", "search_site_data", "submit_change"]);
  assert.equal(AGENT.model, "claude-opus-5-5");
});

test("runner: budget set in cents, tools answered, result captured, cost read", async () => {
  const c = fakeClient([
    { id: "e1", type: "agent.custom_tool_use", name: "read_page", input: { url: "https://example.com/a" }, evaluated_permission: "allow" },
    { id: "e2", type: "agent.custom_tool_use", name: "read_page", input: { url: "https://evil.test/" }, evaluated_permission: "allow" },
    { id: "e3", type: "agent.custom_tool_use", name: "search_site_data", input: { query: "x" }, evaluated_permission: "ask" },
    { id: "e4", type: "agent.custom_tool_use", name: "submit_change", input: good, evaluated_permission: "allow" },
    { id: "e5", type: "session.usage", list_cost: { amount: "31", currency: "USD" } },
    { id: "e6", type: "session.status_idle", stop_reason: { type: "end_turn" } },
  ]);
  const r = await makeAgentRunner({ client: c, agentId: "agent_1", environmentId: "env_1", tools }).run(brief, { maxUsd: 0.5, maxMinutes: 20 });
  assert.deepEqual(c.created.budget, { type: "limit", max_list_cost: { amount: "50", currency: "USD" } });
  assert.equal(r.stop, "done"); assert.deepEqual(r.result, good); assert.equal(r.usd, 0.31);
  const results = c.sent.filter((e) => e.type === "user.custom_tool_result");
  assert.match(results[0].content[0].text, /Home/);
  assert.match(results[1].content[0].text, /Refused/);
  assert.ok(c.sent.some((e) => e.type === "user.tool_confirmation" && e.tool_use_id === "e3" && e.result === "deny"));
});

test("runner: budget pause and no result both stop the job; cost falls back to the session record", async () => {
  const paused = await makeAgentRunner({ client: fakeClient([{ id: "a", type: "session.status_idle", stop_reason: { type: "budget_reached" } }]), agentId: "a", environmentId: "e", tools })
    .run(brief, { maxUsd: 0.5, maxMinutes: 20 });
  assert.equal(paused.stop, "budget_reached"); assert.equal(paused.usd, 0.23);
  const none = await makeAgentRunner({ client: fakeClient([{ id: "a", type: "session.status_idle", stop_reason: { type: "end_turn" } }]), agentId: "a", environmentId: "e", tools })
    .run(brief, { maxUsd: 0.5, maxMinutes: 20 });
  assert.equal(none.stop, "no_result");
});

function fakeMessages(res) { return { beta: { messages: { create: async (p) => { fakeMessages.last = p; if (res instanceof Error) throw res; return res; } } } }; }

test("reviewer: only a clear pass passes; refusals, errors and bad JSON fail", async () => {
  const ok = await makeReviewer({ client: fakeMessages({ model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: "text", text: '{"verdict":"pass","reasons":[]}' }] }) })(brief, good);
  assert.equal(ok.pass, true); assert.equal(ok.usd, 0.003);
  assert.equal(fakeMessages.last.output_config.format.type, "json_schema");
  for (const res of [
    { model: "claude-sonnet-5-5", stop_reason: "refusal", usage: {}, content: [] },
    { model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: "looks fine" }] },
    { model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: '{"verdict":"fail","reasons":["spammy"]}' }] },
    new Error("network"),
  ]) assert.equal((await makeReviewer({ client: fakeMessages(res) })(brief, good)).pass, false);
});

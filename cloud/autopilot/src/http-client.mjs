// A small fetch-based stand-in for the parts of @anthropic-ai/sdk this runner uses.
// Why: the SDK bundle is ~580KB and the Worker is deployed through an API call that
// cannot carry it; this keeps the deployed bundle small. Paths and headers mirror the
// SDK (resources/beta/messages, resources/beta/sessions, core/pagination PageCursor).
const MA_BETA = "managed-agents-2026-04-01";

export function makeHttpClient({ apiKey, baseURL = "https://api.anthropic.com", fetchImpl = fetch, version = "2026-10-21" }) {
  if (!apiKey) throw new Error("makeHttpClient: apiKey is required");
  const headers = (betas = []) => ({
    "content-type": "application/json",
    accept: "application/json",
    "x-api-key": apiKey,
    "anthropic-version": version,
    ...(betas.length ? { "anthropic-beta": betas.join(",") } : {}),
  });
  async function call(method, path, { body, query, betas, stream = false } = {}) {
    const url = new URL(path, baseURL);
    for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, String(v));
    const h = headers(betas);
    if (stream) h.accept = "text/event-stream";
    const res = await fetchImpl(url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch {}
      const err = new Error(`${method} ${path} → ${res.status} ${detail}`);
      err.status = res.status;
      throw err;
    }
    return stream ? res : res.json();
  }
  const split = (params = {}) => { const { betas, ...rest } = params; return [rest, betas || []]; };
  const ma = (betas) => [...betas, MA_BETA];

  async function* pages(path, query, betas) {
    let page;
    for (let i = 0; i < 100; i++) {
      const body = await call("GET", path, { query: { ...query, page }, betas });
      for (const item of body.data || []) yield item;
      if (!body.next_page) return;
      page = body.next_page;
    }
  }

  async function* sse(res) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
        if (!data) continue;
        let ev;
        try { ev = JSON.parse(data); } catch { continue; }
        if (ev?.type === "error") { const e = new Error(ev.error?.message || "stream error"); e.event = ev; throw e; }
        yield ev;
      }
    }
    } finally {
      // Breaking out of the loop closes the connection instead of leaving it open.
      try { await reader.cancel(); } catch {}
    }
  }

  return {
    beta: {
      messages: {
        create(params) { const [body, betas] = split(params); return call("POST", "/v1/messages", { body, betas }); },
      },
      agents: {
        create(params) { const [body, betas] = split(params); return call("POST", "/v1/agents", { body, betas: ma(betas) }); },
      },
      environments: {
        create(params) { const [body, betas] = split(params); return call("POST", "/v1/environments", { body, betas: ma(betas) }); },
      },
      sessions: {
        create(params) { const [body, betas] = split(params); return call("POST", "/v1/sessions", { body, betas: ma(betas) }); },
        retrieve(id, params) { const [, betas] = split(params); return call("GET", `/v1/sessions/${encodeURIComponent(id)}`, { betas: ma(betas) }); },
        events: {
          send(id, params) { const [body, betas] = split(params); return call("POST", `/v1/sessions/${encodeURIComponent(id)}/events`, { body, betas: ma(betas) }); },
          list(id, params) { const [query, betas] = split(params); return pages(`/v1/sessions/${encodeURIComponent(id)}/events`, query, ma(betas)); },
          async stream(id, params) {
            const [query, betas] = split(params);
            const res = await call("GET", `/v1/sessions/${encodeURIComponent(id)}/events/stream`, { query, betas: ma(betas), stream: true });
            return sse(res);
          },
        },
      },
    },
  };
}

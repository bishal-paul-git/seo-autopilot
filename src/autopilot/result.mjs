// Step 4 of topic 2: the fixed hand-back. The agent's only way to return work is the submit_change tool, whose input
// must match RESULT_SCHEMA. parseResult re-checks it here, because a schema on the tool is not proof.

export const RESULT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["changes", "why", "evidence", "expected_effect", "undo"],
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["url", "field", "before", "after"],
        properties: {
          url: { type: "string", description: "A page listed in the brief" },
          field: { type: "string", description: "One of the brief's allowedFields" },
          before: { type: "string", description: "The current value exactly as in the brief (empty if none)" },
          after: { type: "string", description: "The new value" },
        },
      },
    },
    why: { type: "string", description: "One line on why, naming the evidence" },
    evidence: { type: "array", items: { type: "string" }, description: "The brief's evidence items this change relies on" },
    expected_effect: { type: "string" },
    undo: { type: "string", description: "How to put the page back exactly" },
  },
};

/** { ok, result, problems }: shape check only. The rules of the job are checked by gates.mjs. */
export function parseResult(input) {
  const problems = [];
  let r = input;
  if (typeof r === "string") { try { r = JSON.parse(r); } catch { return { ok: false, problems: ["result is not JSON"] }; } }
  if (!r || typeof r !== "object" || Array.isArray(r)) return { ok: false, problems: ["result is not an object"] };
  for (const k of Object.keys(r)) if (!(k in RESULT_SCHEMA.properties)) problems.push(`unexpected key: ${k}`);
  for (const k of RESULT_SCHEMA.required) if (!(k in r)) problems.push(`missing: ${k}`);
  // An empty list is a valid answer: the agent found no change the evidence justifies.
  if (!Array.isArray(r.changes)) problems.push("changes must be a list");
  else r.changes.forEach((c, i) => {
    if (!c || typeof c !== "object") return problems.push(`change ${i} is not an object`);
    for (const k of ["url", "field", "before", "after"]) if (typeof c[k] !== "string") problems.push(`change ${i}: ${k} must be text`);
    for (const k of Object.keys(c)) if (!["url", "field", "before", "after"].includes(k)) problems.push(`change ${i}: unexpected key ${k}`);
  });
  for (const k of ["why", "expected_effect", "undo"]) if (k in r && (typeof r[k] !== "string" || !r[k].trim())) problems.push(`${k} must be non-empty text`);
  if ("evidence" in r && !(Array.isArray(r.evidence) && r.evidence.length && r.evidence.every((e) => typeof e === "string"))) problems.push("evidence must list at least one item");
  return problems.length ? { ok: false, problems } : { ok: true, result: r, problems: [] };
}

// The module map (docs/architecture/modules.json, D72): every listed path exists, every module named is defined, and
// every source file in the product has exactly one owning module, so new code cannot land outside the structure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const map = JSON.parse(readFileSync(join(ROOT, "docs/architecture/modules.json"), "utf8"));
const SCAN = ["src", "cloud", "departments", "knowledge", "skills", "engines", "templates", "scripts", "exams", "bin", "site", "test"];
const SKIP = new Set(["node_modules", "__pycache__", ".wrangler"]);

function files(dir) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    if (SKIP.has(name)) continue;
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...files(rel));
    else out.push(rel);
  }
  return out;
}

// Longest listed path that equals the file or is a folder containing it.
export function owner(file, paths) {
  let best = null;
  for (const p of Object.keys(paths)) if ((file === p || file.startsWith(p + "/")) && (!best || p.length > best.length)) best = p;
  return best && paths[best];
}

test("every mapped path exists and names a defined module", () => {
  for (const [p, m] of Object.entries(map.paths)) {
    assert.ok(existsSync(join(ROOT, p)), `mapped path missing: ${p}`);
    assert.ok(map.modules[m], `${p} maps to undefined module ${m}`);
  }
});

test("every source file has an owning module", () => {
  const missing = SCAN.filter((d) => existsSync(join(ROOT, d))).flatMap(files).filter((f) => !owner(f, map.paths));
  assert.deepEqual(missing, [], `add these to docs/architecture/modules.json: ${missing.join(", ")}`);
});

test("the hosted engine's own folders are not owned by the CLI", () => {
  for (const f of ["src/god/tick.mjs", "src/hosted/scan.mjs", "cloud/worker/wrangler.toml"]) assert.notEqual(owner(f, map.paths), "cli", f);
});

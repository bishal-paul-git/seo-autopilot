// Bundles the edge Worker into one module (dist/worker.js) without dependencies: the pure edge code from
// src/autopilot/edge.mjs and src/autopilot/indexnow.mjs (D94), then worker.mjs without its import lines. Run: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const edge = readFileSync(here("../../../src/autopilot/edge.mjs"), "utf8");
const indexnow = readFileSync(here("../../../src/autopilot/indexnow.mjs"), "utf8");
const worker = readFileSync(here("./worker.mjs"), "utf8").replace(/^import .*(edge|indexnow)\.mjs";\n/gm, "");
if (/^import /m.test(worker)) throw new Error("worker.mjs has an import the bundle does not handle");
mkdirSync(here("./dist/"), { recursive: true });
writeFileSync(here("./dist/worker.js"), `// Built by build.mjs from src/autopilot/edge.mjs, indexnow.mjs and worker.mjs. Do not edit.\n${edge}\n${indexnow}\n${worker}`);
console.log("dist/worker.js written");

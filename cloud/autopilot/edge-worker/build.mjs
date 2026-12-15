// Bundles the edge Worker into one module (dist/worker.js) without dependencies: the pure edge code from
// src/autopilot/edge.mjs, then worker.mjs without its import line. Run: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const edge = readFileSync(here("../../../src/autopilot/edge.mjs"), "utf8");
const worker = readFileSync(here("./worker.mjs"), "utf8").replace(/^import .*edge\.mjs";\n/m, "");
if (/^import /m.test(worker)) throw new Error("worker.mjs has an import the bundle does not handle");
mkdirSync(here("./dist/"), { recursive: true });
writeFileSync(here("./dist/worker.js"), `// Built by build.mjs from src/autopilot/edge.mjs and worker.mjs. Do not edit.\n${edge}\n${worker}`);
console.log("dist/worker.js written");

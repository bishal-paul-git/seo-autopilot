// Bundles the runner Worker (worker.mjs + src/ + the core modules; the Anthropic calls go through src/http-client.mjs, no SDK) into dist/worker.js with esbuild.
// Run from cloud/autopilot after npm install: node runner-worker/build.mjs
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({ entryPoints: [here("./worker.mjs")], bundle: true, format: "esm", platform: "neutral", target: "es2022",
  mainFields: ["module", "main"], conditions: ["worker", "browser", "import"], outfile: here("./dist/worker.js"), legalComments: "none", minify: true, external: ["node:*"],
  banner: { js: "// Built by runner-worker/build.mjs. Do not edit." } });
console.log("runner-worker/dist/worker.js written");

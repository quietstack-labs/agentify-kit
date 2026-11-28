#!/usr/bin/env node
// Validate a local agent-manifest.json, its networks and links.json against MVP Profile 0.3.
// Usage: node tools/validate.mjs [path/to/agent-manifest.json]
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { validateManifest, validateNetwork, validateLinks } from "../site/agentify/core/validate.js";

const file = path.resolve(process.argv[2] || "site/agent-manifest.json");
const dir = path.dirname(file);
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
let failed = false;
const report = (label, v) => {
  console.log(`${v.ok ? "PASS" : "FAIL"}  ${label}`);
  for (const e of v.errors || []) console.log(`      error: ${e}`);
  for (const w of v.warnings || []) console.log(`      note:  ${w}`);
  if (!v.ok) failed = true;
};
const manifest = load(file);
report(path.relative(process.cwd(), file), validateManifest(manifest));
const linksPath = path.join(dir, "links.json");
const links = existsSync(linksPath) ? load(linksPath) : null;
if (links) report("links.json", validateLinks(links));
for (const n of manifest.networks || []) {
  const p = path.join(dir, n.hocon || "");
  if (!n.hocon || !existsSync(p)) { report(`network ${n.name}`, { ok: false, errors: [`definition not found at ${n.hocon}`] }); continue; }
  const v = validateNetwork(load(p), { links: links?.networks?.[n.name] || {} });
  if (v.ok && v.frontAgent !== n.front_man) { v.ok = false; v.errors.push(`front_man "${n.front_man}" is not the first agent "${v.frontAgent}"`); }
  report(`network ${n.name} (${n.hocon})`, v);
}
process.exit(failed ? 1 : 0);

// The published artifacts conform to MVP Profile 0.3 and the Neuro SAN data model.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { validateNetwork, validateManifest, validateLinks } from "../site/agentify/core/validate.js";
import { classifyRef, parsePeerUrl, isMcpUrl } from "../site/agentify/core/refs.js";
import { studioActions } from "../site/site-actions.js";
import { RequestBook, MemoryStorage } from "../site/js/studio.js";
import { generateStarter } from "../site/agentify/core/starter.js";
import { readJson, SITE_DIR } from "./helpers.mjs";

const manifest = readJson("agent-manifest.json");
const links = readJson("links.json");
const studio = readJson("larkspur_studio.network.json");
const courierManifest = readJson("peers/swift-courier/agent-manifest.json");
const courier = readJson("peers/swift-courier/swift_courier.network.json");

test("agent-manifest.json conforms (networks, front_man, hocon, router, peer policy)", () => {
  const v = validateManifest(manifest);
  assert.deepEqual(v.errors, []);
  assert.equal(manifest.networks[0].name, "larkspur_studio");
  assert.equal(manifest.networks[0].front_man, "studio_concierge");
  assert.ok(manifest.llm_router.base_url);
  assert.equal(manifest.peer_policy.mode, "closed");
});

test("links.json conforms and resolves swift_courier to a peer-network URL", () => {
  assert.deepEqual(validateLinks(links).errors, []);
  const url = links.networks.larkspur_studio.swift_courier;
  const peer = parsePeerUrl(url);
  assert.equal(peer.name, "swift_courier");
  assert.equal(peer.manifestUrl, "https://raw.githubusercontent.com/quietstack-labs/agentify-kit/main/site/peers/swift-courier/agent-manifest.json");
  assert.ok(manifest.allowed_peers.includes(peer.origin), "peer origin is in allowed_peers");
});

test("studio network is a valid resolved Neuro SAN network whose first agent is the front_man", () => {
  const v = validateNetwork(studio, { links: links.networks.larkspur_studio });
  assert.deepEqual(v.errors, []);
  assert.equal(v.frontAgent, manifest.networks[0].front_man);
  assert.ok(studio.tools.length >= 2, "at least a two-agent network");
  for (const a of studio.tools) {
    assert.ok(a.function.description);
    assert.equal(a.function.parameters.type, "object");
    assert.ok(a.instructions.trim());
  }
});

test("the .hocon twin holds exactly the same data as the .network.json", () => {
  for (const base of ["larkspur_studio", "peers/swift-courier/swift_courier"]) {
    const hocon = readFileSync(path.join(SITE_DIR, base + ".hocon"), "utf8").replace(/^#.*$/gm, "");
    assert.deepEqual(JSON.parse(hocon), readJson(base + ".network.json"));
  }
});

test("peer network (second origin) conforms", () => {
  assert.deepEqual(validateManifest(courierManifest).errors, []);
  const v = validateNetwork(courier);
  assert.deepEqual(v.errors, []);
  assert.equal(v.frontAgent, courierManifest.networks[0].front_man);
});

test("every manifest agentTool is a registered site action, scopes name real agents, effects match", () => {
  const defs = studioActions({ book: new RequestBook(new MemoryStorage()) });
  const byName = new Map(defs.map((d) => [d.name, d]));
  for (const name of manifest.actions.agentTools) assert.ok(byName.has(name), `action ${name} registered`);
  const agentNames = new Set(studio.tools.map((a) => a.name));
  for (const [agent, list] of Object.entries(manifest.actions.scopes)) {
    assert.ok(agentNames.has(agent), `scope agent ${agent} exists`);
    for (const a of list) assert.ok(manifest.actions.agentTools.includes(a));
  }
  for (const [effect, names] of Object.entries(manifest.actions.effects)) {
    for (const n of names) assert.equal(byName.get(n).effect, effect, `${n} effect`);
  }
  for (const n of manifest.actions.bridgeShared) {
    assert.equal(byName.get(n).availability, "bridge");
    assert.equal(byName.get(n).effect, "read", "only reads cross the bridge");
  }
});

test("sly_data allow rule passes only delivery_postcode downstream", () => {
  const allow = studio.tools[0].allow.to_downstream.sly_data;
  assert.equal(allow.delivery_postcode, true);
  assert.equal(allow.customer_email, false);
  assert.equal(allow.customer_name, false);
});

test("validator rejects malformed networks", () => {
  const ok = { tools: [{ name: "a", function: { description: "d" }, instructions: "i", tools: ["b"] }, { name: "b", function: { description: "d" }, instructions: "i" }] };
  assert.equal(validateNetwork(ok).ok, true);
  const cases = {
    "empty tools": { tools: [] },
    "duplicate agent": { tools: [ok.tools[0], ok.tools[1], ok.tools[1]] },
    "missing reference": { tools: [{ ...ok.tools[0], tools: ["nobody"] }] },
    "missing description": { tools: [{ name: "a", instructions: "i" }] },
    "missing instructions": { tools: [{ name: "a", function: { description: "d" } }] },
    "bad name": { tools: [{ name: "a b", function: { description: "d" }, instructions: "i" }] },
    "unresolved substitution": { tools: [{ name: "a", function: { description: "d" }, instructions: "${HOME}" }] },
    "coded tool": { tools: [{ name: "a", function: { description: "d" }, class: "pkg.Tool" }] },
    "bad parameters": { tools: [{ name: "a", function: { description: "d", parameters: { type: "string" } }, instructions: "i" }] },
    "bad sly rule": { tools: [{ ...ok.tools[1], allow: { to_downstream: { sly_data: "all" } } }] },
    "insecure peer": { tools: [{ ...ok.tools[1], tools: ["http://evil.example/net"] }] },
  };
  for (const [label, def] of Object.entries(cases)) assert.equal(validateNetwork(def).ok, false, label);
});

test("validator rejects malformed manifests and links", () => {
  assert.equal(validateManifest({}).ok, false);
  assert.equal(validateManifest({ networks: [{ name: "x", front_man: "y", hocon: "./x.json" }] }).ok, false, "needs router and peer policy");
  assert.equal(validateManifest({ networks: [{ name: "x", front_man: "y" }], llm_router: { mock: true }, peer_policy: {} }).ok, false, "needs hocon");
  assert.equal(validateLinks({ version: 2, networks: {} }).ok, false);
  assert.equal(validateLinks({ version: 1, networks: { a: { b: "not-a-url" } } }).ok, false);
});

test("reference classification follows Neuro SAN rules", () => {
  const names = new Set(["helper"]);
  assert.equal(classifyRef("helper", names).kind, "agent");
  assert.equal(classifyRef("https://peer.example/agents/transit", names).kind, "remote");
  assert.equal(classifyRef("https://mcp.example.com", names).kind, "mcp");
  assert.equal(classifyRef("https://tools.example/v1/mcp/server", names).kind, "mcp");
  assert.equal(classifyRef({ url: "https://tools.example/x", tools: ["search"] }, names).kind, "mcp");
  assert.equal(classifyRef("transit", names).kind, "link");
  assert.equal(classifyRef("/transit", names).kind, "link");
  assert.equal(classifyRef(42, names).kind, "invalid");
  assert.equal(isMcpUrl("https://example.com/mcp#x"), false);
  assert.deepEqual(parsePeerUrl("https://peer.example/agents/transit").base, "https://peer.example/agents/");
});

test("the official spec example (section 2.2) validates", () => {
  const example = {
    metadata: { description: "Local services guide" },
    tools: [
      { name: "guide", function: { description: "Finds the right local service" }, instructions: "Understand the request and delegate it", tools: ["lodging", "https://peer.example/transit"] },
      { name: "lodging", function: { description: "Answers lodging questions" }, instructions: "Use only grounded lodging information", tools: [{ url: "https://tools.example/mcp", tools: ["search"] }] },
    ],
  };
  assert.deepEqual(validateNetwork(example).errors, []);
});

test("starter generator emits conforming files", () => {
  const r = generateStarter({ business: "Bluebell Bakery", network: "bluebell_bakery", description: "Cakes.", actions: [{ name: "quote_cake", effect: "read", description: "Price a cake" }] });
  assert.deepEqual(r.problems, []);
  assert.equal(r.manifest.networks[0].front_man, r.network.tools[0].name);
});

test("interop: the official reference example (Tidewhistle Guesthouse) passes this validator", async () => {
  const { readFileSync } = await import("node:fs");
  const dir = new URL("./fixtures/tidewhistle/", import.meta.url);
  const load = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
  const m = load("agent-manifest.json");
  assert.deepEqual(validateManifest(m).errors, []);
  const l = load("links.json");
  assert.deepEqual(validateLinks(l).errors, []);
  const v = validateNetwork(load("tidewhistle_guesthouse.network.json"), { links: l.networks.tidewhistle_guesthouse });
  assert.deepEqual(v.errors, []);
  assert.equal(v.frontAgent, m.networks[0].front_man);
});

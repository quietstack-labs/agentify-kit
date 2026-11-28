// Generates conforming starter files (manifest + two-agent network) for a new site.
import { validateManifest, validateNetwork } from "./validate.js";

const EFFECTS = new Set(["read", "write", "irreversible"]);

export function generateStarter({ business, network, description, actions = [] }) {
  const problems = [];
  const net = String(network || "").trim();
  if (!/^[a-z0-9]+(_[a-z0-9]+)*$/.test(net)) problems.push("network name must be snake_case letters and digits");
  const clean = actions.filter((a) => /^[a-z][a-z0-9_]*$/.test(a.name || "")).map((a) => ({
    name: a.name, effect: EFFECTS.has(a.effect) ? a.effect : "read", description: a.description || a.name,
  }));
  if (clean.length !== actions.length) problems.push("action names must be snake_case");
  const front = `${net || "site"}_assistant`;
  const helper = "operations_agent";
  const manifest = {
    brand: `${business} Assistant`,
    networks: [{ name: net || "site", front_man: front, hocon: `./${net || "site"}.network.json`, description }],
    llm_router: { base_url: "in-browser:agentify-demo", mock: true, byok_router: "https://openrouter.ai/api/v1" },
    allowed_peers: [],
    peer_policy: { mode: "closed", deny_origins: [], note: "Add partner origins to allowed_peers." },
    actions: {
      version: 1, module: "./site-actions.js", agentTools: clean.map((a) => a.name),
      scopes: { [front]: [], [helper]: clean.map((a) => a.name) },
    },
  };
  const def = {
    metadata: { description, sample_queries: [] },
    llm_config: { model_name: "openai/gpt-4o-mini" },
    max_steps: 8,
    tools: [
      {
        name: front,
        function: { description, parameters: { type: "object", properties: { request: { type: "string", description: "The visitor's request." } }, required: ["request"] } },
        instructions: `You are the assistant on ${business}'s website. Delegate anything that needs the site's data or operations to ${helper}. Answer only from tool results. Never ask for passwords or card numbers.`,
        tools: [helper],
      },
      {
        name: helper,
        function: { description: `Runs ${business}'s site operations: ${clean.map((a) => a.name).join(", ") || "none yet"}.`, parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } },
        instructions: `Use the website_* tools to answer. ${clean.filter((a) => a.effect !== "read").map((a) => `website_${a.name} changes things; the browser asks the visitor first.`).join(" ")}`,
        tools: [],
      },
    ],
  };
  const mv = validateManifest(manifest);
  const nv = validateNetwork(def);
  problems.push(...mv.errors, ...nv.errors);
  return { manifest, network: def, problems };
}

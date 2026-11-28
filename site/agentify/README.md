# agentify/: drop-in runtime

Copy this folder next to your site's `agent-manifest.json`. No build step, no dependencies, ES modules only.

```html
<script type="module">
  import { mountAgentify } from "./agentify/agentify.js";
  mountAgentify({
    manifest: "./agent-manifest.json",
    network: "my_site",
    playbooks: {},            // optional: scripted demo model per agent name
    privateFields: [{ key: "customer_email", label: "Email", type: "email" }],
  });
</script>
```

| File | Purpose |
| --- | --- |
| `agentify.js` | `mountAgentify()`: loads the manifest, imports `actions.module`, mounts the panel, stores BYOK settings |
| `core/runtime.js` | `AgentRuntime`: validation, agent loop, peers, consent, limits, sly_data |
| `core/validate.js` | Network, manifest and links validators (also used by tests and the CLI) |
| `core/actions.js` | `ActionRegistry`: schema validation, confirmation, receipts, unknown outcomes |
| `core/router.js` | OpenAI-compatible streaming router (BYOK) |
| `core/demo-router.js` | Deterministic demo router with per-agent playbooks |
| `core/mcp.js` | MCP Streamable HTTP client |
| `core/bridge.js` | `agentify-bridge/v1`: share read actions with partner sites |
| `core/inspect.js` | Inspect another site's public agent files |
| `core/starter.js` | Generate conforming starter files |
| `ui/panel.js` | `<agentify-panel>` web component (Shadow DOM) |

## Site actions

```js
export async function registerActions(registry) {
  registry.register({
    name: "find_slots",
    effect: "read",                 // read | write | irreversible
    availability: "bridge",         // optional: share this read with partner sites
    description: "List free appointment slots.",
    inputSchema: { type: "object", required: ["date"], properties: { date: { type: "string", format: "date" } } },
    execute: (args, ctx) => ({ ok: true, slots: [] }),  // ctx.slyData holds private context
    verify: (result) => true,       // optional: confirm the business outcome after a write
  });
}
```

List the names in `agent-manifest.json` under `actions.agentTools`; optionally restrict them per agent with
`actions.scopes`. Agents see them as `website_<name>`.

## Using the runtime without the panel

```js
import { AgentRuntime, ActionRegistry, DemoRouter } from "./agentify/agentify.js";
const rt = new AgentRuntime({ router: new DemoRouter(), actions: new ActionRegistry(),
  consent: async (info) => "allow", confirm: async (proposal) => true, onEvent: console.log });
await rt.loadSite("https://quietstack-labs.github.io/agentify-kit/agent-manifest.json");
const out = await rt.ask("larkspur_studio", "Quote 250 business cards");
```

MIT © QuietStack Labs

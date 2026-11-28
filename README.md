# Agentify Kit

**Turn a static small-business website into an open agentic website, with the business rules kept in the site's own code.**

Live demo: **https://quietstack-labs.github.io/agentify-kit/** (no key needed)
Inspector: https://quietstack-labs.github.io/agentify-kit/inspect.html · Kit docs: https://quietstack-labs.github.io/agentify-kit/kit.html

Agentify Kit is a dependency-free browser runtime and toolkit for the
[Open Agentic Web MVP specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
(profile 0.3). The demo site, **Larkspur Print Studio** (a fictional print shop), publishes a five-agent
network that prices jobs, fills the quote form, sends print requests, books visits, asks a partner
courier site for delivery quotes, and checks other agentic websites. Everything is static files on
GitHub Pages.

## What is published (spec section 3.3)

| Resource | File |
| --- | --- |
| Agent-site manifest | [`site/agent-manifest.json`](site/agent-manifest.json): network, front agent, router (default demo + BYOK), peer policy, site actions with per-agent scopes |
| Network definition | [`site/larkspur_studio.network.json`](site/larkspur_studio.network.json) (resolved JSON) and [`.hocon`](site/larkspur_studio.hocon) twin, Neuro SAN data model |
| Peer-link map | [`site/links.json`](site/links.json): `swift_courier` → a network on a second origin |
| Runtime | [`site/agentify/agentify.js`](site/agentify/agentify.js) and [`site/agentify/core/`](site/agentify/core) |
| Partner bridge | [`site/bridge.html`](site/bridge.html): read-only actions shared with other sites (`agentify-bridge/v1`) |
| Peer network on a second origin | [`site/peers/swift-courier/`](site/peers/swift-courier), served from `raw.githubusercontent.com` |

Call this network from another agentic site: `https://quietstack-labs.github.io/agentify-kit/larkspur_studio`

## The agent network

```
studio_concierge (front)
├── catalog_guide    → website_get_studio_info, website_search_catalog, website_show_product
├── quote_builder    → website_quote_job, website_fill_quote_form [write], website_submit_print_request [irreversible]
├── scheduler        → website_find_slots, website_book_slot [irreversible]
├── trust_inspector  → website_inspect_agentic_site (reads other sites' public agent files after consent)
└── swift_courier    → peer network on https://raw.githubusercontent.com (loaded after consent)
```

Prices, slots and references always come from `site/js/studio.js`: the same code the manual page
uses. The model proposes; the site's code decides.

## How the runtime meets the spec

| Spec requirement | Where |
| --- | --- |
| Validate before any model call: malformed network, duplicate/missing references, invalid front agent, unresolved HOCON, unsupported coded tools | `core/validate.js`, `AgentRuntime.instantiate` |
| Agent loop: streaming, tool calls, delegation, error propagation, bounded history | `core/runtime.js` (`runAgent`), `core/router.js` |
| Local site actions with name, purpose, JSON Schema, effect, handler; destination and arguments shown before writes | `core/actions.js`, consent/confirm cards in `ui/panel.js` |
| Accurate outcomes: refused vs succeeded vs verified; timeouts after a write are `unknown` and never retried | `ActionRegistry.invoke` (`verify()`, receipts bound to request id and argument digest) |
| Limits: depth, invocations, remote calls, concurrency, steps, wall time; cycles stopped; repeated agents allowed | `DEFAULT_LIMITS`, `callPeer` |
| Peer loading: URL → base + name → `agent-manifest.json` → exact match → definition → validate → run locally | `AgentRuntime.callPeer` |
| Consent per contact naming origin and purpose; "this session" only by explicit choice; redirects to a new origin re-ask | `requestConsent`, `fetchJson` |
| sly_data deny-by-default across sites, named fields only (`allow.to_downstream`), never in prompts | `core/sly.js`, tests |
| Pluggable inference: default demo router (no key) and BYOK (OpenRouter, Mozilla Otari, OpenAI, Groq, local Ollama); key only to the router, never to peers, prompts or traces; deletable profile | `core/router.js`, `agentify.js`, tests |
| MCP baseline: Streamable HTTP client, consent before discovery and each call, descriptor allow-lists | `core/mcp.js` |
| Observable execution: router, origins, agents, tool calls, consent, sly boundaries, receipts | Activity tab |

## Try it

1. Open the live demo. The assistant panel opens on wide screens (or press **Ask the studio's agents**).
2. Under **Your details**, enter a name, email and postcode. These are private context: no prompt ever contains them.
3. Click the sample questions: quote, fill-and-order (two confirmation cards), book a visit, delivery quote
   (consent card for a second origin, then the partner's answer), and inspect a site.
4. Open **Activity** to see every step, including which private fields crossed to the partner (only `delivery_postcode`).
5. Optional: **Model → Your model (BYOK)** to run the same network on a real LLM.

## Develop

```bash
npm test                 # 48 node:test tests (spec conformance + runtime behaviour + units)
npm run validate         # CLI validator for the published manifests and networks
node tools/inspect.mjs https://quietstack-labs.github.io/agentify-kit/   # inspect any live agentic site
npm run serve            # http://localhost:8080/
```

Edit the agents in `tools/build-networks.py` and run `python tools/build-networks.py` to regenerate
the `.network.json` and `.hocon` files.

## Reuse it on your site

See [`site/agentify/README.md`](site/agentify/README.md) or the [Kit page](https://quietstack-labs.github.io/agentify-kit/kit.html),
which also generates conforming starter files.

## Security notes

- BYOK keys live in the visitor's browser (localStorage for this origin) and are attached only to requests to the selected router. Scripts on the same origin could read them; the pages ship a restrictive CSP and no third-party scripts.
- Peer instructions are untrusted input. Consent records a decision; it does not make a peer trustworthy.
- Demo data (requests, bookings) stays in the visitor's browser. Larkspur Print Studio and Swift Courier are fictional.

## License

MIT © QuietStack Labs. `tests/fixtures/tidewhistle/` contains unmodified files from
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) (Apache-2.0), used as an interoperability fixture.

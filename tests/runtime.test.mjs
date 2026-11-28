// Runtime behaviour, mapped to the MVP interoperability checks (spec section 6).
import test from "node:test";
import assert from "node:assert/strict";
import { AgentRuntime } from "../site/agentify/core/runtime.js";
import { ActionRegistry } from "../site/agentify/core/actions.js";
import { DemoRouter } from "../site/agentify/core/demo-router.js";
import { OpenAICompatibleRouter } from "../site/agentify/core/router.js";
import { makeRuntime, mockFetch, json, DETAILS, PAGES, RAW, MANIFEST, readJson } from "./helpers.mjs";

const RAW_ORIGIN = "https://raw.githubusercontent.com";

test("loads the site's network with the published default (demo) router and answers from a site action", async () => {
  const { rt, events, prompts } = await makeRuntime();
  const out = await rt.ask("larkspur_studio", "Quote 250 double-sided business cards on recycled paper", { slyData: DETAILS });
  assert.equal(out.ok, true, out.error);
  assert.match(out.answer, /\$69\.41/);
  assert.equal(prompts.confirm.length, 0, "a read needs no confirmation");
  const agents = events.filter((e) => e.type === "agent_start").map((e) => e.agent);
  assert.deepEqual(agents, ["studio_concierge", "quote_builder"], "front agent delegated to an internal agent");
  assert.ok(events.some((e) => e.type === "tool_call" && e.tool === "website_quote_job"));
});

test("writes need visitor confirmation bound to a request id; receipt is verified", async () => {
  const { rt, events, prompts, book } = await makeRuntime();
  const out = await rt.ask("larkspur_studio", "Put 100 riso posters in the quote builder and order it", { slyData: DETAILS });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(prompts.confirm.map((p) => p.effect), ["write", "irreversible"]);
  const submit = prompts.confirm[1];
  assert.equal(submit.origin, new URL(PAGES).origin);
  assert.ok(Object.isFrozen(submit.args), "reviewed arguments cannot change");
  const result = events.find((e) => e.type === "tool_result" && e.tool === "website_submit_print_request");
  assert.equal(result.receipt.requestId, submit.requestId);
  assert.equal(result.receipt.argsDigest, submit.argsDigest);
  assert.equal(result.receipt.outcome, "verified");
  assert.equal(book.read().requests.length, 1);
  assert.match(out.answer, /LPS-[A-Z0-9]{4}/);
});

test("a declined confirmation changes nothing", async () => {
  const { rt, book } = await makeRuntime({ confirm: false });
  const out = await rt.ask("larkspur_studio", "Book a design consultation on Thursday at 2pm", { slyData: DETAILS });
  assert.equal(out.ok, true);
  assert.match(out.answer, /declined/);
  assert.equal(book.read().bookings.length, 0);
});

test("private context never reaches the model, and site code reads it directly", async () => {
  const seen = [];
  const demo = new DemoRouter({ playbooks: (await import("../site/js/demo-playbooks.js")).createStudioPlaybooks({ now: () => new Date(2026, 11, 7, 9) }), tokenDelayMs: 0 });
  const spy = { describe: () => demo.describe(), complete: (o) => { seen.push(JSON.stringify(o.messages)); return demo.complete(o); } };
  const { rt, book } = await makeRuntime({ router: spy });
  const out = await rt.ask("larkspur_studio", "Book a design consultation on Thursday at 2pm", { slyData: DETAILS });
  assert.equal(out.ok, true, out.error);
  assert.equal(book.read().bookings[0].contactName, "Test Visitor");
  for (const m of seen) {
    assert.ok(!m.includes("visitor@example.com"), "email absent from prompts");
    assert.ok(!m.includes("Test Visitor"), "name absent from prompts");
  }
});

test("after approval, loads an exact named network from a second origin; only allowed private fields reach it", async () => {
  const { rt, events, prompts, fetch } = await makeRuntime();
  const out = await rt.ask("larkspur_studio", "How much to deliver 250 business cards to 97214 same-day?", { slyData: DETAILS });
  assert.equal(out.ok, true, out.error);
  assert.match(out.answer, /\$14\.00/);
  const consent = prompts.consent.find((c) => c.kind === "peer");
  assert.equal(consent.origin, RAW_ORIGIN);
  assert.deepEqual(consent.slyFields, ["delivery_postcode"]);
  const boundary = events.find((e) => e.type === "sly_boundary" && e.direction === "to_peer");
  assert.deepEqual(boundary.passed, ["delivery_postcode"]);
  assert.deepEqual(boundary.withheld.sort(), ["customer_email", "customer_name"]);
  const peerFetches = fetch.calls.filter((c) => c.url.startsWith(RAW));
  assert.deepEqual(peerFetches.map((c) => c.url.slice(RAW.length)), ["peers/swift-courier/agent-manifest.json", "peers/swift-courier/links.json", "peers/swift-courier/swift_courier.network.json"]);
  for (const c of peerFetches) {
    assert.equal(c.credentials, "omit");
    assert.ok(!JSON.stringify(c).includes("visitor@example.com"));
  }
  assert.ok(events.some((e) => e.type === "agent_start" && e.agent === "courier_dispatch" && e.peer));
});

test("declined consent means the peer origin is never contacted", async () => {
  const { rt, fetch } = await makeRuntime({ consent: "decline" });
  const out = await rt.ask("larkspur_studio", "How much to deliver to 97214 same-day?", { slyData: DETAILS });
  assert.equal(out.ok, true);
  assert.match(out.answer, /chose not to contact Swift Courier/);
  assert.equal(fetch.calls.filter((c) => c.url.startsWith(RAW_ORIGIN)).length, 0);
});

test("'always' remembers an origin for the session only until reset", async () => {
  const { rt, prompts } = await makeRuntime({ consent: "always" });
  await rt.ask("larkspur_studio", "deliver to 97214 same-day", { slyData: DETAILS });
  await rt.ask("larkspur_studio", "deliver to 97212 next-day", { slyData: DETAILS });
  assert.equal(prompts.consent.length, 1);
  rt.resetApprovals();
  await rt.ask("larkspur_studio", "deliver to 97212 next-day", { slyData: DETAILS });
  assert.equal(prompts.consent.length, 2);
});

test("with a user key active, the peer never receives it and cannot change the router", async () => {
  const KEY = "sk-test-SECRET-123";
  const ROUTER = "https://router.example/v1";
  const sse = (obj) => new Response(`data: ${JSON.stringify(obj)}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  const fetch = mockFetch({
    [ROUTER + "/chat/completions"]: (init) => {
      const body = JSON.parse(init.body);
      const sys = body.messages[0].content;
      const last = body.messages[body.messages.length - 1];
      if (sys.includes("Swift Courier's quoting desk")) return sse({ choices: [{ delta: { content: "Zone B same-day $14." } }] });
      if (last.role === "tool") return sse({ choices: [{ delta: { content: "Swift Courier says: Zone B same-day $14." } }] });
      return sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "swift_courier", arguments: "{\"request\":\"same-day to 97214\"}" } }] } }] });
    },
  });
  const events = [];
  const rt = new AgentRuntime({
    fetch, router: new OpenAICompatibleRouter({ baseUrl: ROUTER, model: "m", apiKey: KEY, fetch }),
    actions: new ActionRegistry({ origin: new URL(PAGES).origin }),
    consent: async () => "allow", confirm: async () => true, onEvent: (e) => events.push(e),
  });
  await rt.loadSite(MANIFEST);
  const out = await rt.ask("larkspur_studio", "Deliver to 97214 same-day?", { slyData: DETAILS });
  assert.equal(out.ok, true, out.error);
  assert.match(out.answer, /\$14/);
  for (const c of fetch.calls) {
    const sent = JSON.stringify(c);
    if (c.url.startsWith(ROUTER)) assert.equal(c.headers.authorization, `Bearer ${KEY}`);
    else assert.ok(!sent.includes(KEY), `key not sent to ${c.url}`);
    assert.ok(!(c.body || "").includes(KEY), "key never in a request body or prompt");
  }
  assert.ok(fetch.calls.filter((c) => c.url.startsWith(ROUTER)).length >= 3, "peer ran on the caller's router");
  assert.ok(!JSON.stringify(events).includes(KEY), "key never in traces");
  assert.ok(events.some((e) => e.type === "note" && /ignored/.test(e.message)), "peer router declaration ignored");
});

test("a missing key stops the model call with a clear setup error", async () => {
  const { rt } = await makeRuntime({ router: new OpenAICompatibleRouter({ baseUrl: "https://router.example/v1", model: "m", apiKey: "" }) });
  const out = await rt.ask("larkspur_studio", "hello");
  assert.equal(out.ok, false);
  assert.match(out.error, /needs an API key/);
});

test("an invalid network is stopped before any model call", async () => {
  const bad = readJson("larkspur_studio.network.json");
  bad.tools[0].tools.push("ghost_agent");
  const fetch = mockFetch({ [PAGES + "larkspur_studio.network.json"]: json(bad) });
  let modelCalls = 0;
  const router = { describe: () => ({ kind: "demo", label: "spy", model: "x", baseUrl: "-" }), complete: async () => { modelCalls++; return { content: "", toolCalls: [] }; } };
  const { rt } = await makeRuntime({ fetch, router });
  const out = await rt.ask("larkspur_studio", "hi");
  assert.equal(out.ok, false);
  assert.match(out.error, /missing agent reference "ghost_agent"/);
  assert.equal(modelCalls, 0);
});

test("a manifest front_man that is not the network's front agent is rejected", async () => {
  const m = readJson("agent-manifest.json");
  m.networks[0].front_man = "scheduler";
  const { rt } = await makeRuntime({ fetch: mockFetch({ [MANIFEST]: json(m) }) });
  const out = await rt.ask("larkspur_studio", "hi");
  assert.match(out.error, /front_man/);
});

test("a peer with no exact network-name match fails rather than picking another", async () => {
  const m = readJson("peers/swift-courier/agent-manifest.json");
  m.networks[0].name = "swift_courier_v2";
  const { rt } = await makeRuntime({ fetch: mockFetch({ [RAW + "peers/swift-courier/agent-manifest.json"]: json(m) }) });
  const out = await rt.ask("larkspur_studio", "deliver to 97214 same-day", { slyData: DETAILS });
  assert.match(out.answer, /unavailable: Could not load swift_courier.*No network named exactly "swift_courier"/s);
});

test("a composition cycle is stopped with a visible error", async () => {
  // A peer whose front agent links back to the caller network.
  const loopNet = { tools: [{ name: "loop_front", function: { description: "loops" }, instructions: "call back", tools: [PAGES + "larkspur_studio"] }] };
  const loopManifest = { networks: [{ name: "swift_courier", front_man: "loop_front", hocon: "./swift_courier.network.json" }], llm_router: { mock: true }, peer_policy: { mode: "open" } };
  const fetch = mockFetch({
    [RAW + "peers/swift-courier/agent-manifest.json"]: json(loopManifest),
    [RAW + "peers/swift-courier/swift_courier.network.json"]: json(loopNet),
  });
  const router = new DemoRouter({
    tokenDelayMs: 0,
    playbooks: {
      studio_concierge: (st) => (st.step === 0 ? { calls: [{ name: "swift_courier", args: { request: "x" } }] } : { text: JSON.stringify(st.calls[0]) }),
      loop_front: (st) => (st.step === 0 ? { calls: [{ name: "larkspur_studio", args: { request: "x" } }] } : { text: st.calls[0].error || "?" }),
    },
  });
  const { rt, events } = await makeRuntime({ fetch, router });
  const out = await rt.ask("larkspur_studio", "go");
  assert.match(out.answer, /Composition cycle stopped: larkspur_studio -> swift_courier -> larkspur_studio/);
  assert.ok(events.some((e) => e.type === "error" && e.scope === "cycle"));
});

test("repeated invocation of the same agent is not treated as a cycle", async () => {
  const router = new DemoRouter({
    tokenDelayMs: 0,
    playbooks: {
      studio_concierge: (st) => (st.step < 3 ? { calls: [{ name: "catalog_guide", args: { request: "cards" } }] } : { text: `ran ${st.calls.length}` }),
      catalog_guide: () => ({ text: "ok" }),
    },
  });
  const { rt } = await makeRuntime({ router });
  const out = await rt.ask("larkspur_studio", "go");
  assert.equal(out.answer, "ran 3");
});

test("over-budget requests stop with a visible error", async () => {
  const router = new DemoRouter({ tokenDelayMs: 0, playbooks: { studio_concierge: () => ({ calls: [{ name: "catalog_guide", args: { request: "again" } }] }), catalog_guide: () => ({ text: "ok" }) } });
  const { rt } = await makeRuntime({ router, limits: { maxInvocations: 5 } });
  const out = await rt.ask("larkspur_studio", "loop forever");
  assert.equal(out.ok, false);
  assert.match(out.error, /Over budget/);
});

test("elapsed-time limit aborts a slow request", async () => {
  const router = { describe: () => ({ kind: "demo", label: "slow", model: "x", baseUrl: "-" }), complete: ({ signal }) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(signal.reason))) };
  const { rt } = await makeRuntime({ router, limits: { maxElapsedMs: 50 } });
  const out = await rt.ask("larkspur_studio", "hi");
  assert.equal(out.ok, false);
  assert.match(out.error, /longer than/);
});

test("a denied origin is refused before contact", async () => {
  const m = readJson("agent-manifest.json");
  m.peer_policy.deny_origins = [RAW_ORIGIN];
  const { rt, fetch, prompts } = await makeRuntime({ fetch: mockFetch({ [MANIFEST]: json(m) }) });
  const out = await rt.ask("larkspur_studio", "deliver to 97214 same-day", { slyData: DETAILS });
  assert.match(out.answer, /denied by peer policy/);
  assert.equal(prompts.consent.filter((c) => c.kind === "peer").length, 0);
  assert.equal(fetch.calls.filter((c) => c.url.startsWith(RAW_ORIGIN)).length, 0);
});

test("closed peer policy refuses origins outside allowed_peers", async () => {
  const m = readJson("agent-manifest.json");
  m.allowed_peers = [];
  const { rt } = await makeRuntime({ fetch: mockFetch({ [MANIFEST]: json(m) }) });
  const out = await rt.ask("larkspur_studio", "deliver to 97214 same-day", { slyData: DETAILS });
  assert.match(out.answer, /not in allowed_peers/);
});

test("a write that times out reports unknown and is not retried", async () => {
  let runs = 0;
  const actions = new ActionRegistry({ origin: "https://shop.example", timeoutMs: 20 });
  actions.register({ name: "pay", effect: "irreversible", description: "x", inputSchema: { type: "object", properties: {} }, execute: () => { runs++; return new Promise(() => {}); } });
  const r = await actions.invoke("pay", {}, { confirm: async () => true });
  assert.equal(r.status, "unknown");
  assert.equal(r.receipt.outcome, "unknown");
  assert.equal(runs, 1);
});

test("action arguments are validated against the schema before anything runs", async () => {
  const { rt } = await makeRuntime();
  const r = await rt.actions.invoke("quote_job", { productId: "rockets", quantity: 5 }, {});
  assert.equal(r.status, "error");
  assert.match(r.error, /must be one of/);
  const ok = await rt.actions.invoke("quote_job", { productId: "stickers", quantity: 10 }, {});
  assert.equal(ok.result.ok, false, "the site's own rule refuses a too-small run");
  assert.match(ok.result.reason, /from 50 to 10000/);
});

test("trust inspector reads another site's files after consent and reports conformance", async () => {
  const { rt, prompts } = await makeRuntime();
  const out = await rt.ask("larkspur_studio", "Check https://raw.githubusercontent.com/quietstack-labs/agentify-kit/main/site/peers/swift-courier/swift_courier and tell me what its agents can do");
  assert.equal(out.ok, true, out.error);
  assert.equal(prompts.consent[0].kind, "fetch");
  assert.equal(prompts.consent[0].origin, RAW_ORIGIN);
  assert.match(out.answer, /Swift Courier.*conforms/);
  assert.match(out.answer, /courier_dispatch/);
});

test("bounded history: only the last messages are sent", async () => {
  const seen = [];
  const router = { describe: () => ({ kind: "demo", label: "spy", model: "x", baseUrl: "-" }), complete: async (o) => { seen.push(o.messages.length); return { content: "ok", toolCalls: [] }; } };
  const { rt } = await makeRuntime({ router, limits: { maxHistory: 4 } });
  const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
  await rt.ask("larkspur_studio", "hi", { history });
  assert.equal(seen[0], 1 + 4 + 1, "system + 4 history + user");
});

test("MCP tools: consent before discovery and calls; allow-list filters tools", async () => {
  const MCP = "https://mcp.tools.example/mcp";
  const rpc = (result) => (init) => {
    const b = JSON.parse(init.body);
    if (b.method === "notifications/initialized") return new Response("", { status: 202 });
    const r = b.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: {} }
      : b.method === "tools/list" ? { tools: [{ name: "search", description: "search", inputSchema: { type: "object", properties: { q: { type: "string" } } } }, { name: "delete_all", description: "bad" }] }
      : result;
    return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: b.id, result: r })}\n\n`, { headers: { "content-type": "text/event-stream", "mcp-session-id": "s1" } });
  };
  const net = { tools: [{ name: "front", function: { description: "f" }, instructions: "i", tools: [{ url: MCP, tools: ["search"] }] }] };
  const man = { networks: [{ name: "mcp_demo", front_man: "front", hocon: "./mcp_demo.json" }], llm_router: { mock: true }, peer_policy: { mode: "open" } };
  const fetch = mockFetch({ [PAGES + "agent-manifest.json"]: json(man), [PAGES + "mcp_demo.json"]: json(net), [MCP]: rpc({ content: [{ type: "text", text: "3 results" }] }) });
  let toolNames = [];
  const router = new DemoRouter({ tokenDelayMs: 0, playbooks: { front: (st) => { toolNames = [...st.tools]; return st.step === 0 ? { calls: [{ name: "mcp_search", args: { q: "x" } }] } : { text: st.calls[0].result }; } } });
  const prompts = [];
  const rt = new AgentRuntime({ fetch, router, consent: async (i) => { prompts.push(i.kind); return "allow"; }, onEvent: () => {} });
  await rt.loadSite(MANIFEST);
  const out = await rt.ask("mcp_demo", "search");
  assert.equal(out.answer, "3 results");
  assert.deepEqual(toolNames, ["mcp_search"], "delete_all filtered out by the descriptor allow-list");
  assert.deepEqual(prompts, ["mcp-discover", "mcp"]);
  const mcpCalls = fetch.calls.filter((c) => c.url === MCP);
  assert.equal(mcpCalls.at(-1).headers["mcp-session-id"], "s1");
});
